import assert from "node:assert/strict";
import test from "node:test";
import {
  ARENA, addLeaderboardEntry, autopilotInput, comboMultiplier, createGame,
  mulberry32, rankForScore, step, summarize,
} from "../src/game-core.js";

const DT = 1 / 60;

/**
 * @param {object} state
 * @param {number} seconds
 * @param {(state: object, frame: number) => object} [inputFor]
 */
function run(state, seconds, inputFor = () => ({})) {
  const frames = Math.round(seconds / DT);
  for (let i = 0; i < frames; i += 1) step(state, inputFor(state, i), DT);
  return state;
}

test("seeded RNG is reproducible and bounded", () => {
  const a = mulberry32(42);
  const b = mulberry32(42);
  const valuesA = Array.from({ length: 20 }, () => a());
  const valuesB = Array.from({ length: 20 }, () => b());
  assert.deepEqual(valuesA, valuesB);
  assert.ok(valuesA.every((value) => value >= 0 && value < 1));
});

test("a new game starts in a valid booth-round state", () => {
  const game = createGame({ seed: 7, difficulty: "casual", duration: 60 });
  assert.equal(game.phase, "playing");
  assert.equal(game.timeLeft, 60);
  assert.equal(game.bots.length, 3);
  assert.equal(game.shards.length, 7);
  assert.ok(game.zone.x >= 0 && game.zone.x <= ARENA.width);
  assert.ok(game.zone.y >= 0 && game.zone.y <= ARENA.height);
});

test("unknown difficulty falls back to casual", () => {
  assert.equal(createGame({ difficulty: "impossible" }).difficulty, "casual");
});

test("player movement accelerates and stays inside the arena", () => {
  const game = createGame({ seed: 3 });
  const startX = game.player.x;
  run(game, 1, () => ({ moveX: 1, moveY: 0 }));
  assert.ok(game.player.x > startX + 80);
  run(game, 5, () => ({ moveX: 1, moveY: 1 }));
  assert.ok(game.player.x <= ARENA.width - game.player.r);
  assert.ok(game.player.y <= ARENA.height - game.player.r);
});

test("dash consumes cooldown and cannot be spammed", () => {
  const game = createGame({ seed: 5 });
  step(game, { moveX: 1, moveY: 0, dash: true }, DT);
  assert.equal(game.dashes, 1);
  assert.ok(game.player.dashCooldown > 1.4);
  step(game, { moveX: 1, moveY: 0, dash: true }, DT);
  assert.equal(game.dashes, 1);
  run(game, 1.8, () => ({ moveX: 1, moveY: 0 }));
  step(game, { moveX: 1, moveY: 0, dash: true }, DT);
  assert.equal(game.dashes, 2);
});

test("collecting a shard raises combo, score, and respawns a shard", () => {
  const game = createGame({ seed: 11 });
  const shard = game.shards[0];
  game.player.x = shard.x;
  game.player.y = shard.y;
  game.bots.forEach((bot) => { bot.x = 40; bot.y = 40; });
  step(game, {}, DT);
  assert.equal(game.shardsCollected, 1);
  assert.equal(game.combo, 1);
  assert.ok(game.score >= 25);
  assert.equal(game.shards.length, 7);
});

test("combo multiplier steps every four pickups and caps at x5", () => {
  assert.equal(comboMultiplier(0), 1);
  assert.equal(comboMultiplier(3), 1);
  assert.equal(comboMultiplier(4), 2);
  assert.equal(comboMultiplier(12), 4);
  assert.equal(comboMultiplier(100), 5);
});

test("combo expires when the chain window closes", () => {
  const game = createGame({ seed: 13 });
  game.combo = 6;
  game.comboTimer = 0.05;
  game.player.x = 60;
  game.player.y = 480;
  game.zone.x = 850;
  game.zone.y = 90;
  run(game, 0.2);
  assert.equal(game.combo, 0);
});

test("holding the zone alone scores; a rival inside contests it", () => {
  const game = createGame({ seed: 17 });
  game.player.x = game.zone.x;
  game.player.y = game.zone.y;
  game.bots.forEach((bot, index) => { bot.x = 50 + index * 40; bot.y = 50; bot.stun = 5; });
  const before = game.score;
  run(game, 1);
  assert.ok(game.score > before + 40);
  assert.ok(game.zoneSeconds > 0.9);
  assert.equal(game.zone.held, true);

  game.bots[0].x = game.zone.x + 30;
  game.bots[0].y = game.zone.y;
  game.bots[0].stun = 0;
  game.player.invulnerable = 5;
  step(game, {}, DT);
  assert.equal(game.zone.contested, true);
  assert.equal(game.zone.held, true); // contested holding still scores, at a reduced rate
});

test("zone rotates after its timer and keeps a minimum distance", () => {
  const game = createGame({ seed: 19 });
  const first = { x: game.zone.x, y: game.zone.y };
  game.zone.timer = 0.01;
  run(game, 0.1);
  assert.ok(game.zone.timer > 11);
  assert.notDeepEqual({ x: game.zone.x, y: game.zone.y }, first);
});

test("dashing through a rival staggers it and scores", () => {
  const game = createGame({ seed: 23 });
  const bot = game.bots[0];
  bot.x = game.player.x + 24;
  bot.y = game.player.y;
  game.player.dashTime = 0.2;
  const before = game.score;
  step(game, {}, DT);
  assert.ok(bot.stun > 1);
  assert.ok(game.score >= before + 60);
});

test("a rival knockback resets combo unless a shield absorbs it", () => {
  const game = createGame({ seed: 29 });
  game.combo = 8;
  game.comboTimer = 3;
  const bot = game.bots[0];
  bot.x = game.player.x + 20;
  bot.y = game.player.y;
  step(game, {}, DT);
  assert.equal(game.combo, 0);
  assert.equal(game.knockbacks, 1);

  const shielded = createGame({ seed: 29 });
  shielded.combo = 8;
  shielded.comboTimer = 3;
  shielded.player.shield = 5;
  shielded.bots[0].x = shielded.player.x + 20;
  shielded.bots[0].y = shielded.player.y;
  step(shielded, {}, DT);
  assert.equal(shielded.combo, 8);
  assert.equal(shielded.player.shield, 0);
  assert.equal(shielded.player.stun, 0);
});

test("power-ups apply their effect when collected", () => {
  for (const [kind, field] of [["shield", "shield"], ["magnet", "magnet"], ["overclock", "overclock"]]) {
    const game = createGame({ seed: 31 });
    game.powerups.push({ id: 999, kind, x: game.player.x, y: game.player.y, r: 15, pulse: 0 });
    step(game, {}, DT);
    assert.ok(game.player[field] > 7, `${kind} should set ${field}`);
    assert.equal(game.powerups.length, 0);
  }
});

test("magnet pulls nearby shards toward the player", () => {
  const game = createGame({ seed: 37 });
  game.player.magnet = 5;
  const shard = game.shards[0];
  shard.x = game.player.x + 120;
  shard.y = game.player.y;
  const before = Math.abs(shard.x - game.player.x);
  run(game, 0.25);
  assert.ok(Math.abs(shard.x - game.player.x) < before - 30 || game.shardsCollected > 0);
});

test("pulse ring rewards a dash-through and punishes standing still", () => {
  const phased = createGame({ seed: 41 });
  phased.player.x = ARENA.width / 2 + 200;
  phased.player.y = ARENA.height / 2;
  phased.player.dashTime = 0.5;
  phased.pulse.active = true;
  phased.pulse.r = 195;
  const before = phased.score;
  step(phased, {}, DT);
  assert.ok(phased.score >= before + 80);

  const hit = createGame({ seed: 41 });
  hit.player.x = ARENA.width / 2 + 200;
  hit.player.y = ARENA.height / 2;
  hit.combo = 5;
  hit.pulse.active = true;
  hit.pulse.r = 195;
  step(hit, {}, DT);
  assert.equal(hit.combo, 0);
  assert.ok(hit.player.stun > 0);
});

test("bots move toward objectives and stay in bounds over a full round", () => {
  const game = createGame({ seed: 43, difficulty: "pro", duration: 60 });
  run(game, 60, (state) => autopilotInput(state));
  assert.equal(game.phase, "finished");
  for (const bot of game.bots) {
    assert.ok(bot.x >= bot.r && bot.x <= ARENA.width - bot.r);
    assert.ok(bot.y >= bot.r && bot.y <= ARENA.height - bot.r);
  }
});

test("autopilot completes a round with a meaningful score", () => {
  const game = createGame({ seed: 20261212, difficulty: "casual", duration: 60 });
  run(game, 60, (state) => autopilotInput(state));
  const summary = summarize(game);
  assert.equal(game.phase, "finished");
  assert.ok(summary.score > 700, `autopilot scored ${summary.score}`);
  assert.ok(summary.shardsCollected > 5);
  assert.ok(summary.zoneSeconds > 3);
});

test("same seed and inputs replay to the same score", () => {
  const play = () => {
    const game = createGame({ seed: 99, difficulty: "pro", duration: 30 });
    run(game, 30, (state) => autopilotInput(state));
    return summarize(game);
  };
  assert.deepEqual(play(), play());
});

test("pro difficulty scores faster than casual for identical play", () => {
  const casual = createGame({ seed: 53, difficulty: "casual", duration: 20 });
  const pro = createGame({ seed: 53, difficulty: "pro", duration: 20 });
  // Identical forced zone hold isolates the score scale from bot behavior.
  for (const game of [casual, pro]) {
    game.player.x = game.zone.x;
    game.player.y = game.zone.y;
    game.bots.forEach((bot) => { bot.stun = 30; bot.x = 40; bot.y = 40; });
    run(game, 2);
  }
  assert.ok(pro.score > casual.score * 1.15);
});

test("rank thresholds are ordered and difficulty-aware", () => {
  assert.equal(rankForScore(0), "D");
  assert.equal(rankForScore(800), "C");
  assert.equal(rankForScore(1450), "B");
  assert.equal(rankForScore(2200), "A");
  assert.equal(rankForScore(3000), "S");
  assert.equal(rankForScore(3000 * 1.25, "pro"), "S");
});

test("leaderboard sanitizes names, sorts, and caps entries", () => {
  let board = [];
  board = addLeaderboardEntry(board, { name: "ace!!", score: 900, difficulty: "casual" });
  board = addLeaderboardEntry(board, { name: "pro player", score: 2400, difficulty: "pro" });
  for (let i = 0; i < 10; i += 1) {
    board = addLeaderboardEntry(board, { name: `P${i}`, score: 100 + i });
  }
  assert.equal(board.length, 8);
  assert.equal(board[0].score, 2400);
  assert.ok(board.every((entry) => /^[A-Z0-9 ]+$/.test(entry.name)));
  assert.ok(board.every((entry, index) => index === 0 || board[index - 1].score >= entry.score));
});

test("finished games ignore further steps", () => {
  const game = createGame({ seed: 59, duration: 1 });
  run(game, 1.2, (state) => autopilotInput(state));
  assert.equal(game.phase, "finished");
  const score = game.score;
  run(game, 2, () => ({ moveX: 1, dash: true }));
  assert.equal(game.score, score);
});

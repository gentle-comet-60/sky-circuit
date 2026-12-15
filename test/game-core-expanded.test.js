import assert from "node:assert/strict";
import test from "node:test";
import {
  ARENA, DIFFICULTIES, POWERUP_TYPES, addLeaderboardEntry, autopilotInput,
  clamp, comboMultiplier, createGame, distance, mulberry32, rankForScore,
  step, summarize,
} from "../src/game-core.js";

const DT = 1 / 60;

function run(state, seconds, inputFor = () => ({})) {
  const frames = Math.round(seconds / DT);
  for (let i = 0; i < frames; i += 1) step(state, inputFor(state, i), DT);
  return state;
}

// Park rivals, shards and the zone away from the player so a test measures
// only the rule it names, not incidental contact.
function isolate(game) {
  game.bots.forEach((bot, index) => { bot.x = 40 + index * 40; bot.y = 40; bot.stun = 99; });
  game.shards.forEach((shard, index) => { shard.x = 60 + index * 30; shard.y = 500; });
  game.zone.x = 880;
  game.zone.y = 80;
  return game;
}

function zoneGame(contested) {
  const game = createGame({ seed: 17 });
  game.player.x = game.zone.x;
  game.player.y = game.zone.y;
  game.bots.forEach((bot, index) => { bot.x = 50 + index * 40; bot.y = 50; bot.stun = 99; });
  game.shards.forEach((shard, index) => { shard.x = 60 + index * 30; shard.y = 500; });
  if (contested) {
    game.bots[0].x = game.zone.x + 30;
    game.bots[0].y = game.zone.y;
    game.bots[0].stun = 0;
    game.player.invulnerable = 99;
  }
  return game;
}

// --- Helpers and constants ---

test("clamp bounds values on both sides and passes through inside values", () => {
  assert.equal(clamp(-5, 0, 10), 0);
  assert.equal(clamp(15, 0, 10), 10);
  assert.equal(clamp(4, 0, 10), 4);
  assert.equal(clamp(0, 0, 10), 0);
  assert.equal(clamp(10, 0, 10), 10);
});

test("distance follows the 3-4-5 triangle", () => {
  assert.equal(distance({ x: 0, y: 0 }, { x: 30, y: 40 }), 50);
  assert.equal(distance({ x: -10, y: -10 }, { x: 20, y: 30 }), 50);
});

test("distance is symmetric and zero for the same point", () => {
  const a = { x: 123, y: 456 };
  const b = { x: 700, y: 80 };
  assert.equal(distance(a, b), distance(b, a));
  assert.equal(distance(a, a), 0);
});

test("different RNG seeds produce different sequences", () => {
  const a = mulberry32(1);
  const b = mulberry32(2);
  const valuesA = Array.from({ length: 10 }, () => a());
  const valuesB = Array.from({ length: 10 }, () => b());
  assert.notDeepEqual(valuesA, valuesB);
});

test("seed zero RNG is still deterministic and bounded", () => {
  const a = mulberry32(0);
  const b = mulberry32(0);
  const values = Array.from({ length: 50 }, () => a());
  assert.deepEqual(values, Array.from({ length: 50 }, () => b()));
  assert.ok(values.every((value) => value >= 0 && value < 1));
  assert.ok(new Set(values).size > 40, "sequence should not collapse to a constant");
});

test("combo multiplier floors fractional combos and never drops below x1", () => {
  assert.equal(comboMultiplier(-8), 1);
  assert.equal(comboMultiplier(-1), 1);
  assert.equal(comboMultiplier(3.9), 1);
  assert.equal(comboMultiplier(4.1), 2);
});

test("combo multiplier boundaries at x2, x3, x4 and the x5 cap", () => {
  assert.equal(comboMultiplier(7), 2);
  assert.equal(comboMultiplier(8), 3);
  assert.equal(comboMultiplier(11), 3);
  assert.equal(comboMultiplier(15), 4);
  assert.equal(comboMultiplier(16), 5);
  assert.equal(comboMultiplier(19), 5);
});

test("rank thresholds are exclusive just below each boundary", () => {
  assert.equal(rankForScore(799), "D");
  assert.equal(rankForScore(1449), "C");
  assert.equal(rankForScore(2199), "B");
  assert.equal(rankForScore(2999), "A");
});

test("pro rank thresholds scale with the 25 percent score bonus", () => {
  assert.equal(rankForScore(999, "pro"), "D");
  assert.equal(rankForScore(1000, "pro"), "C");
  assert.equal(rankForScore(3749, "pro"), "A");
  assert.equal(rankForScore(3750, "pro"), "S");
});

test("rank for an unknown difficulty uses the casual scale", () => {
  assert.equal(rankForScore(800, "nightmare"), "C");
  assert.equal(rankForScore(3000, undefined), "S");
});

test("pro difficulty is faster, more aggressive and pays more than casual", () => {
  assert.ok(DIFFICULTIES.pro.botSpeed > DIFFICULTIES.casual.botSpeed);
  assert.ok(DIFFICULTIES.pro.botAggression > DIFFICULTIES.casual.botAggression);
  assert.equal(DIFFICULTIES.casual.scoreScale, 1);
  assert.equal(DIFFICULTIES.pro.scoreScale, 1.25);
});

test("power-up pool is exactly shield, magnet and overclock", () => {
  assert.deepEqual([...POWERUP_TYPES].sort(), ["magnet", "overclock", "shield"]);
});

// --- Game creation ---

test("a default game is a 60 second casual round with the player centred", () => {
  const game = createGame();
  assert.equal(game.difficulty, "casual");
  assert.equal(game.duration, 60);
  assert.equal(game.timeLeft, 60);
  assert.equal(game.elapsed, 0);
  assert.equal(game.score, 0);
  assert.equal(game.player.x, ARENA.width / 2);
  assert.equal(game.player.y, ARENA.height / 2);
});

test("pro creation applies the pro settings table", () => {
  const game = createGame({ seed: 4, difficulty: "pro" });
  assert.equal(game.difficulty, "pro");
  assert.equal(game.settings, DIFFICULTIES.pro);
});

test("a custom duration sets both duration and time left", () => {
  const game = createGame({ seed: 4, duration: 30 });
  assert.equal(game.duration, 30);
  assert.equal(game.timeLeft, 30);
});

test("bots start at distinct in-bounds positions with the rival radius", () => {
  const game = createGame({ seed: 6 });
  const starts = new Set(game.bots.map((bot) => `${bot.x},${bot.y}`));
  assert.equal(starts.size, 3);
  for (const bot of game.bots) {
    assert.equal(bot.r, 16);
    assert.ok(bot.x > bot.r && bot.x < ARENA.width - bot.r);
    assert.ok(bot.y > bot.r && bot.y < ARENA.height - bot.r);
    assert.equal(bot.stun, 0);
  }
});

test("initial shards sit inside the spawn margin with unique ids", () => {
  const game = createGame({ seed: 8 });
  assert.equal(new Set(game.shards.map((shard) => shard.id)).size, game.shards.length);
  for (const shard of game.shards) {
    assert.equal(shard.r, 10);
    assert.ok(shard.x >= 48 && shard.x <= ARENA.width - 48);
    assert.ok(shard.y >= 48 && shard.y <= ARENA.height - 48);
  }
});

test("the opening zone has the capture radius, full timer and wall margin", () => {
  const game = createGame({ seed: 9 });
  assert.equal(game.zone.r, 86);
  assert.equal(game.zone.timer, 12);
  assert.ok(game.zone.x >= 130 && game.zone.x <= ARENA.width - 130);
  assert.ok(game.zone.y >= 130 && game.zone.y <= ARENA.height - 130);
  assert.equal(game.zone.held, false);
  assert.equal(game.zone.contested, false);
});

test("the player starts still, facing up, with every timer at zero", () => {
  const { player } = createGame({ seed: 10 });
  assert.equal(player.vx, 0);
  assert.equal(player.vy, 0);
  assert.equal(player.angle, -Math.PI / 2);
  for (const field of ["dashCooldown", "dashTime", "stun", "shield", "magnet", "overclock", "invulnerable"]) {
    assert.equal(player[field], 0, field);
  }
});

test("a new game has no pending events, power-ups or active pulse", () => {
  const game = createGame({ seed: 12 });
  assert.deepEqual(game.events, []);
  assert.deepEqual(game.powerups, []);
  assert.equal(game.pulse.active, false);
  assert.equal(game.pulse.timer, 15);
  assert.equal(game.powerupTimer, 6);
  assert.equal(game.combo, 0);
  assert.equal(game.bestCombo, 0);
});

test("the same seed creates the identical opening layout", () => {
  const a = createGame({ seed: 1234 });
  const b = createGame({ seed: 1234 });
  assert.deepEqual({ x: a.zone.x, y: a.zone.y }, { x: b.zone.x, y: b.zone.y });
  assert.deepEqual(
    a.shards.map((shard) => [shard.x, shard.y]),
    b.shards.map((shard) => [shard.x, shard.y]),
  );
  assert.deepEqual(a.bots.map((bot) => bot.wanderSeed), b.bots.map((bot) => bot.wanderSeed));
});

test("different seeds create different opening layouts", () => {
  const a = createGame({ seed: 1 });
  const b = createGame({ seed: 2 });
  assert.notDeepEqual({ x: a.zone.x, y: a.zone.y }, { x: b.zone.x, y: b.zone.y });
  assert.notDeepEqual(
    a.shards.map((shard) => [shard.x, shard.y]),
    b.shards.map((shard) => [shard.x, shard.y]),
  );
});

// --- Clock and movement ---

test("an oversized frame step is clamped to a twentieth of a second", () => {
  const game = isolate(createGame({ seed: 14 }));
  step(game, {}, 10);
  assert.ok(Math.abs(game.elapsed - 0.05) < 1e-9);
  assert.ok(Math.abs(game.timeLeft - 59.95) < 1e-9);
});

test("a zero-length step does not advance the round clock", () => {
  const game = isolate(createGame({ seed: 14 }));
  step(game, { moveX: 1 }, 0);
  assert.equal(game.elapsed, 0);
  assert.equal(game.timeLeft, 60);
  assert.equal(game.phase, "playing");
});

test("time left counts down in step with elapsed time", () => {
  const game = isolate(createGame({ seed: 15, duration: 60 }));
  run(game, 2.5);
  assert.ok(Math.abs(game.elapsed - 2.5) < 0.02);
  assert.ok(Math.abs(game.timeLeft - 57.5) < 0.02);
});

test("moving left and up decreases both coordinates", () => {
  const game = isolate(createGame({ seed: 16 }));
  const { x, y } = game.player;
  run(game, 0.5, () => ({ moveX: -1, moveY: -1 }));
  assert.ok(game.player.x < x - 50);
  assert.ok(game.player.y < y - 50);
});

test("diagonal movement covers the same distance as straight movement", () => {
  const straight = isolate(createGame({ seed: 18 }));
  const diagonal = isolate(createGame({ seed: 18 }));
  const start = { x: straight.player.x, y: straight.player.y };
  run(straight, 0.5, () => ({ moveX: 1, moveY: 0 }));
  run(diagonal, 0.5, () => ({ moveX: 1, moveY: 1 }));
  const straightDistance = distance(start, straight.player);
  const diagonalDistance = distance(start, diagonal.player);
  assert.ok(Math.abs(straightDistance - diagonalDistance) < 1,
    `straight ${straightDistance} vs diagonal ${diagonalDistance}`);
});

test("input beyond the unit range is clamped to full tilt", () => {
  const normal = isolate(createGame({ seed: 20 }));
  const exaggerated = isolate(createGame({ seed: 20 }));
  run(normal, 0.5, () => ({ moveX: 1, moveY: 0 }));
  run(exaggerated, 0.5, () => ({ moveX: 5, moveY: 0 }));
  assert.equal(exaggerated.player.x, normal.player.x);
  assert.equal(exaggerated.player.vx, normal.player.vx);
});

test("input inside the deadzone does not move the player", () => {
  const game = isolate(createGame({ seed: 21 }));
  const { x, y } = game.player;
  run(game, 0.5, () => ({ moveX: 0.03, moveY: 0.03 }));
  assert.equal(game.player.x, x);
  assert.equal(game.player.y, y);
});

test("friction bleeds velocity away when input stops", () => {
  const game = isolate(createGame({ seed: 22 }));
  game.player.vx = 300;
  run(game, 0.5);
  assert.ok(game.player.vx > 0 && game.player.vx < 110, `vx ${game.player.vx}`);
});

test("ordinary movement is capped at the player top speed", () => {
  const game = isolate(createGame({ seed: 24 }));
  run(game, 1, () => ({ moveX: 1, moveY: 0 }));
  const speed = Math.hypot(game.player.vx, game.player.vy);
  assert.ok(speed <= 330.01, `speed ${speed}`);
  assert.ok(speed > 300, "player should reach near top speed within a second");
});

test("overclock raises the speed cap and covers more ground", () => {
  const normal = isolate(createGame({ seed: 25 }));
  const boosted = isolate(createGame({ seed: 25 }));
  boosted.player.overclock = 8;
  const startX = normal.player.x;
  run(normal, 1, () => ({ moveX: 1, moveY: 0 }));
  run(boosted, 1, () => ({ moveX: 1, moveY: 0 }));
  assert.ok(Math.hypot(boosted.player.vx, boosted.player.vy) > 390);
  assert.ok(boosted.player.x - startX > normal.player.x - startX + 40);
});

test("a stunned player cannot accelerate", () => {
  const game = isolate(createGame({ seed: 26 }));
  game.player.stun = 1;
  const { x, y } = game.player;
  run(game, 0.25, () => ({ moveX: 1, moveY: 1 }));
  assert.equal(game.player.x, x);
  assert.equal(game.player.y, y);
});

test("a stunned player cannot dash", () => {
  const game = isolate(createGame({ seed: 27 }));
  game.player.stun = 1;
  step(game, { moveX: 1, moveY: 0, dash: true }, DT);
  assert.equal(game.dashes, 0);
  assert.equal(game.player.dashTime, 0);
});

test("dashing with no direction input follows the facing angle", () => {
  const game = isolate(createGame({ seed: 28 }));
  game.player.angle = 0; // facing east
  step(game, { dash: true }, DT);
  assert.equal(game.dashes, 1);
  assert.ok(game.player.vx > 600);
  assert.ok(Math.abs(game.player.vy) < 1);
});

test("a diagonal dash carries dash speed split across both axes", () => {
  const game = isolate(createGame({ seed: 30 }));
  step(game, { moveX: 1, moveY: 1, dash: true }, DT);
  const speed = Math.hypot(game.player.vx, game.player.vy);
  assert.ok(speed > 650 && speed <= 720, `dash speed ${speed}`);
  assert.ok(Math.abs(game.player.vx - game.player.vy) < 1);
  assert.ok(game.player.dashTime > 0.15);
  assert.ok(game.player.dashCooldown > 1.5);
});

test("dashing records an event carrying the dash angle", () => {
  const game = isolate(createGame({ seed: 32 }));
  step(game, { moveX: 0, moveY: 1, dash: true }, DT);
  const event = game.events.find((entry) => entry.type === "dash");
  assert.ok(event, "dash event should be queued for the UI layer");
  assert.ok(Math.abs(event.angle - Math.PI / 2) < 1e-9);
});

test("the player is clamped at the left and top walls", () => {
  const game = isolate(createGame({ seed: 33 }));
  game.bots.forEach((bot) => { bot.x = 850; bot.y = 450; }); // keep the corner clear
  run(game, 4, () => ({ moveX: -1, moveY: -1 }));
  assert.equal(game.player.x, game.player.r + 6);
  assert.equal(game.player.y, game.player.r + 6);
});

// --- Shards, combo and power-ups ---

test("collecting a shard refreshes the combo window and best combo", () => {
  const game = isolate(createGame({ seed: 34 }));
  game.combo = 3;
  game.bestCombo = 3;
  game.comboTimer = 0.4;
  game.shards[0].x = game.player.x;
  game.shards[0].y = game.player.y;
  step(game, {}, DT);
  assert.equal(game.combo, 4);
  assert.equal(game.bestCombo, 4);
  assert.ok(game.comboTimer > 3.4);
});

test("shard payout uses the multiplier earned by that pickup", () => {
  const game = isolate(createGame({ seed: 35 }));
  game.combo = 4;
  game.comboTimer = 3;
  game.shards[0].x = game.player.x;
  game.shards[0].y = game.player.y;
  step(game, {}, DT);
  // The pickup takes the combo to 5, which is x2, so 25 base pays 50.
  assert.equal(game.combo, 5);
  assert.equal(Math.round(game.score), 50);
});

test("two shards touched in one frame are both collected and replaced", () => {
  const game = isolate(createGame({ seed: 36 }));
  for (const shard of game.shards.slice(0, 2)) {
    shard.x = game.player.x;
    shard.y = game.player.y;
  }
  step(game, {}, DT);
  assert.equal(game.shardsCollected, 2);
  assert.equal(game.combo, 2);
  assert.equal(game.shards.length, 7);
});

test("a shard just outside pickup range is left alone", () => {
  const game = isolate(createGame({ seed: 38 }));
  game.shards[0].x = game.player.x + game.player.r + game.shards[0].r + 10;
  game.shards[0].y = game.player.y;
  step(game, {}, DT);
  assert.equal(game.shardsCollected, 0);
  assert.equal(game.combo, 0);
});

test("best combo survives after the chain expires", () => {
  const game = isolate(createGame({ seed: 39 }));
  game.combo = 9;
  game.bestCombo = 9;
  game.comboTimer = 0.05;
  run(game, 0.2);
  assert.equal(game.combo, 0);
  assert.equal(game.bestCombo, 9);
  assert.equal(summarize(game).bestCombo, 9);
});

test("collecting a power-up pays 40 and queues a typed event", () => {
  const game = isolate(createGame({ seed: 40 }));
  game.powerups.push({ id: 900, kind: "shield", x: game.player.x, y: game.player.y, r: 15, pulse: 0 });
  step(game, {}, DT);
  assert.equal(Math.round(game.score), 40);
  const event = game.events.find((entry) => entry.type === "powerup");
  assert.ok(event && event.kind === "shield");
});

test("a power-up spawns when its timer expires, in bounds, timer reset", () => {
  const game = isolate(createGame({ seed: 42 }));
  game.powerupTimer = 0.01;
  step(game, {}, DT);
  assert.equal(game.powerups.length, 1);
  assert.ok(POWERUP_TYPES.includes(game.powerups[0].kind));
  assert.ok(game.powerups[0].x >= 70 && game.powerups[0].x <= ARENA.width - 70);
  assert.ok(game.powerups[0].y >= 70 && game.powerups[0].y <= ARENA.height - 70);
  assert.ok(game.powerupTimer > 8.9);
  assert.ok(game.events.some((entry) => entry.type === "powerupSpawn"));
});

test("no power-up spawns before the first spawn timer runs out", () => {
  const game = isolate(createGame({ seed: 44 }));
  run(game, 5);
  assert.equal(game.powerups.length, 0);
  assert.ok(game.powerupTimer > 0.9 && game.powerupTimer < 1.1);
});

test("shield, magnet, overclock and invulnerability all tick down", () => {
  const game = isolate(createGame({ seed: 45 }));
  game.player.shield = 5;
  game.player.magnet = 5;
  game.player.overclock = 5;
  game.player.invulnerable = 5;
  run(game, 1);
  for (const field of ["shield", "magnet", "overclock", "invulnerable"]) {
    assert.ok(game.player[field] > 3.9 && game.player[field] < 4.1, `${field} ${game.player[field]}`);
  }
});

test("magnet leaves shards beyond its reach untouched", () => {
  const game = isolate(createGame({ seed: 46 }));
  game.player.magnet = 5;
  game.shards[0].x = game.player.x + 220;
  game.shards[0].y = game.player.y;
  run(game, 0.25);
  assert.equal(game.shards[0].x, game.player.x + 220);
  assert.equal(game.shardsCollected, 0);
});

test("magnet pulls a diagonal shard closer without teleporting it in", () => {
  const game = isolate(createGame({ seed: 47 }));
  game.player.magnet = 5;
  game.shards[0].x = game.player.x + 90;
  game.shards[0].y = game.player.y + 90;
  const before = distance(game.player, game.shards[0]);
  run(game, 0.2);
  const after = distance(game.player, game.shards[0]);
  assert.ok(after < before - 40, `distance ${before} -> ${after}`);
  assert.equal(game.shardsCollected, 0);
});

test("a power-up outside pickup range stays on the field", () => {
  const game = isolate(createGame({ seed: 48 }));
  game.powerups.push({ id: 901, kind: "magnet", x: game.player.x + 70, y: game.player.y, r: 15, pulse: 0 });
  step(game, {}, DT);
  assert.equal(game.powerups.length, 1);
  assert.equal(game.player.magnet, 0);
  assert.equal(game.score, 0);
});

// --- Capture zone ---

test("holding the zone alone pays the full 55 points per second", () => {
  const game = zoneGame(false);
  run(game, 1);
  assert.ok(Math.abs(game.score - 55) < 0.5, `score ${game.score}`);
  assert.equal(game.zone.contested, false);
});

test("a contested zone pays the reduced 22 points per second", () => {
  const game = zoneGame(true);
  run(game, 1);
  assert.ok(Math.abs(game.score - 22) < 0.5, `score ${game.score}`);
  assert.equal(game.zone.contested, true);
  assert.ok(Math.abs(game.zoneSeconds - 1) < 0.02);
});

test("standing outside the zone earns no zone score or seconds", () => {
  const game = isolate(createGame({ seed: 49 }));
  game.player.x = 100;
  game.player.y = 450;
  run(game, 1);
  assert.equal(game.score, 0);
  assert.equal(game.zoneSeconds, 0);
  assert.equal(game.zone.held, false);
});

test("holding the zone keeps the combo window topped up", () => {
  const game = zoneGame(false);
  game.combo = 5;
  game.comboTimer = 0.1;
  step(game, {}, DT);
  assert.equal(game.combo, 5);
  assert.ok(game.comboTimer >= 1.2);
});

test("holding the zone emits periodic zone tick events", () => {
  const game = zoneGame(false);
  run(game, 40 * DT);
  assert.ok(game.events.some((entry) => entry.type === "zoneTick"));
});

test("a stunned rival inside the zone does not contest it", () => {
  const game = zoneGame(false);
  game.bots[0].x = game.zone.x;
  game.bots[0].y = game.zone.y;
  game.bots[0].stun = 5;
  step(game, {}, DT);
  assert.equal(game.zone.held, true);
  assert.equal(game.zone.contested, false);
});

test("zone rotation queues an event and clears held and contested", () => {
  const game = isolate(createGame({ seed: 50 }));
  game.zone.timer = 0.01;
  step(game, {}, DT);
  assert.ok(game.events.some((entry) => entry.type === "zone"));
  assert.ok(game.zone.timer > 11.9);
  assert.equal(game.zone.held, false);
  assert.equal(game.zone.contested, false);
});

// --- Rival contact, pulse ring and finishing ---

test("knockback throws the player away from the rival and grants brief immunity", () => {
  const game = isolate(createGame({ seed: 51 }));
  game.bots[0].stun = 0;
  game.bots[0].x = game.player.x - 20;
  game.bots[0].y = game.player.y;
  step(game, {}, DT);
  assert.ok(game.player.vx > 400, `vx ${game.player.vx}`);
  assert.ok(Math.abs(game.player.invulnerable - 0.9) < 0.02);
  assert.equal(game.knockbacks, 1);
});

test("an invulnerable player brushes off rival contact", () => {
  const game = isolate(createGame({ seed: 52 }));
  game.combo = 6;
  game.comboTimer = 3;
  game.player.invulnerable = 5;
  game.bots[0].stun = 0;
  game.bots[0].x = game.player.x + 20;
  game.bots[0].y = game.player.y;
  step(game, {}, DT);
  assert.equal(game.knockbacks, 0);
  assert.equal(game.combo, 6);
  assert.equal(game.player.stun, 0);
});

test("a shielded knockback still counts, breaks the shield and spares the combo", () => {
  const game = isolate(createGame({ seed: 54 }));
  game.combo = 6;
  game.comboTimer = 3;
  game.player.shield = 5;
  game.bots[0].stun = 0;
  game.bots[0].x = game.player.x + 20;
  game.bots[0].y = game.player.y;
  step(game, {}, DT);
  assert.equal(game.knockbacks, 1);
  assert.equal(game.player.shield, 0);
  assert.equal(game.player.stun, 0);
  assert.equal(game.combo, 6);
  assert.ok(game.events.some((entry) => entry.type === "shieldBreak"));
});

test("staggering a rival knocks it away, stuns it and queues an event", () => {
  const game = isolate(createGame({ seed: 55 }));
  game.bots[0].stun = 0;
  game.bots[0].x = game.player.x + 24;
  game.bots[0].y = game.player.y;
  game.player.dashTime = 0.2;
  step(game, {}, DT);
  assert.ok(game.bots[0].vx > 300, `bot vx ${game.bots[0].vx}`);
  assert.ok(Math.abs(game.bots[0].stun - 1.4) < 0.02);
  assert.ok(game.events.some((entry) => entry.type === "stagger"));
});

test("dashing into an already stunned rival pays no stagger bonus", () => {
  const game = isolate(createGame({ seed: 56 }));
  game.bots[0].stun = 2;
  game.bots[0].x = game.player.x + 20;
  game.bots[0].y = game.player.y;
  game.player.dashTime = 0.2;
  const before = game.score;
  step(game, {}, DT);
  assert.equal(game.score, before);
  assert.ok(game.bots[0].stun > 1.9, "existing stun should only tick down");
  assert.equal(game.knockbacks, 1);
});

test("overlapping rivals are pushed apart to their minimum spacing", () => {
  const game = isolate(createGame({ seed: 57 }));
  game.bots[0].x = 200;
  game.bots[0].y = 200;
  game.bots[1].x = 210;
  game.bots[1].y = 200;
  game.bots[2].x = 800;
  game.bots[2].y = 400;
  step(game, {}, DT);
  assert.ok(distance(game.bots[0], game.bots[1]) >= 35.9);
});

test("a stunned rival slides to a stop instead of steering", () => {
  const game = isolate(createGame({ seed: 58 }));
  const bot = game.bots[0];
  bot.x = 200;
  bot.y = 200;
  bot.vx = 300;
  bot.vy = 0;
  bot.stun = 5;
  run(game, 1);
  assert.ok(Math.hypot(bot.vx, bot.vy) < 20);
  assert.ok(bot.x > 200 && bot.x < 330, `bot slid to ${bot.x}`);
});

test("the pulse ring starts on its timer and then expands", () => {
  const game = isolate(createGame({ seed: 60 }));
  game.pulse.timer = 0.01;
  step(game, {}, DT);
  assert.equal(game.pulse.active, true);
  assert.ok(game.events.some((entry) => entry.type === "pulseStart"));
  step(game, {}, DT);
  assert.ok(game.pulse.r > 0);
});

test("the pulse ring ends past its maximum radius and re-arms its timer", () => {
  const game = isolate(createGame({ seed: 61 }));
  game.pulse.active = true;
  game.pulse.r = 619;
  step(game, {}, DT);
  assert.equal(game.pulse.active, false);
  assert.equal(game.pulse.timer, 15);
});

test("a shield absorbs the pulse ring and preserves the combo", () => {
  const game = isolate(createGame({ seed: 62 }));
  game.player.x = ARENA.width / 2 + 200;
  game.player.y = ARENA.height / 2;
  game.combo = 5;
  game.comboTimer = 3;
  game.player.shield = 5;
  game.pulse.active = true;
  game.pulse.r = 195;
  step(game, {}, DT);
  assert.equal(game.player.shield, 0);
  assert.equal(game.combo, 5);
  assert.equal(game.player.stun, 0);
  assert.ok(game.events.some((entry) => entry.type === "shieldBreak"));
});

test("an invulnerable player consumes the pulse ring without penalty", () => {
  const game = isolate(createGame({ seed: 63 }));
  game.player.x = ARENA.width / 2 + 200;
  game.player.y = ARENA.height / 2;
  game.combo = 5;
  game.comboTimer = 3;
  game.player.invulnerable = 5;
  game.pulse.active = true;
  game.pulse.r = 195;
  step(game, {}, DT);
  assert.equal(game.pulse.hitDone, true);
  assert.equal(game.combo, 5);
  assert.equal(game.player.stun, 0);
});

test("a pulse ring far from the player has no effect", () => {
  const game = isolate(createGame({ seed: 64 }));
  game.combo = 5;
  game.comboTimer = 3;
  game.pulse.active = true;
  game.pulse.r = 300;
  step(game, {}, DT);
  assert.equal(game.pulse.hitDone, false);
  assert.equal(game.combo, 5);
  assert.equal(game.player.stun, 0);
});

test("reaching the duration finishes the round with a finish event and rank", () => {
  const game = isolate(createGame({ seed: 65, duration: 0.05 }));
  run(game, 0.2);
  assert.equal(game.phase, "finished");
  assert.equal(game.timeLeft, 0);
  const finish = game.events.find((entry) => entry.type === "finish");
  assert.ok(finish);
  assert.equal(finish.rank, rankForScore(game.score, game.difficulty));
});

// --- Autopilot, summary, leaderboard and round invariants ---

test("autopilot returns a unit-length steering vector", () => {
  const game = createGame({ seed: 66 });
  game.player.x = 100;
  game.player.y = 270;
  game.zone.x = 800;
  game.zone.y = 270;
  game.bots.forEach((bot) => { bot.x = 900; bot.y = 500; });
  game.shards.forEach((shard) => { shard.x = 900; shard.y = 60; });
  const input = autopilotInput(game);
  assert.ok(Math.abs(Math.hypot(input.moveX, input.moveY) - 1) < 1e-9);
  assert.ok(input.moveX > 0.99);
});

test("autopilot dashes toward a distant zone only when the dash is ready", () => {
  const game = createGame({ seed: 67 });
  game.player.x = 100;
  game.player.y = 270;
  game.zone.x = 800;
  game.zone.y = 270;
  game.bots.forEach((bot) => { bot.x = 900; bot.y = 500; });
  game.shards.forEach((shard) => { shard.x = 900; shard.y = 60; });
  assert.equal(autopilotInput(game).dash, true);
  game.player.dashCooldown = 1;
  assert.equal(autopilotInput(game).dash, false);
});

test("autopilot detours to a shard close to its path", () => {
  const game = createGame({ seed: 68 });
  game.player.x = 480;
  game.player.y = 270;
  game.zone.x = 850;
  game.zone.y = 270;
  game.bots.forEach((bot) => { bot.x = 900; bot.y = 500; });
  game.shards.forEach((shard, index) => { shard.x = 60; shard.y = 60 + index * 10; });
  game.shards[0].x = 480;
  game.shards[0].y = 190; // due north, zone due east
  const input = autopilotInput(game);
  assert.ok(input.moveY < -0.99, `moveY ${input.moveY}`);
  assert.ok(Math.abs(input.moveX) < 0.01);
});

test("autopilot detours to a nearby power-up", () => {
  const game = createGame({ seed: 69 });
  game.player.x = 480;
  game.player.y = 270;
  game.zone.x = 850;
  game.zone.y = 270;
  game.bots.forEach((bot) => { bot.x = 900; bot.y = 500; });
  game.shards.forEach((shard) => { shard.x = 60; shard.y = 60; });
  game.powerups.push({ id: 902, kind: "shield", x: 480, y: 100, r: 15, pulse: 0 });
  const input = autopilotInput(game);
  assert.ok(input.moveY < -0.99, `moveY ${input.moveY}`);
});

test("autopilot steers away from a rival closing in beside it", () => {
  const game = createGame({ seed: 70 });
  game.player.x = 480;
  game.player.y = 270;
  game.zone.x = 480;
  game.zone.y = 80; // target due north
  game.bots.forEach((bot) => { bot.x = 900; bot.y = 500; });
  game.bots[0].x = 540; // rival due east, 60 away
  game.bots[0].y = 270;
  game.shards.forEach((shard) => { shard.x = 60; shard.y = 60; });
  const input = autopilotInput(game);
  assert.ok(input.moveX < -0.3, `moveX ${input.moveX} should bend west, away from the rival`);
  assert.ok(input.moveY < 0);
});

test("summarize rounds score and zone seconds for display", () => {
  const game = createGame({ seed: 71, difficulty: "pro" });
  game.score = 1234.6;
  game.zoneSeconds = 12.34;
  game.bestCombo = 9;
  game.shardsCollected = 14;
  game.knockbacks = 2;
  game.dashes = 7;
  assert.deepEqual(summarize(game), {
    score: 1235,
    rank: rankForScore(1234.6, "pro"),
    bestCombo: 9,
    shardsCollected: 14,
    zoneSeconds: 12.3,
    knockbacks: 2,
    dashes: 7,
    difficulty: "pro",
  });
});

test("leaderboard defaults blank names, truncates long ones and floors scores", () => {
  let board = addLeaderboardEntry([], { name: "!!!", score: -50 });
  assert.equal(board[0].name, "ACE");
  assert.equal(board[0].score, 0);
  board = addLeaderboardEntry(board, { name: "abcdefghij", score: 100.6 });
  assert.equal(board[0].name, "ABCDEFGH");
  assert.equal(board[0].score, 101);
  const limited = addLeaderboardEntry(board, { name: "new", score: 5000 }, 2);
  assert.equal(limited.length, 2);
  assert.equal(board.length, 2, "the original board is not mutated");
  assert.equal(limited[0].rank, "S");
});

test("a full autopilot round keeps score monotonic, shards stocked and player in bounds", () => {
  const game = createGame({ seed: 777, difficulty: "casual", duration: 60 });
  let previousScore = 0;
  for (let frame = 0; frame < 3600; frame += 1) {
    step(game, autopilotInput(game), DT);
    assert.ok(game.score >= previousScore, `score fell at frame ${frame}`);
    previousScore = game.score;
    assert.equal(game.shards.length, 7, `shard count drifted at frame ${frame}`);
    assert.ok(game.player.x >= game.player.r && game.player.x <= ARENA.width - game.player.r);
    assert.ok(game.player.y >= game.player.r && game.player.y <= ARENA.height - game.player.r);
    assert.ok(Number.isFinite(game.score) && Number.isFinite(game.player.x) && Number.isFinite(game.player.y));
  }
  assert.equal(game.phase, "finished");
});

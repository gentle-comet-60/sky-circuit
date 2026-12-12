// Sky Circuit — deterministic game logic.
// Pure simulation with no DOM, audio, or rendering dependencies, so the
// full rule set can be unit-tested in Node and replayed from a seed.

export const ARENA = { width: 960, height: 540 };

export const DIFFICULTIES = {
  casual: { label: "Casual", botSpeed: 168, botAggression: 0.45, scoreScale: 1 },
  pro: { label: "Pro", botSpeed: 205, botAggression: 0.75, scoreScale: 1.25 },
};

export const POWERUP_TYPES = ["shield", "magnet", "overclock"];

const PLAYER_RADIUS = 17;
const BOT_RADIUS = 16;
const PLAYER_ACCEL = 1500;
const PLAYER_MAX_SPEED = 330;
const DASH_SPEED = 720;
const DASH_COOLDOWN = 1.6;
const COMBO_WINDOW = 3.5;
const ZONE_RADIUS = 86;
const ZONE_ROTATE_SECONDS = 12;
const SHARD_TARGET = 7;
const POWERUP_INTERVAL = 9;
const PULSE_INTERVAL = 15;

/** Small seeded PRNG (mulberry32) so rounds and tests are reproducible. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
export const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** Combo multiplier grows every 4 chained pickups, capped at x5. */
export function comboMultiplier(combo) {
  return clamp(1 + Math.floor(combo / 4), 1, 5);
}

export function rankForScore(score, difficulty = "casual") {
  const scale = DIFFICULTIES[difficulty]?.scoreScale ?? 1;
  const adjusted = score / scale;
  if (adjusted >= 3000) return "S";
  if (adjusted >= 2200) return "A";
  if (adjusted >= 1450) return "B";
  if (adjusted >= 800) return "C";
  return "D";
}

/** Insert an entry into a leaderboard, sorted desc, capped at `limit`. */
export function addLeaderboardEntry(board, entry, limit = 8) {
  const clean = {
    name: String(entry.name || "ACE").toUpperCase().replace(/[^A-Z0-9 ]/g, "").slice(0, 8) || "ACE",
    score: Math.max(0, Math.round(entry.score || 0)),
    rank: entry.rank || rankForScore(entry.score || 0, entry.difficulty),
    difficulty: entry.difficulty === "pro" ? "pro" : "casual",
  };
  return [...board, clean].sort((a, b) => b.score - a.score).slice(0, limit);
}

function randomPoint(rng, margin) {
  return {
    x: margin + rng() * (ARENA.width - margin * 2),
    y: margin + rng() * (ARENA.height - margin * 2),
  };
}

function spawnShard(state) {
  const point = randomPoint(state.rng, 48);
  state.shards.push({ id: state.nextId++, x: point.x, y: point.y, r: 10, pulse: state.rng() * Math.PI * 2 });
}

function moveZone(state, first = false) {
  // Keep the new zone away from the player's current position so rotating
  // the zone always creates a decision: chase it or farm shards.
  let point = randomPoint(state.rng, 130);
  for (let attempt = 0; attempt < 12 && !first; attempt += 1) {
    if (distance(point, state.player) > 260) break;
    point = randomPoint(state.rng, 130);
  }
  state.zone = { x: point.x, y: point.y, r: ZONE_RADIUS, timer: ZONE_ROTATE_SECONDS, contested: false, held: false };
  state.events.push({ type: "zone", x: point.x, y: point.y });
}

export function createGame({ seed = 1, difficulty = "casual", duration = 60 } = {}) {
  const settings = DIFFICULTIES[difficulty] ?? DIFFICULTIES.casual;
  const state = {
    seed,
    difficulty: DIFFICULTIES[difficulty] ? difficulty : "casual",
    settings,
    rng: mulberry32(seed),
    nextId: 1,
    phase: "playing",
    timeLeft: duration,
    duration,
    elapsed: 0,
    score: 0,
    combo: 0,
    bestCombo: 0,
    comboTimer: 0,
    shardsCollected: 0,
    zoneSeconds: 0,
    knockbacks: 0,
    dashes: 0,
    player: {
      x: ARENA.width / 2, y: ARENA.height / 2, vx: 0, vy: 0, r: PLAYER_RADIUS,
      angle: -Math.PI / 2, dashCooldown: 0, dashTime: 0, stun: 0,
      shield: 0, magnet: 0, overclock: 0, invulnerable: 0,
    },
    bots: [],
    shards: [],
    powerups: [],
    zone: null,
    pulse: { active: false, r: 0, hitDone: false, timer: PULSE_INTERVAL },
    powerupTimer: 6,
    events: [],
  };

  const botStarts = [
    { x: 140, y: 110 }, { x: ARENA.width - 140, y: 110 }, { x: ARENA.width / 2, y: ARENA.height - 100 },
  ];
  state.bots = botStarts.map((start, index) => ({
    id: index, x: start.x, y: start.y, vx: 0, vy: 0, r: BOT_RADIUS,
    angle: 0, stun: 0, wanderSeed: state.rng() * 1000, hue: index,
  }));

  moveZone(state, true);
  for (let i = 0; i < SHARD_TARGET; i += 1) spawnShard(state);
  state.events.length = 0;
  return state;
}

function award(state, basePoints, x, y, label) {
  // Keep fractional points: zone scoring accrues per frame, and rounding
  // here would erase both the rate and the Pro score scale. Display and
  // summarize() round for presentation.
  const points = basePoints * comboMultiplier(state.combo) * state.settings.scoreScale;
  state.score += points;
  if (label) state.events.push({ type: "score", x, y, points: Math.round(points), label });
  return points;
}

function steer(entity, targetX, targetY, speed, dt, responsiveness = 6) {
  const dx = targetX - entity.x;
  const dy = targetY - entity.y;
  const length = Math.hypot(dx, dy) || 1;
  const blend = clamp(responsiveness * dt, 0, 1);
  entity.vx += ((dx / length) * speed - entity.vx) * blend;
  entity.vy += ((dy / length) * speed - entity.vy) * blend;
}

function integrate(entity, dt) {
  entity.x = clamp(entity.x + entity.vx * dt, entity.r + 6, ARENA.width - entity.r - 6);
  entity.y = clamp(entity.y + entity.vy * dt, entity.r + 6, ARENA.height - entity.r - 6);
  if (Math.hypot(entity.vx, entity.vy) > 12) entity.angle = Math.atan2(entity.vy, entity.vx);
}

function updatePlayer(state, input, dt) {
  const player = state.player;
  player.dashCooldown = Math.max(0, player.dashCooldown - dt);
  player.dashTime = Math.max(0, player.dashTime - dt);
  player.stun = Math.max(0, player.stun - dt);
  player.shield = Math.max(0, player.shield - dt);
  player.magnet = Math.max(0, player.magnet - dt);
  player.overclock = Math.max(0, player.overclock - dt);
  player.invulnerable = Math.max(0, player.invulnerable - dt);

  const moveX = clamp(input.moveX || 0, -1, 1);
  const moveY = clamp(input.moveY || 0, -1, 1);
  const length = Math.hypot(moveX, moveY);

  if (player.stun <= 0 && length > 0.05) {
    const boost = player.overclock > 0 ? 1.22 : 1;
    player.vx += (moveX / Math.max(1, length)) * PLAYER_ACCEL * boost * dt;
    player.vy += (moveY / Math.max(1, length)) * PLAYER_ACCEL * boost * dt;
  }

  if (input.dash && player.stun <= 0 && player.dashCooldown <= 0) {
    const dashAngle = length > 0.05 ? Math.atan2(moveY, moveX) : player.angle;
    player.vx = Math.cos(dashAngle) * DASH_SPEED;
    player.vy = Math.sin(dashAngle) * DASH_SPEED;
    player.dashCooldown = DASH_COOLDOWN;
    player.dashTime = 0.22;
    state.dashes += 1;
    state.events.push({ type: "dash", x: player.x, y: player.y, angle: dashAngle });
  }

  // Friction, then a soft speed cap that still lets dashes carry.
  const friction = Math.pow(0.12, dt);
  player.vx *= friction;
  player.vy *= friction;
  const speed = Math.hypot(player.vx, player.vy);
  const cap = player.dashTime > 0 ? DASH_SPEED : PLAYER_MAX_SPEED * (player.overclock > 0 ? 1.22 : 1);
  if (speed > cap) {
    player.vx = (player.vx / speed) * cap;
    player.vy = (player.vy / speed) * cap;
  }
  integrate(player, dt);
}

function botTarget(state, bot) {
  const aggression = state.settings.botAggression;
  const zoneDistance = distance(bot, state.zone);
  const playerDistance = distance(bot, state.player);
  // Aggressive bots shadow the player near the zone; the rest contest the
  // zone or drift to the nearest shard so the arena never feels static.
  if (playerDistance < 230 && bot.id === 0 && aggression > 0.5) return state.player;
  // Two rivals contest the zone; the third hunts shards so the whole arena
  // stays in play and the zone is winnable, not permanently camped.
  if (bot.id < 2 && zoneDistance > 40) return state.zone;
  let nearest = null;
  let nearestDistance = Infinity;
  for (const shard of state.shards) {
    const d = distance(bot, shard);
    if (d < nearestDistance) { nearestDistance = d; nearest = shard; }
  }
  return nearest ?? state.zone;
}

function updateBots(state, dt) {
  const escalation = 1 + Math.min(0.35, state.elapsed / state.duration * 0.35);
  for (const bot of state.bots) {
    bot.stun = Math.max(0, bot.stun - dt);
    if (bot.stun > 0) {
      bot.vx *= Math.pow(0.05, dt);
      bot.vy *= Math.pow(0.05, dt);
    } else {
      const target = botTarget(state, bot);
      const wobble = Math.sin(state.elapsed * 2.1 + bot.wanderSeed) * 26;
      steer(bot, target.x + wobble, target.y - wobble, state.settings.botSpeed * escalation, dt, 3.2);
    }
    integrate(bot, dt);
  }
  // Separation so bots read as three rivals, not one stacked sprite.
  for (let i = 0; i < state.bots.length; i += 1) {
    for (let j = i + 1; j < state.bots.length; j += 1) {
      const a = state.bots[i];
      const b = state.bots[j];
      const d = distance(a, b);
      const minimum = a.r + b.r + 4;
      if (d > 0 && d < minimum) {
        const push = (minimum - d) / 2;
        const nx = (b.x - a.x) / d;
        const ny = (b.y - a.y) / d;
        a.x -= nx * push; a.y -= ny * push;
        b.x += nx * push; b.y += ny * push;
      }
    }
  }
}

function updateCollisions(state) {
  const player = state.player;
  for (const bot of state.bots) {
    if (distance(player, bot) >= player.r + bot.r) continue;
    const angle = Math.atan2(player.y - bot.y, player.x - bot.x);
    if (player.dashTime > 0 && bot.stun <= 0) {
      // Dashing through a rival staggers it and pays out — the core risk play.
      bot.stun = 1.4;
      bot.vx = -Math.cos(angle) * 340;
      bot.vy = -Math.sin(angle) * 340;
      award(state, 60, bot.x, bot.y - 24, "STAGGER");
      state.events.push({ type: "stagger", x: bot.x, y: bot.y });
    } else if (player.invulnerable <= 0) {
      player.vx = Math.cos(angle) * 430;
      player.vy = Math.sin(angle) * 430;
      player.invulnerable = 0.9;
      state.knockbacks += 1;
      if (player.shield > 0) {
        player.shield = 0;
        state.events.push({ type: "shieldBreak", x: player.x, y: player.y });
      } else {
        player.stun = 0.45;
        state.combo = 0;
        state.comboTimer = 0;
        state.events.push({ type: "knockback", x: player.x, y: player.y });
      }
    }
  }
}

function updatePickups(state, dt) {
  const player = state.player;
  for (const shard of state.shards) {
    shard.pulse += dt * 4;
    const d = distance(player, shard);
    if (player.magnet > 0 && d < 170 && d > 1) {
      shard.x += ((player.x - shard.x) / d) * 340 * dt;
      shard.y += ((player.y - shard.y) / d) * 340 * dt;
    }
  }
  let collected = 0;
  state.shards = state.shards.filter((shard) => {
    if (distance(player, shard) > player.r + shard.r + 4) return true;
    collected += 1;
    state.combo += 1;
    state.bestCombo = Math.max(state.bestCombo, state.combo);
    state.comboTimer = COMBO_WINDOW;
    state.shardsCollected += 1;
    award(state, 25, shard.x, shard.y - 16, null);
    state.events.push({ type: "shard", x: shard.x, y: shard.y, combo: state.combo });
    return false;
  });
  // Respawn after filtering so new shards are not discarded with the old array.
  for (let i = 0; i < collected; i += 1) spawnShard(state);

  state.powerups = state.powerups.filter((powerup) => {
    powerup.pulse += dt * 3;
    if (distance(player, powerup) > player.r + powerup.r + 4) return true;
    if (powerup.kind === "shield") player.shield = 8;
    if (powerup.kind === "magnet") player.magnet = 8;
    if (powerup.kind === "overclock") player.overclock = 8;
    award(state, 40, powerup.x, powerup.y - 22, powerup.kind.toUpperCase());
    state.events.push({ type: "powerup", kind: powerup.kind, x: powerup.x, y: powerup.y });
    return false;
  });
}

function updateZone(state, dt) {
  const zone = state.zone;
  zone.timer -= dt;
  const playerInside = distance(state.player, zone) < zone.r;
  const botInside = state.bots.some((bot) => distance(bot, zone) < zone.r && bot.stun <= 0);
  zone.held = playerInside;
  zone.contested = playerInside && botInside;
  if (zone.held) {
    // Holding alone pays full rate; a rival inside cuts it to 40% rather
    // than zero, so fighting for position is always worth something.
    const rate = zone.contested ? 22 : 55;
    state.zoneSeconds += dt;
    state.comboTimer = Math.max(state.comboTimer, 1.2);
    award(state, rate * dt, zone.x, zone.y - zone.r - 8, null);
    if (Math.floor(state.zoneSeconds * 2) !== Math.floor((state.zoneSeconds - dt) * 2)) {
      state.events.push({ type: "zoneTick", x: state.player.x, y: state.player.y - 30 });
    }
  }
  if (zone.timer <= 0) moveZone(state);
}

function updatePulse(state, dt) {
  const pulse = state.pulse;
  if (!pulse.active) {
    pulse.timer -= dt;
    if (pulse.timer <= 0) {
      pulse.active = true;
      pulse.r = 0;
      pulse.hitDone = false;
      state.events.push({ type: "pulseStart", x: ARENA.width / 2, y: ARENA.height / 2 });
    }
    return;
  }
  pulse.r += 300 * dt;
  const player = state.player;
  const playerDistance = Math.hypot(player.x - ARENA.width / 2, player.y - ARENA.height / 2);
  if (!pulse.hitDone && Math.abs(playerDistance - pulse.r) < 26) {
    pulse.hitDone = true;
    if (player.dashTime > 0) {
      award(state, 80, player.x, player.y - 30, "PHASED");
      state.events.push({ type: "phased", x: player.x, y: player.y });
    } else if (player.shield > 0) {
      player.shield = 0;
      state.events.push({ type: "shieldBreak", x: player.x, y: player.y });
    } else if (player.invulnerable <= 0) {
      player.stun = 0.7;
      player.invulnerable = 1;
      state.combo = 0;
      state.events.push({ type: "pulseHit", x: player.x, y: player.y });
    }
  }
  if (pulse.r > 620) {
    pulse.active = false;
    pulse.timer = PULSE_INTERVAL;
  }
}

/**
 * Advance the simulation by dt seconds.
 * The input object carries moveX, moveY (each in [-1, 1]) and dash.
 * Events accumulate on state.events for the UI layer to drain.
 */
export function step(state, input = {}, dt = 1 / 60) {
  if (state.phase !== "playing") return state;
  const safeDt = clamp(dt, 0, 0.05);
  state.elapsed += safeDt;
  state.timeLeft = Math.max(0, state.duration - state.elapsed);

  if (state.comboTimer > 0) {
    state.comboTimer -= safeDt;
    if (state.comboTimer <= 0) state.combo = 0;
  }

  state.powerupTimer -= safeDt;
  if (state.powerupTimer <= 0) {
    state.powerupTimer = POWERUP_INTERVAL;
    const point = randomPoint(state.rng, 70);
    const kind = POWERUP_TYPES[Math.floor(state.rng() * POWERUP_TYPES.length)];
    state.powerups.push({ id: state.nextId++, kind, x: point.x, y: point.y, r: 15, pulse: 0 });
    state.events.push({ type: "powerupSpawn", kind, x: point.x, y: point.y });
  }

  updatePlayer(state, input, safeDt);
  updateBots(state, safeDt);
  updateCollisions(state);
  updatePickups(state, safeDt);
  updateZone(state, safeDt);
  updatePulse(state, safeDt);

  if (state.elapsed >= state.duration - 1e-6) {
    state.timeLeft = 0;
    state.phase = "finished";
    state.events.push({ type: "finish", score: state.score, rank: rankForScore(state.score, state.difficulty) });
  }
  return state;
}

/** Simple steering used by attract mode and the scripted demo. */
export function autopilotInput(state) {
  const player = state.player;
  const zoneDistance = distance(player, state.zone);
  let target = state.zone;
  if (zoneDistance < state.zone.r * 0.55) {
    // Hold the zone, but drift toward nearby shards without leaving it.
    const nearby = state.shards
      .filter((shard) => distance(shard, state.zone) < state.zone.r)
      .sort((a, b) => distance(player, a) - distance(player, b))[0];
    target = nearby ?? state.zone;
  } else {
    const nearestShard = [...state.shards].sort((a, b) => distance(player, a) - distance(player, b))[0];
    if (nearestShard && distance(player, nearestShard) < 110) target = nearestShard;
    const powerup = state.powerups[0];
    if (powerup && distance(player, powerup) < 260) target = powerup;
  }
  let dx = target.x - player.x;
  let dy = target.y - player.y;
  const targetLength = Math.hypot(dx, dy) || 1;
  dx /= targetLength;
  dy /= targetLength;
  // Steer around rivals instead of pinballing off them; a dash is kept for
  // crossing the arena or escaping a rival that is already on top of us.
  let nearestBot = Infinity;
  for (const bot of state.bots) {
    const d = distance(player, bot);
    nearestBot = Math.min(nearestBot, d);
    if (d < 105 && bot.stun <= 0) {
      const weight = (105 - d) / 105 * 1.6;
      dx += ((player.x - bot.x) / (d || 1)) * weight;
      dy += ((player.y - bot.y) / (d || 1)) * weight;
    }
  }
  const length = Math.hypot(dx, dy) || 1;
  const dash = (zoneDistance > 330 && player.dashCooldown <= 0) || nearestBot < 46;
  return { moveX: dx / length, moveY: dy / length, dash };
}

export function summarize(state) {
  return {
    score: Math.round(state.score),
    rank: rankForScore(state.score, state.difficulty),
    bestCombo: state.bestCombo,
    shardsCollected: state.shardsCollected,
    zoneSeconds: Math.round(state.zoneSeconds * 10) / 10,
    knockbacks: state.knockbacks,
    dashes: state.dashes,
    difficulty: state.difficulty,
  };
}

import {
  ARENA, addLeaderboardEntry, autopilotInput, comboMultiplier,
  createGame, step, summarize,
} from "./game-core.js";

const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");
const params = new URLSearchParams(location.search);
const demoMode = params.get("demo") === "1";
const roundDuration = Math.min(90, Math.max(15, Number(params.get("duration")) || 60));

const elements = {
  score: document.getElementById("hudScore"),
  time: document.getElementById("hudTime"),
  timeBar: document.getElementById("timeBarFill"),
  combo: document.getElementById("hudCombo"),
  comboBar: document.getElementById("comboBarFill"),
  dash: document.getElementById("hudDash"),
  dashBar: document.getElementById("dashBarFill"),
  menu: document.getElementById("menuOverlay"),
  pause: document.getElementById("pauseOverlay"),
  finish: document.getElementById("finishOverlay"),
  status: document.getElementById("statusLine"),
  leaderboard: document.getElementById("leaderboardList"),
  rank: document.getElementById("rankBadge"),
  finishScore: document.getElementById("finishScore"),
  finishStats: document.getElementById("finishStats"),
  initials: document.getElementById("initialsInput"),
  touch: document.getElementById("touchControls"),
  joystick: document.getElementById("joystick"),
  knob: document.getElementById("joystickKnob"),
};

let difficulty = params.get("difficulty") === "pro" ? "pro" : "casual";
let game = createGame({ seed: 20261212, difficulty, duration: roundDuration });
let mode = "menu"; // menu | countdown | playing | paused | finished | attract
let countdown = 0;
let lastTimestamp = performance.now();
let idleSeconds = 0;
let shake = 0;
let calmFx = matchMedia("(prefers-reduced-motion: reduce)").matches;
let soundOn = true;
let audioContext = null;
let particles = [];
let floaters = [];
let trails = [];
let savedThisRound = false;

const keys = new Set();
const touchInput = { moveX: 0, moveY: 0, dash: false };
const BOT_COLORS = ["#fb7185", "#f472b6", "#a78bfa"];
const POWERUP_STYLE = {
  shield: { color: "#38bdf8", glyph: "S", label: "Shield" },
  magnet: { color: "#34d399", glyph: "M", label: "Magnet" },
  overclock: { color: "#facc15", glyph: "O", label: "Overclock" },
};

function setStatus(text) {
  elements.status.textContent = text;
}

function loadLeaderboard() {
  try {
    const parsed = JSON.parse(localStorage.getItem("sky-circuit-leaderboard-v1") || "[]");
    return Array.isArray(parsed) ? parsed.slice(0, 8) : [];
  } catch {
    return [];
  }
}

function renderLeaderboard() {
  const board = loadLeaderboard();
  elements.leaderboard.innerHTML = "";
  if (board.length === 0) {
    const item = document.createElement("li");
    item.className = "leaderboard-empty";
    item.textContent = "No scores yet — be the first on the board.";
    elements.leaderboard.append(item);
    return;
  }
  for (const entry of board) {
    const item = document.createElement("li");
    const name = document.createElement("span");
    name.className = "board-name";
    name.textContent = entry.name;
    const meta = document.createElement("span");
    meta.className = "board-meta";
    meta.textContent = `${entry.rank} · ${entry.difficulty === "pro" ? "Pro" : "Casual"}`;
    const score = document.createElement("span");
    score.className = "board-score";
    score.textContent = entry.score.toLocaleString();
    item.append(name, meta, score);
    elements.leaderboard.append(item);
  }
}

// --- Sound: short synthesized cues, no audio files. ---
function ensureAudio() {
  if (!soundOn) return null;
  if (!audioContext) {
    const AudioCtor = window.AudioContext || /** @type {typeof AudioContext} */ (window["webkitAudioContext"]);
    if (!AudioCtor) return null;
    audioContext = new AudioCtor();
  }
  if (audioContext.state === "suspended") audioContext.resume().catch(() => {});
  return audioContext;
}

function tone(frequency, seconds = 0.12, type = "sine", volume = 0.08, slideTo = null) {
  const audio = ensureAudio();
  if (!audio || audio.state !== "running") return;
  const oscillator = audio.createOscillator();
  const gain = audio.createGain();
  const start = audio.currentTime;
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, start);
  if (slideTo) oscillator.frequency.exponentialRampToValueAtTime(slideTo, start + seconds);
  gain.gain.setValueAtTime(volume, start);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
  oscillator.connect(gain).connect(audio.destination);
  oscillator.start(start);
  oscillator.stop(start + seconds);
}

const SOUNDS = {
  shard: () => tone(760 + Math.min(500, game.combo * 45), 0.1, "triangle", 0.07, 1180),
  dash: () => tone(240, 0.16, "sawtooth", 0.035, 620),
  stagger: () => { tone(180, 0.18, "square", 0.06, 90); tone(880, 0.12, "triangle", 0.06); },
  knockback: () => tone(160, 0.22, "square", 0.07, 70),
  powerup: () => { tone(523, 0.12, "triangle", 0.07); setTimeout(() => tone(784, 0.16, "triangle", 0.07), 80); },
  zone: () => tone(440, 0.14, "sine", 0.05, 660),
  pulseStart: () => tone(196, 0.3, "sine", 0.06, 392),
  phased: () => tone(990, 0.18, "triangle", 0.07, 1480),
  finish: () => [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, 0.22, "triangle", 0.08), i * 120)),
  countdown: () => tone(440, 0.12, "sine", 0.07),
  go: () => tone(880, 0.25, "triangle", 0.09),
};

// --- Effects ---
function burst(x, y, color, count = 14, speed = 190) {
  if (calmFx) count = Math.min(4, count);
  for (let i = 0; i < count; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const velocity = speed * (0.35 + Math.random() * 0.85);
    particles.push({
      x, y, vx: Math.cos(angle) * velocity, vy: Math.sin(angle) * velocity,
      life: 0.55 + Math.random() * 0.35, maxLife: 0.9, color, r: 2 + Math.random() * 3,
    });
  }
}

function floater(x, y, text, color = "#eef6ff") {
  floaters.push({ x, y, text, color, life: 1 });
}

function drainEvents() {
  for (const event of game.events.splice(0)) {
    switch (event.type) {
      case "shard":
        burst(event.x, event.y, "#facc15", 10, 150);
        SOUNDS.shard();
        break;
      case "score":
        floater(event.x, event.y, `${event.label} +${event.points}`, "#fef08a");
        break;
      case "dash":
        SOUNDS.dash();
        break;
      case "stagger":
        burst(event.x, event.y, "#fb7185", 18, 230);
        shake = Math.max(shake, calmFx ? 0 : 5);
        SOUNDS.stagger();
        break;
      case "knockback":
        burst(event.x, event.y, "#fb7185", 16, 210);
        floater(event.x, event.y - 30, "COMBO LOST", "#fda4af");
        shake = Math.max(shake, calmFx ? 0 : 7);
        SOUNDS.knockback();
        break;
      case "shieldBreak":
        burst(event.x, event.y, "#38bdf8", 16, 200);
        floater(event.x, event.y - 30, "SHIELD DOWN", "#7dd3fc");
        break;
      case "powerup":
        burst(event.x, event.y, POWERUP_STYLE[event.kind].color, 18, 210);
        SOUNDS.powerup();
        break;
      case "zone":
        floater(event.x, event.y - 100, "NEW ZONE", "#7dd3fc");
        SOUNDS.zone();
        break;
      case "zoneTick":
        // The zone label already shows HOLDING; a floater every half second
        // would bury the player. Intentionally quiet.
        break;
      case "pulseStart":
        floater(ARENA.width / 2, 74, "PULSE — DASH THROUGH IT", "#6ee7b7");
        SOUNDS.pulseStart();
        break;
      case "phased":
        burst(event.x, event.y, "#34d399", 20, 240);
        SOUNDS.phased();
        break;
      case "pulseHit":
        floater(event.x, event.y - 32, "PULSE HIT", "#fda4af");
        shake = Math.max(shake, calmFx ? 0 : 7);
        SOUNDS.knockback();
        break;
      case "finish":
        finishRound();
        break;
      default:
        break;
    }
  }
}

// --- Flow ---
function showOverlay(which) {
  elements.menu.classList.toggle("is-visible", which === "menu");
  elements.pause.hidden = which !== "pause";
  elements.pause.classList.toggle("is-visible", which === "pause");
  elements.finish.hidden = which !== "finish";
  elements.finish.classList.toggle("is-visible", which === "finish");
  elements.touch.classList.toggle("is-active", which === "none");
  elements.touch.setAttribute("aria-hidden", which === "none" ? "false" : "true");
}

function startRound({ attract = false } = {}) {
  ensureAudio();
  game = createGame({
    seed: attract || demoMode ? 424242 : (Date.now() % 2147483647),
    difficulty,
    duration: roundDuration,
  });
  particles = [];
  floaters = [];
  trails = [];
  savedThisRound = false;
  mode = attract ? "attract" : "countdown";
  countdown = attract ? 0 : 3.2;
  idleSeconds = 0;
  showOverlay("none");
  setStatus(attract ? "Attract mode — press any key or tap Start to play." : "Round starting…");
  if (attract) document.getElementById("startButton").textContent = "Start round";
}

function finishRound() {
  const summary = summarize(game);
  mode = "finished";
  SOUNDS.finish();
  burst(game.player.x, game.player.y, "#facc15", 42, 320);
  elements.rank.textContent = summary.rank;
  elements.finishScore.textContent = `${summary.score.toLocaleString()} points`;
  const stats = [
    ["Best combo", `x${comboMultiplier(summary.bestCombo)} · ${summary.bestCombo}`],
    ["Shards", summary.shardsCollected],
    ["Zone held", `${summary.zoneSeconds}s`],
    ["Knockbacks", summary.knockbacks],
  ];
  elements.finishStats.innerHTML = "";
  for (const [label, value] of stats) {
    const box = document.createElement("div");
    const term = document.createElement("dt");
    term.textContent = label;
    const detail = document.createElement("dd");
    detail.textContent = value;
    box.append(term, detail);
    elements.finishStats.append(box);
  }
  showOverlay("finish");
  setStatus(`Round complete — rank ${summary.rank}. Save your score or play again.`);
  if (demoMode) {
    setTimeout(() => {
      elements.initials.value = "ACE";
      saveScore();
    }, 1600);
  } else {
    elements.initials.focus({ preventScroll: true });
  }
}

function saveScore() {
  if (savedThisRound || mode !== "finished") return;
  const summary = summarize(game);
  const board = addLeaderboardEntry(loadLeaderboard(), {
    name: elements.initials.value || "ACE",
    score: summary.score,
    rank: summary.rank,
    difficulty,
  });
  try {
    localStorage.setItem("sky-circuit-leaderboard-v1", JSON.stringify(board));
  } catch {
    // Private browsing can block storage; the round result still stands.
  }
  savedThisRound = true;
  renderLeaderboard();
  setStatus("Score saved to the booth leaderboard.");
}

function currentInput() {
  let moveX = touchInput.moveX;
  let moveY = touchInput.moveY;
  if (keys.has("arrowleft") || keys.has("a")) moveX -= 1;
  if (keys.has("arrowright") || keys.has("d")) moveX += 1;
  if (keys.has("arrowup") || keys.has("w")) moveY -= 1;
  if (keys.has("arrowdown") || keys.has("s")) moveY += 1;
  const dash = keys.has(" ") || keys.has("shift") || touchInput.dash;
  return { moveX, moveY, dash };
}

// --- Rendering ---
function drawArena() {
  const gradient = ctx.createRadialGradient(480, 250, 80, 480, 270, 720);
  gradient.addColorStop(0, "#0c2a4d");
  gradient.addColorStop(0.55, "#081c36");
  gradient.addColorStop(1, "#050f20");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, ARENA.width, ARENA.height);

  ctx.strokeStyle = "rgba(125,190,255,0.09)";
  ctx.lineWidth = 1;
  for (let x = 0; x <= ARENA.width; x += 60) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, ARENA.height); ctx.stroke();
  }
  for (let y = 0; y <= ARENA.height; y += 60) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(ARENA.width, y); ctx.stroke();
  }
  ctx.strokeStyle = "rgba(56,189,248,0.35)";
  ctx.lineWidth = 3;
  ctx.strokeRect(8, 8, ARENA.width - 16, ARENA.height - 16);
  ctx.beginPath();
  ctx.arc(ARENA.width / 2, ARENA.height / 2, 62, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(125,190,255,0.16)";
  ctx.stroke();
}

function drawZone(now) {
  const zone = game.zone;
  const pulse = calmFx ? 0 : Math.sin(now / 280) * 4;
  const color = zone.held ? "#34d399" : zone.contested ? "#fb7185" : "#38bdf8";
  ctx.save();
  ctx.beginPath();
  ctx.arc(zone.x, zone.y, zone.r + pulse, 0, Math.PI * 2);
  ctx.fillStyle = zone.held ? "rgba(52,211,153,0.16)" : "rgba(56,189,248,0.13)";
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = color;
  ctx.setLineDash([14, 9]);
  ctx.lineDashOffset = calmFx ? 0 : -now / 45;
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.arc(zone.x, zone.y, 30, -Math.PI / 2, -Math.PI / 2 + (zone.timer / 12) * Math.PI * 2);
  ctx.lineWidth = 6;
  ctx.strokeStyle = "rgba(238,246,255,0.75)";
  ctx.stroke();
  ctx.fillStyle = "#eef6ff";
  ctx.font = "800 15px Inter, system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(zone.held ? "HOLDING" : zone.contested ? "CONTESTED" : "CAPTURE", zone.x, zone.y + 5);
  ctx.restore();
}

function drawShard(shard) {
  const bob = calmFx ? 0 : Math.sin(shard.pulse) * 3;
  ctx.save();
  ctx.translate(shard.x, shard.y + bob);
  ctx.rotate(Math.PI / 4);
  ctx.shadowColor = "#facc15";
  ctx.shadowBlur = calmFx ? 0 : 16;
  ctx.fillStyle = "#facc15";
  const size = shard.r * 1.25;
  ctx.fillRect(-size / 2, -size / 2, size, size);
  ctx.fillStyle = "#fef9c3";
  ctx.fillRect(-size / 4, -size / 4, size / 2, size / 2);
  ctx.restore();
}

function drawPowerup(powerup) {
  const style = POWERUP_STYLE[powerup.kind];
  const bob = calmFx ? 0 : Math.sin(powerup.pulse) * 4;
  ctx.save();
  ctx.translate(powerup.x, powerup.y + bob);
  ctx.shadowColor = style.color;
  ctx.shadowBlur = calmFx ? 0 : 18;
  ctx.beginPath();
  ctx.arc(0, 0, powerup.r + 4, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(5,15,32,0.85)";
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = style.color;
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = style.color;
  ctx.font = "900 17px Inter, system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(style.glyph, 0, 1);
  ctx.font = "750 11px Inter, system-ui, sans-serif";
  ctx.fillStyle = "#eef6ff";
  ctx.fillText(style.label.toUpperCase(), 0, powerup.r + 16);
  ctx.restore();
}

function drawShip(entity, bodyColor, accentColor, isPlayer) {
  ctx.save();
  ctx.translate(entity.x, entity.y);
  ctx.rotate(entity.angle);
  ctx.shadowColor = bodyColor;
  ctx.shadowBlur = calmFx ? 0 : 18;
  ctx.beginPath();
  ctx.moveTo(entity.r + 7, 0);
  ctx.lineTo(-entity.r, -entity.r * 0.78);
  ctx.lineTo(-entity.r * 0.55, 0);
  ctx.lineTo(-entity.r, entity.r * 0.78);
  ctx.closePath();
  ctx.fillStyle = bodyColor;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.beginPath();
  ctx.arc(2, 0, entity.r * 0.42, 0, Math.PI * 2);
  ctx.fillStyle = accentColor;
  ctx.fill();
  ctx.restore();

  if (isPlayer && entity.shield > 0) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(entity.x, entity.y, entity.r + 11, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(56,189,248,0.85)";
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();
  }
  if (entity.stun > 0) {
    ctx.save();
    ctx.fillStyle = "#fef08a";
    ctx.font = "900 16px Inter, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("✦ ✦", entity.x, entity.y - entity.r - 12);
    ctx.restore();
  }
}

function render(now) {
  ctx.save();
  if (shake > 0.2) {
    ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    shake *= 0.86;
  }
  drawArena();
  drawZone(now);

  if (game.pulse.active) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(ARENA.width / 2, ARENA.height / 2, game.pulse.r, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(52,211,153,0.9)";
    ctx.lineWidth = 10;
    ctx.shadowColor = "#34d399";
    ctx.shadowBlur = calmFx ? 0 : 22;
    ctx.stroke();
    ctx.restore();
  }

  for (const shard of game.shards) drawShard(shard);
  for (const powerup of game.powerups) drawPowerup(powerup);

  for (const trail of trails) {
    ctx.save();
    ctx.globalAlpha = trail.life * 0.35;
    ctx.beginPath();
    ctx.arc(trail.x, trail.y, trail.r, 0, Math.PI * 2);
    ctx.fillStyle = trail.color;
    ctx.fill();
    ctx.restore();
  }

  game.bots.forEach((bot, index) => drawShip(bot, BOT_COLORS[index], "#fff1f2", false));
  const playerBlink = game.player.invulnerable > 0 && Math.floor(now / 90) % 2 === 0;
  if (!playerBlink || mode !== "playing") {
    drawShip(game.player, game.player.overclock > 0 ? "#facc15" : "#38bdf8", "#082f49", true);
  }

  for (const particle of particles) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, particle.life / particle.maxLife);
    ctx.beginPath();
    ctx.arc(particle.x, particle.y, particle.r, 0, Math.PI * 2);
    ctx.fillStyle = particle.color;
    ctx.fill();
    ctx.restore();
  }

  ctx.save();
  ctx.textAlign = "center";
  ctx.font = "850 16px Inter, system-ui, sans-serif";
  for (const item of floaters) {
    ctx.globalAlpha = Math.min(1, item.life * 1.6);
    ctx.fillStyle = item.color;
    ctx.fillText(item.text, item.x, item.y);
  }
  ctx.restore();

  if (mode === "attract") {
    ctx.save();
    ctx.fillStyle = "rgba(4,12,24,0.72)";
    ctx.fillRect(0, ARENA.height - 58, ARENA.width, 58);
    ctx.fillStyle = "#eef6ff";
    ctx.font = "850 24px Inter, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("ATTRACT MODE — press any key to play", ARENA.width / 2, ARENA.height - 22);
    ctx.restore();
  }

  if (mode === "countdown") {
    const label = countdown > 0.35 ? String(Math.ceil(countdown - 0.2)) : "GO";
    ctx.save();
    ctx.fillStyle = "rgba(4,12,24,0.45)";
    ctx.fillRect(0, 0, ARENA.width, ARENA.height);
    ctx.fillStyle = label === "GO" ? "#34d399" : "#facc15";
    ctx.font = "950 110px Inter, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, ARENA.width / 2, ARENA.height / 2);
    ctx.restore();
  }
  ctx.restore();
}

function updateHud() {
  elements.score.textContent = Math.round(game.score).toLocaleString();
  elements.time.textContent = game.timeLeft.toFixed(1);
  elements.timeBar.style.width = `${(game.timeLeft / game.duration) * 100}%`;
  const multiplier = comboMultiplier(game.combo);
  elements.combo.textContent = game.combo > 0 ? `x${multiplier} · ${game.combo}` : "x1";
  elements.comboBar.style.width = `${Math.max(0, Math.min(1, game.comboTimer / 3.5)) * 100}%`;
  const dashReady = game.player.dashCooldown <= 0;
  elements.dash.textContent = dashReady ? "Ready" : `${game.player.dashCooldown.toFixed(1)}s`;
  elements.dashBar.style.width = `${(1 - game.player.dashCooldown / 1.6) * 100}%`;
}

function updateEffects(dt) {
  particles = particles.filter((particle) => {
    particle.life -= dt;
    particle.x += particle.vx * dt;
    particle.y += particle.vy * dt;
    particle.vx *= 0.94;
    particle.vy *= 0.94;
    return particle.life > 0;
  });
  floaters = floaters.filter((item) => {
    item.life -= dt * 0.85;
    item.y -= 42 * dt;
    return item.life > 0;
  });
  trails = trails.filter((trail) => {
    trail.life -= dt * 2.4;
    return trail.life > 0;
  });
  if ((mode === "playing" || mode === "attract") && !calmFx) {
    const speed = Math.hypot(game.player.vx, game.player.vy);
    if (speed > 190) {
      trails.push({
        x: game.player.x, y: game.player.y,
        r: game.player.dashTime > 0 ? 13 : 8,
        color: game.player.dashTime > 0 ? "#7dd3fc" : "#0ea5e9",
        life: 0.42,
      });
    }
  }
}

let lastCountdownSecond = 4;
function frame(timestamp) {
  const dt = Math.min(0.05, (timestamp - lastTimestamp) / 1000 || 0.016);
  lastTimestamp = timestamp;

  if (mode === "menu") {
    idleSeconds += dt;
    // Gentle menu simulation behind the overlay keeps the booth alive.
    step(game, autopilotInput(game), dt * 0.55);
    game.events.length = 0;
    if (game.phase === "finished") {
      game = createGame({ seed: 20261212 + Math.floor(timestamp), difficulty, duration: roundDuration });
    }
    if (idleSeconds > 18 && !demoMode) startRound({ attract: true });
  } else if (mode === "countdown") {
    countdown -= dt;
    const second = Math.ceil(countdown - 0.2);
    if (second !== lastCountdownSecond && second >= 1) {
      lastCountdownSecond = second;
      SOUNDS.countdown();
    }
    if (countdown <= 0) {
      mode = "playing";
      lastCountdownSecond = 4;
      SOUNDS.go();
      setStatus("Hold the zone, chain shards, dash through rivals.");
    }
  } else if (mode === "playing" || mode === "attract") {
    const input = mode === "attract" || demoMode ? autopilotInput(game) : currentInput();
    step(game, input, dt);
    drainEvents();
    if (mode === "attract" && game.phase === "finished") startRound({ attract: true });
  }

  updateEffects(dt);
  updateHud();
  render(timestamp);
  requestAnimationFrame(frame);
}

// --- Controls ---
function setDifficulty(next) {
  difficulty = next;
  for (const [id, value] of [["difficultyCasual", "casual"], ["difficultyPro", "pro"]]) {
    const button = document.getElementById(id);
    const active = value === next;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
  }
  if (mode === "menu") {
    game = createGame({ seed: 20261212, difficulty, duration: roundDuration });
  }
  setStatus(next === "pro" ? "Pro: faster rivals, +25% score." : "Casual: a friendlier booth round.");
}

document.getElementById("difficultyCasual").addEventListener("click", () => setDifficulty("casual"));
document.getElementById("difficultyPro").addEventListener("click", () => setDifficulty("pro"));
document.getElementById("startButton").addEventListener("click", () => startRound());
document.getElementById("playAgainButton").addEventListener("click", () => startRound());
document.getElementById("resumeButton").addEventListener("click", () => {
  mode = "playing";
  showOverlay("none");
  setStatus("Resumed.");
});
document.getElementById("restartFromPause").addEventListener("click", () => startRound());
document.getElementById("leaderboardForm").addEventListener("submit", (event) => {
  event.preventDefault();
  saveScore();
});

const soundButton = document.getElementById("soundToggle");
soundButton.addEventListener("click", () => {
  soundOn = !soundOn;
  soundButton.textContent = soundOn ? "Sound on" : "Sound off";
  soundButton.setAttribute("aria-pressed", String(soundOn));
  if (soundOn) ensureAudio();
});
const motionButton = document.getElementById("motionToggle");
motionButton.setAttribute("aria-pressed", String(calmFx));
motionButton.addEventListener("click", () => {
  calmFx = !calmFx;
  motionButton.setAttribute("aria-pressed", String(calmFx));
  setStatus(calmFx ? "Calm effects on: less shake, glow, and particles." : "Full effects on.");
});

addEventListener("keydown", (event) => {
  const key = event.key.toLowerCase();
  if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(key) && mode === "playing") {
    event.preventDefault();
  }
  if (mode === "attract") {
    startRound();
    return;
  }
  idleSeconds = 0;
  if ((key === "p" || key === "escape") && mode === "playing") {
    mode = "paused";
    showOverlay("pause");
    setStatus("Paused.");
    return;
  }
  if ((key === "p" || key === "escape") && mode === "paused") {
    mode = "playing";
    showOverlay("none");
    return;
  }
  if (key === "enter" && mode === "menu" && document.activeElement?.tagName !== "BUTTON") {
    startRound();
    return;
  }
  keys.add(key);
});
addEventListener("keyup", (event) => keys.delete(event.key.toLowerCase()));
addEventListener("blur", () => keys.clear());
document.addEventListener("visibilitychange", () => {
  if (document.hidden && mode === "playing" && !demoMode) {
    mode = "paused";
    showOverlay("pause");
    setStatus("Paused — tab hidden.");
  }
});

// Touch joystick + dash button.
if (matchMedia("(pointer: coarse)").matches || "ontouchstart" in window) {
  document.body.classList.add("is-touch");
}
let joystickPointer = null;
function updateJoystick(event) {
  const rect = elements.joystick.getBoundingClientRect();
  const centerX = rect.left + rect.width / 2;
  const centerY = rect.top + rect.height / 2;
  let dx = (event.clientX - centerX) / (rect.width / 2);
  let dy = (event.clientY - centerY) / (rect.height / 2);
  const length = Math.hypot(dx, dy);
  if (length > 1) { dx /= length; dy /= length; }
  touchInput.moveX = dx;
  touchInput.moveY = dy;
  elements.knob.style.transform = `translate(calc(-50% + ${dx * 32}px), calc(-50% + ${dy * 32}px))`;
}
elements.joystick.addEventListener("pointerdown", (event) => {
  joystickPointer = event.pointerId;
  elements.joystick.setPointerCapture(event.pointerId);
  updateJoystick(event);
});
elements.joystick.addEventListener("pointermove", (event) => {
  if (event.pointerId === joystickPointer) updateJoystick(event);
});
for (const type of ["pointerup", "pointercancel"]) {
  elements.joystick.addEventListener(type, () => {
    joystickPointer = null;
    touchInput.moveX = 0;
    touchInput.moveY = 0;
    elements.knob.style.transform = "translate(-50%, -50%)";
  });
}
const dashButton = document.getElementById("dashButton");
dashButton.addEventListener("pointerdown", (event) => { event.preventDefault(); touchInput.dash = true; });
for (const type of ["pointerup", "pointercancel", "pointerleave"]) {
  dashButton.addEventListener(type, () => { touchInput.dash = false; });
}

setDifficulty(difficulty);
renderLeaderboard();
showOverlay("menu");
requestAnimationFrame(frame);

if (demoMode) {
  setTimeout(() => startRound(), 2800);
}

// Small public handle for booth operators and automated checks.
window.skyCircuit = {
  start: () => startRound(),
  setDifficulty,
  getState: () => ({ mode, score: Math.round(game.score), timeLeft: game.timeLeft, phase: game.phase }),
};

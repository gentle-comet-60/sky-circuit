// Measured balance check for Sky Circuit.
//
// Runs full 60 second rounds through the same simulation the game uses.
// The autopilot is the steering behind attract mode. The idle rows are a
// control: the ship gets no input at all, so any score there comes from
// rivals knocking it into pickups by chance.
//
// Usage: npm run bench
// Seeds are fixed (1 to 50 per row), so the output is reproducible.

import { autopilotInput, createGame, step, summarize } from "../src/game-core.js";

const SEEDS = Array.from({ length: 50 }, (_, index) => index + 1);
const FRAMES = 60 * 60;

function playRound(seed, difficulty, mode) {
  const game = createGame({ seed, difficulty, duration: 60 });
  for (let frame = 0; frame < FRAMES; frame += 1) {
    step(game, mode === "autopilot" ? autopilotInput(game) : {}, 1 / 60);
  }
  return { finished: game.phase === "finished", ...summarize(game) };
}

function mean(rows, key) {
  return rows.reduce((total, row) => total + row[key], 0) / rows.length;
}

function medianScore(rows) {
  const scores = rows.map((row) => row.score).sort((a, b) => a - b);
  const middle = scores.length / 2;
  return Math.round((scores[middle - 1] + scores[middle]) / 2);
}

function rankCounts(rows) {
  const counts = { S: 0, A: 0, B: 0, C: 0, D: 0 };
  for (const row of rows) counts[row.rank] += 1;
  return Object.entries(counts)
    .filter(([, count]) => count > 0)
    .map(([rank, count]) => `${rank} ${count}`)
    .join(", ");
}

const whole = (value) => Math.round(value).toLocaleString("en-US");
const oneDecimal = (value) => value.toFixed(1);

console.log("| Setup | Rounds finished | Mean score | Median score | Score range | Shards per round | Zone seconds | Best combo | Knockbacks | Ranks |");
console.log("| --- | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | --- |");

for (const difficulty of ["casual", "pro"]) {
  for (const mode of ["autopilot", "idle"]) {
    const rows = SEEDS.map((seed) => playRound(seed, difficulty, mode));
    const scores = rows.map((row) => row.score);
    const label = `${difficulty === "casual" ? "Casual" : "Pro"}, ${mode}`;
    console.log(
      `| ${label} | ${rows.filter((row) => row.finished).length}/${rows.length} ` +
        `| ${whole(mean(rows, "score"))} | ${whole(medianScore(rows))} ` +
        `| ${whole(Math.min(...scores))} to ${whole(Math.max(...scores))} ` +
        `| ${oneDecimal(mean(rows, "shardsCollected"))} ` +
        `| ${oneDecimal(mean(rows, "zoneSeconds"))} ` +
        `| ${oneDecimal(mean(rows, "bestCombo"))} ` +
        `| ${oneDecimal(mean(rows, "knockbacks"))} ` +
        `| ${rankCounts(rows)} |`,
    );
  }
}

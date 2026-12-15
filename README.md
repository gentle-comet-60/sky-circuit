# Sky Circuit

Sky Circuit is a 60-second arena mini-game for event booths. One player, one
minute, no sign-in: capture the rotating zone, chain shard pickups to raise
the combo multiplier, and dash through rival bots before they knock you out
of position.

Built for the Cloud9 x JetBrains "Sky's The Limit" hackathon, Category 3
(Event Mini Game), with JetBrains WebStorm. All artwork and sound are
original and generated in code. There are no image or audio assets to load.

## Measured results

The rules run without a browser, so balance claims can be checked instead
of guessed. `npm test` runs 100 tests and all 100 pass. They cover the
seeded RNG, movement and dash rules, shard and combo scoring, zone capture
at both rates, rival contact, the pulse ring, power-ups, ranks, the
leaderboard, autopilot steering, and a full round checked frame by frame
for a score that never falls, a shard count that never drifts and a player
who never leaves the arena. `npm run bench`
plays 200 full rounds through the same simulation the game uses. Each row
covers seeds 1 to 50 at 60 frames per second. The autopilot is the steering
behind attract mode. The idle rows are a control where the ship gets no
input at all, so any score there comes from rivals knocking it into
pickups by chance. Seeds are fixed, so anyone can rerun this and get the
same numbers.

| Setup | Rounds finished | Mean score | Median score | Score range | Shards per round | Zone seconds | Best combo | Knockbacks | Ranks |
| --- | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | --- |
| Casual, autopilot | 50/50 | 2,823 | 2,490 | 1,385 to 5,244 | 23.5 | 39.2 | 11.3 | 3.3 | S 18, A 13, B 17, C 2 |
| Casual, idle | 50/50 | 23 | 0 | 0 to 340 | 0.4 | 0.3 | 0.3 | 1.2 | D 50 |
| Pro, autopilot | 50/50 | 3,543 | 3,254 | 2,063 to 5,745 | 36.7 | 19.8 | 10.6 | 16.4 | S 15, A 26, B 9 |
| Pro, idle | 50/50 | 182 | 164 | 0 to 841 | 3.5 | 0.7 | 1.3 | 56.0 | D 50 |

What this shows:

- Every round finishes. All 200 simulated rounds reached the end of the
  minute, with no stalled or runaway state.
- Playing matters. Autopilot rounds average 2,823 on Casual against 23 for
  doing nothing. On Pro the gap is 3,543 against 182. Standing still earns
  a D rank every time.
- Top ranks are reachable but not automatic. On Casual the autopilot took
  S in 18 of 50 rounds and still landed at B or C in 19 of them. The wide
  score range comes from the zone rotation and rival pressure, which is
  what keeps a second run interesting.
- Pro changes how the round feels. Zone time drops from 39.2 seconds to
  19.8 and knockbacks rise from 3.3 to 16.4, so holding position is much
  harder. The 25 percent score bonus keeps the payout in line with that
  extra contact.

These are simulation numbers, not human scores. They prove the loop works
and the scoring rewards active play. A person at a booth will land
somewhere around them depending on how boldly they chase shards.

![Sky Circuit menu](docs/screenshot-menu.png)

![Sky Circuit gameplay](docs/screenshot-gameplay.png)

## Play

Open `index.html` in a browser, or serve the folder:

```sh
npm start          # http://localhost:4173
```

No build step and no dependencies. The game runs from a static host, a booth
laptop, or a tablet.

### Controls

| Input | Action |
| --- | --- |
| `WASD` / arrow keys | Move |
| `Space` / `Shift` | Dash |
| `P` / `Esc` | Pause |
| Touch joystick + DASH button | Move and dash on mobile |

### Scoring

- Hold the capture zone: **55 points/sec**, or **22/sec** while a rival is
  contesting it. The zone relocates every 12 seconds.
- Collect a shard: **+25**, and each pickup extends the combo chain. Every
  4 chained pickups raises the multiplier, up to x5.
- Dash through a rival: **+60** and the rival is staggered. Getting knocked
  back resets the combo unless a shield absorbs the hit.
- Dash through the pulse ring that sweeps the arena every 15 seconds: **+80**.
- Power-ups (shield, magnet, overclock) spawn through the round.
- **Pro** difficulty fields faster, more aggressive rivals and pays +25%
  score. Rounds end with an S/A/B/C/D rank and a booth leaderboard saved on
  the device (`localStorage`, no account and no network calls).

### Booth features

- Attract mode: after 18 seconds idle the game plays itself behind a
  "press any key to play" banner; any key starts a real round.
- Rounds are exactly one minute with a 3-2-1 countdown, so a queue keeps
  moving and every player gets the same test.
- Sound and reduced-motion ("Calm FX") toggles; `prefers-reduced-motion`
  is respected by default.
- Large type, high-contrast palette, and a layout that fits a 16:9 booth
  screen or a phone.

## How it works

The simulation is split from the presentation so the rules can be tested
without a browser:

- `src/game-core.js` — deterministic game logic: seeded RNG, player and bot
  movement, zone capture, combo and scoring, power-ups, pulse ring, ranks,
  leaderboard, and the autopilot used by attract mode. No DOM access.
- `src/app.js` — canvas rendering, particles and screen shake, synthesized
  WebAudio cues, keyboard/touch input, HUD, overlays, and leaderboard UI.
- `index.html` / `styles.css` — page structure and styling.
- `test/game-core.test.js` and `test/game-core-expanded.test.js` — 100
  unit tests for the full rule set, including seeded replay (same seed and
  inputs produce the same score) and a full round autopilot simulation.
- `scripts/benchmark.mjs` — the balance check behind the table at the top
  of this file. It plays 200 seeded rounds and prints the results as a
  table.

## Tests

```sh
npm test           # node --test, 100 tests
npm run bench      # 200 seeded rounds, prints the measured table above
npm run check      # syntax check + tests
```

Requires Node 18 or newer for the tests only; playing needs just a browser.

## Development with JetBrains WebStorm

The project is set up as a WebStorm project (`.idea/` is committed, including
run configurations for the test suite and the local server). WebStorm was
used to inspect and verify the codebase during development; see
`docs/JETBRAINS.md` for the exact setup, version, and checks run.

## License

MIT — see [LICENSE](LICENSE).

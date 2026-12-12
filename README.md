# Sky Circuit

Sky Circuit is a 60-second arena mini-game for event booths. One player, one
minute, no sign-in: capture the rotating zone, chain shard pickups to raise
the combo multiplier, and dash through rival bots before they knock you out
of position.

Built for the Cloud9 x JetBrains "Sky's The Limit" hackathon, Category 3
(Event Mini Game), with JetBrains WebStorm. All artwork and sound are
original and generated in code — there are no image or audio assets to load.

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
- `test/game-core.test.js` — unit tests for the full rule set, including
  seeded replay (same seed and inputs produce the same score) and a
  full-round autopilot simulation.

## Tests

```sh
npm test           # node --test, 22 tests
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

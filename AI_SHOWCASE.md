# Building Sky Circuit with JetBrains WebStorm

Sky Circuit was developed and verified with **JetBrains WebStorm 2026.3.1**
(build WS-263.8311.213), the JetBrains IDE for JavaScript and TypeScript.
This note records exactly how the tool was used, so the workflow can be
reproduced from a fresh clone.

## Project setup

The repository is a WebStorm project. The committed `.idea/` directory
contains:

- `sky-circuit.iml` / `modules.xml` — web module definition.
- `misc.xml` — JavaScript language level set to ES2022, matching the
  ES modules used in `src/`.
- `codeStyles/` — per-project code style (2-space indent, 110-column guide)
  shared by everyone who opens the project.
- `inspectionProfiles/Project_Default.xml` — the inspection profile used
  for verification (unused symbols, unresolved references/variables, HTML
  and CSS checks).
- `runConfigurations/` — one-click configurations for the test suite
  (`node --test`) and for serving the game locally on port 4173.

## Formatting

All JavaScript, HTML, and CSS was formatted with WebStorm's own formatter
using the committed project code style:

```sh
webstorm/bin/format.sh -r -m "*.js,*.html,*.css" src test index.html styles.css
```

The full test suite (22 tests, `node --test`) was re-run after formatting
and passed unchanged, which confirmed the format pass touched layout only.

## Inspections

WebStorm's headless inspection runner was run against the whole project
with the committed profile:

```sh
webstorm/bin/inspect.sh "$PWD" \
  "$PWD/.idea/inspectionProfiles/Project_Default.xml" \
  "$PWD/docs/inspection-results" -v2
```

Findings were reviewed one by one; the summary and the disposition of
each finding are recorded in `docs/JETBRAINS.md`.

## Why this split of the codebase

WebStorm's navigation and inspections work best when the logic under test
has no DOM dependencies, so the game is split in two:

- `src/game-core.js` — deterministic simulation (seeded RNG, scoring,
  combo, zone capture, bot behavior, ranks, leaderboard). Pure functions
  and state, unit-tested in Node.
- `src/app.js` — canvas rendering, input, synthesized sound, and UI.

That split is what makes the 22-test suite possible, including seeded
replay tests (same seed and inputs produce the same final score) and a
full-round autopilot simulation — the same autopilot that drives the
booth attract mode.

## Reproduce it

1. Open the repository folder in WebStorm; the `.idea/` settings load
   automatically.
2. Run the **Tests** run configuration, or `npm test` in the terminal.
3. Run the **Play locally** configuration and open
   `http://localhost:4173`.
4. Re-run the formatter and inspection commands above to verify the tree
   is clean.

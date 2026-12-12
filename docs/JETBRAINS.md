# JetBrains tool usage

Sky Circuit was built and verified with **JetBrains WebStorm 2026.3.1**
(build WS-263.8311.213), downloaded from JetBrains and used on Linux.

## What was used, concretely

1. **Project model** — the repository is a WebStorm project. `.idea/` is
   committed with the web module (`sky-circuit.iml`), ES2022 JavaScript
   language level, per-project code style, inspection profile, and run
   configurations for the test suite and the local server. Opening the
   folder in WebStorm loads all of it with no setup.
2. **Formatter** — every JavaScript, HTML, and CSS file was formatted with
   WebStorm's formatter using the committed project code style:

   ```sh
   webstorm/bin/format.sh -r -m "*.js,*.html,*.css" src test index.html styles.css
   ```

   The 22-test suite was re-run afterwards and passed unchanged.
3. **Inspections** — WebStorm's headless inspection runner was run over the
   whole project with the committed profile
   (`.idea/inspectionProfiles/Project_Default.xml`):

   ```sh
   webstorm/bin/inspect.sh "$PWD" \
     "$PWD/.idea/inspectionProfiles/Project_Default.xml" \
     "$PWD/docs/inspection-results" -v2
   ```

   The run completed successfully. Fourteen findings were reported and
   reviewed individually:

   - 4x CSS "selector never used" (`board-name`, `board-meta`,
     `board-score`, `leaderboard-empty`) — false positives; these classes
     are assigned from JavaScript when the leaderboard renders.
   - 4x function-signature type notes in the test helper — addressed by
     documenting the helper with JSDoc parameter types.
   - 2x "unused property" on `window.skyCircuit` — intentional public
     handle for booth operators and automated checks.
   - 1x unresolved `webkitAudioContext` — the Safari-prefixed constructor;
     now accessed through a typed bracket lookup with a fallback.
   - 1x "value assigned to primitive will be lost" on a power-up timer —
     false positive; the object is mutated inside a filter callback and
     kept in state.
   - 2x prose style suggestions in comments — fixed.

   No errors, no unresolved references in game code, and no unused-symbol
   warnings in `src/` remained after review.

## Getting WebStorm for this hackathon

Per the official rules, each registrant receives **1 All Products Pack
code and 1 AI Ultimate code** (while supplies last) after registering for
the hackathon on Devpost and joining it. To claim them:

1. Create or sign in to a free Devpost account.
2. Open the hackathon page and click **Join Hackathon** to register.
3. Follow the registration confirmation / participant resources for the
   All Products Pack and AI Ultimate codes.
4. Redeem the All Products Pack code on a JetBrains account, then sign in
   to WebStorm with that account to activate it. (AI Ultimate needs an
   active JetBrains IDE license, an All Products Pack license, a trial, or
   Early Access Program access; student licenses do not qualify.)

Registration on Devpost is therefore required to claim the free codes —
they are not available to unregistered visitors. WebStorm is also free
for non-commercial use without the hackathon code, which is how the copy
used here was run.

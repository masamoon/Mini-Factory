# Mini Factory

A deterministic, portrait-first factory puzzle prototype built from the supplied design specification.

## Run it

```sh
npm install
npm run dev
```

`npm run check` runs strict TypeScript checks plus the headless simulation/level/backend tests. `npm run test:e2e` runs the mobile-viewport browser smoke test.

## Architecture

- `sim/` is dependency-free TypeScript. `step(state)` advances exactly one tick without mutating its input.
- `levels/` contains the twelve chapter 1–3 boards and committed descriptors.
- `render/` reads simulation snapshots and renders the clockwork board with PixiJS; it never writes simulation state.
- `ui/`, `audio/`, and `meta/` contain DOM HUD/scoring, event-driven sound, autosave/offline production, and local analytics.
- `backend/` contains the Supabase schema and replay-based score validator.

The web build is the development and playtest target. Capacitor configuration, haptics, and platform-safe-area handling are included; native projects can be generated with `npx cap add ios` and `npx cap add android`.

## Scope note

The complete playable slice covers milestones M0–M3 plus the local portions of M4/M5: simulation, chapters 1–3, gestures, persistence, offline output, histograms, and server-validation code. The specification intentionally requires design review before chapter 4+ production content, carrier mechanics, and player-placeable tempo zones; those are not silently invented here. Showcase mode uses the specified unsupported-device screen-record fallback rather than bundling an ffmpeg payload into the initial web build.

## Specification reconciliations

- Crosswinds asks for 16 circuits/min from a singular smelter, but the normative 30 plates/min smelter and two-plate circuit recipe cap that chain at 15 circuits/min. The board therefore has a second fixed smelter fed only by a phase-offset overflow arm; global timings, recipes, the goal, and the no-splitter rule remain unchanged.
- The item-location list omits a ground state while launcher and arm rules explicitly require landing on and picking from bare floor. `onGround` is included as the minimal state needed to implement those two required behaviors.
# Mini-Factory

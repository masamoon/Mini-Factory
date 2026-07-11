# Mini Factory

A deterministic, portrait-first industrial machine-construction puzzle. Build plausible cutaway engines, gearboxes, pumps, camshafts, hoists, and power presses from mounted gears, drive shafts, cranks, connecting rods, guided pistons, cams, rocker arms, return springs, combustion drives, and auxiliary feed conveyors.

## Run it

```sh
npm install
npm run dev
```

`npm run check` runs strict TypeScript checks plus deterministic simulation, campaign, and backend replay tests. `npm run test:e2e` exercises touch-sized construction flows in a browser.

## V2 game loop

- Sixteen functional contracts replace the original routing campaign. Chapters 1–2 teach the mechanical vocabulary; Chapters 3–4 shift to open systems briefs with branching power, parallel duties, balanced loads, production quotas, and integrated masterworks.
- Solutions are open constructions rather than prescribed blueprints. Passing the contract is primary; part count, footprint, completion time, fuel, and jam time are secondary scores.
- Small and large gears use a deterministic 2:1 ratio. Visible drive shafts share rotation, connecting rods convert crank motion, seated springs return guided parts, and load propagates back to the drive. Cams and cranks may only mount on a rotary part at the same physical anchor.
- Conveyors are passive until connected to a rotary drive. Workpiece mass adds load; burners only produce torque while consuming delivered fuel.
- The Workshop unlocks after contract 2.4 and provides every part plus placeable resources, loads, and sensors.

## Architecture

- `sim/` is a dependency-free fixed-step kinematic simulation. `step(state)` advances one immutable 100 ms tick using fixed-point phase units.
- `levels/` contains the sixteen active v2 contracts, reference machines, replay hashes, and a non-exported `legacy/` archive of the v1 campaign.
- `render/` interpolates simulation snapshots into the PixiJS clockwork board without mutating state.
- `ui/` and `meta/` provide the mechanical HUD, map, scoring, v2 saves, and workshop persistence.
- `backend/` replays v2 descriptors before accepting mechanism scores; legacy throughput rows remain isolated in their original table.

## Descriptor format

V2 solutions contain stable part IDs, explicit pin-to-pin connections, and optional workshop fixtures. Campaign fixtures remain level-owned. Old v1 local-storage keys and database rows are left intact but are not loaded into the new progression.

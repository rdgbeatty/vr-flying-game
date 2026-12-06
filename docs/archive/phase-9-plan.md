# Phase 9 plan — The theater

> Archived Phase 9 delivery plan and owner decisions. Use the [roadmap](../ROADMAP.md) for the current playtest gate and remaining tasks. The original task briefs for 9.8–9.10 remain linked from the roadmap.

**Phase 9 design.** The game grows from short island exercises into missions on one large map. The terrain shapes the fighting. Valleys, ridges, buildings and rock pillars block shots, so the pilot's flying decides how good the gunner's firing chances are. Missions run 10 to 20 minutes and have dozens of targets. Crews land to rearm and repair, AA guns can shoot them down, and a map on a cockpit screen shows where to fly. The existing missions become the training branch. This plan records the owner decisions from the 29 November 2026 planning session and splits the work into tasks that one agent can each finish and verify. [Phase 9 brief](PLAN.md#phase-9--the-theater)

## Status

Current progress and the decisions waiting on the owner: [Phase 9 status](phase-9-status-2026-11-30.md).

| Task | Agent | Depends on | ADR | Status |
| --- | --- | --- | --- | --- |
| [9.1 Solid terrain and obstacles](#91-solid-terrain-and-obstacles) | Codex | — | 32 | Done |
| [9.2 Mission runtime](#92-mission-runtime) | Codex | — | 33 | Done |
| [9.3 Theater layout](#93-theater-layout) | Claude | — | 34 | Approved |
| [9.4 Damage, AA guns and respawn](#94-damage-aa-guns-and-respawn) | Codex | 9.1, 9.2 | 35 | Done |
| [9.5 Land to rearm and repair](#95-land-to-rearm-and-repair) | Codex | 9.1 | 36 | Done |
| [9.6 Build the theater](#96-build-the-theater) | Claude | 9.1, approved 9.3 | 37 | Done |
| [9.7 Cockpit map and waypoints](#97-cockpit-map-and-waypoints) | Claude | 9.2, 9.6 | 38 | Done |
| [9.8 Theater missions: strike, valley run, close support, search](#98-theater-missions-strike-valley-run-close-support-search) | Claude | 9.4–9.7 | 39 | Open |
| [9.9 Theater missions: convoys, intercept, supply run](#99-theater-missions-convoys-intercept-supply-run) | Codex | 9.4–9.7 | 40 | Open |
| [9.10 Progression rework interview](#910-progression-rework-interview) | Claude, with the owner | 9.8, 9.9 | 41 | Done: [ADR 41](../adr/41-progression-interview.md), [Phase 10 plan](../phase-10-plan.md) |

**Agents.** Owner decision 15 assigns deep technical work to Codex and visual, layout and creative work to Claude. The work runs in two lanes:
- **Codex:** 9.1 and 9.2 in parallel, then 9.4 and 9.5 in parallel, then 9.9.
- **Claude:** 9.3, then 9.6, 9.7 and 9.8 in order, then 9.10.

Codex also merges the branches. Claude does the final review and the handoff, as in [Phase 8](phase-8-plan.md#integration-and-handoff).

**Waves.**
- **Wave 1:** 9.1, 9.2 and 9.3.
- **Wave 2:** 9.4, 9.5 and 9.6. Task 9.7 can start once 9.6 is merged.
- **Wave 3:** 9.8 and 9.9.
- **Then:** 9.10.

The ADR numbers are reserved so that parallel branches do not collide.

## Owner decisions

1. **Go much bigger.** Use bigger maps with dozens of targets each. The existing missions become training exercises and examples.
2. **Start with one large map.** More maps may come later.
3. **Terrain is cover.** Mountains, valleys, buildings and large vertical pillars make targets hard to hit, and give the pilot a way to set the gunner up for success. To fire into a deep valley, the aircraft must be above it or flying along it. Crossing it at a right angle leaves very little firing time. Targets that move around an obstruction work the same way.
4. **No general penalty for flying high.** No radar mechanics. The one exception is a single valley-run mission built as a navigation challenge.
5. **Enemy fire can shoot down player aircraft.** Add AA guns. Respawning needs consideration, so 9.4 proposes a rule for the owner to approve.
6. **Land to rearm and repair.**
7. **Fix convoy escort.** The attackers start far away and move into range, so the crew can destroy them before they can attack.
8. **Mountain and valley navigation** is a challenge for the pilot.
9. **A reference map on a cockpit screen** shows the pilot where to fly.
10. **Theater missions last 10 to 20 minutes.**
11. **Mission set.** The theater strike, the convoy escort rework, convoy interdiction, the valley run (as one mission), close air support, intercept, search, and the helicopter landing-zone mission are approved.
12. **Out of scope for Phase 9:**
   - free roam
   - the gunner as navigator (liked, but it needs more detail before approval)
   - radar mechanics
   - dogfighting enemy fighters
   - weather, night and carrier landings
13. **Rework progression in Phase 9, after the map.** Task 9.10 asks the owner how. Until then, Claude makes reasonable interim decisions.
14. **Revise `PLAN.md`,** and use a scripting engine if it fits better. Revised alongside this plan; the scripting choice is in 9.2.
15. **Agent assignment:** Codex for deep technical tasks such as 9.1, Claude for visuals and creative exploration.
16. **The islands may change.** Making the island hills solid is fine; there is no reason to leave the islands untouched (owner, 29 November 2026).
17. **Respawn rule (9.4).** Approved as proposed, except that Standard allows three lives: it fails at the third loss (owner, 29 November 2026).
18. **Hollow Coast layout and name approved (9.3), without fog.** Distant terrain is drawn as lower-detail chunks instead (owner, 29 November 2026).
19. **Helicopter speed.** About 35 m/s on every map. A full helicopter flight-mechanics pass comes later (owner, 29 November 2026).

## Facts this plan builds on

These were true on `main` at `c7c48e7`:
- **The ground is flat.** The server resets an aircraft only below a fixed floor height (`config.floor` in `src/server/room.ts`). Hills are drawn by the client (`src/scene-assets/*-ground.ts`), and you can fly through them.
- **Nothing damages player aircraft** except the bomber hull in the defense objective. No enemy shoots at anything else.
- **Helicopters cannot land.** The rotary model has a floor and no ground contact. Fixed-wing aircraft can land on the one runway each map defines.
- **Scale.** Maps have a radius of 2.4 km (Starter Island) and 3.5 km (Outer Island). Cruise speeds are about 44 m/s (trainer) to 67 m/s (Swift). Missions have 2 to 4 targets, and every snapshot lists every target.
- **Missions** are catalog entries driving one of five hard-coded objective classes in `src/server/objectives/`.

## Rules for every task

- Read `AGENTS.md`, `docs/ARCHITECTURE.md` and the task brief below. Read other docs only as the brief needs them.
- Work on the task's own branch, `p9/<task>`, in its own worktree. Commit there. **Do not push, merge to `main` or deploy.** The integrator does that during the handoff.
- Write the task's ADR in `docs/adr/` using its reserved number. Label decisions as **Owner decision** (quoting this plan) or **AI decision**. Record verification results in the ADR or commit message.
- Run `npm run typecheck` and `npm test` before committing. Run the browser regression and IWER screenshots on the task's own ports, listed below. Stop every server you start before finishing.
- Add each check that needs a physical headset to `IMPLEMENTATION_STATUS.md` under *Open physical-headset checks*.
- When a task changes how the server reads a message or what a snapshot contains, increase `PROTOCOL_VERSION` in `src/shared/protocol.ts` and say so in the commit message.
- Keep per-frame code allocation-free. Share geometries and materials, and instance repeated models. Report draw calls (`renderer.info.render.calls` from the seat) before and after any task that adds models.
- **Hosting stays at $0.** Any task that adds server work per tick reports the server step time from a Node benchmark, and the snapshot size in bytes, for its worst case. The baseline is two aircraft, two crews and 80 mission units.
- Keep the training missions working. The existing tests and the browser regression are the guard.

## 9.1 Solid terrain and obstacles

**Agent.** Codex.

**Owner decisions.** 3 and 8.

**Proposed AI decisions.**
- **One height function for every map,** in `src/shared/terrain/`. A map's `terrain` is data:
  - a base of landmasses and noise, plus stamps: ridges, valleys carved along a spline, plateaus, flattened pads for runways, helipads and roads, and coastline
  - deterministic, with no randomness at runtime
  - evaluated into a height grid with bilinear `heightAt(x, z)` and `normalAt(x, z)`

  Codex picks the grid spacing (about 8 to 16 m) and when the grid is built (at load, lazily per tile, or at build time as a binary asset). The choice is measured against the Durable Object's CPU and memory on Workers Free. Record the numbers in the ADR.
- **Obstacles.** A map's `obstacles` are static solid volumes in shared data, kept in a spatial hash: boxes (buildings, hangars, walls, bridge decks) and vertical cylinders (rock pillars, towers). Valleys and pillars come from terrain and obstacles. Overhangs and tunnels are built from obstacles over a carved cut, because the heightfield cannot overhang.
- **Collision.** An aircraft that touches terrain or an obstacle crashes, through the existing reset path. Runway landing checks are unchanged, and runways sit on flattened terrain. A helicopter's floor becomes the terrain height. Landing a helicopter comes in 9.5.
- **Line of sight.** Add `segmentBlocked(a, b)`, which marches along the heightfield and tests obstacles. Gun rounds, Arc and Burst rounds, bombs and the flown glide bomb stop at terrain and obstacles, and the impact is an event. Auto-lock acquires and holds a target only while its line of sight is clear. This is the cover rule from owner decision 3.
- **Ground units** sit on `heightAt`. Static targets keep their `x` and `z`, and their `y` comes from the terrain.
- **Port both islands** (owner decision 16). Move the Starter Island and Outer Island ground shapes from `src/scene-assets/*-ground.ts` into shared terrain data, so their hills become solid. The client meshes then sample the shared function. The detail texture stays client-only. Training missions keep their targets and routes. A test proves no target is buried and no Route Assist or convoy leg passes through terrain.
- A small terrain fixture for tests has a valley, a pillar and a building.
- The large-map renderer is not part of this task; it belongs to 9.6. The client only needs to keep drawing the islands from the shared function.

**Files.** `src/shared/terrain/` (new), `src/shared/maps.ts`, `src/server/room.ts`, `src/server/strike.ts`, `src/shared/rotary-wing.ts`, `src/scene-assets/island-ground.ts`, `outer-island-ground.ts` and the island scene assets. Tests are in `tests/` (a new `terrain.test.ts`), and a benchmark in `tests/`.

**Done when.**
- Tests show:
  - an aircraft flying into a ridge or pillar resets
  - a round fired into a valley wall stops there, and one fired along the valley hits the target
  - a lock drops when a ridge comes between the aim and the target
  - the training missions' targets and routes are clear of terrain
- The benchmark reports the cost of `heightAt` and `segmentBlocked`, the grid build time and memory for a 16 km map, and server step time with 200 rounds in flight.
- IWER screenshots of both islands look unchanged.
- The browser regression passes.

**Deploy.** Shots now stop at terrain. Increase `PROTOCOL_VERSION` if impact events change, and deploy the Worker.

## 9.2 Mission runtime

**Agent.** Codex.

**Owner decisions.** 1, 10, 11 and 14.

**Proposed AI decision: TypeScript mission scripts, not an embedded interpreter.**
- A theater mission is a TypeScript module with two parts:
  - **Data,** used by the client map: units, sites, routes, zones, airfields and stage text.
  - **A script,** run only by the server. It is a generator function written against a small, deterministic `MissionApi`.
- The script reads top to bottom, like a mission timeline. For example:
  - `yield* until(convoy.progress > 0.3)`
  - `spawn('ambush-east')`
  - `stage('Stop the ambush', ['ambush-east'])`
- It is typechecked, has no `Math.random` and no clock (only ticks), and runs unchanged under Node and in the Worker.
- An interpreter such as Lua or QuickJS compiled to WebAssembly would add bundle size, Worker CPU and a second language that is not typechecked. It would buy nothing, because every mission is written in this repository.
- Pure declarative triggers make branching and staged missions awkward.

Record this in ADR 33. The section on missions in `PLAN.md` points to it.

**Runtime scope.**
- A new objective kind, `scripted`, in `src/server/objectives/`. The existing objective classes stay for the training missions.
- **Units** are grouped into named sites and groups. Unit kinds:
  - the existing static target kinds: unarmored, `armored` and `bunker`
  - ground vehicles that follow a road route on the terrain, at a speed, with spacing in a column
  - air units that follow a 3D route

  Each unit has a behavior, such as hold, follow route, orbit or attack position. Behaviors are a registry, so 9.4 can add `aa` and 9.9 can add more without touching the core.
- **The API:**
  - spawn and despawn groups
  - wait for a zone entry, a group destroyed, progress along a route, or a tick count
  - stages, each with objective text and waypoints
  - primary and secondary objectives
  - complete and fail
  - score
- **Completion** comes when every primary objective is done. Secondary objectives pay rewards only.
- **Scale.**
  - Snapshots send a static unit's health only when it changes. Moving units send their positions. The client already has the mission's data from the shared catalog.
  - The client draws targets instanced by kind, so 80 targets fit the draw budget.
- **Rewards.** Add an `objective` bucket to `src/shared/rewards.ts`. Each primary and secondary objective pays once per profile, with award id `<profile>/<mission>/objective/<id>`. The kill bucket accepts a per-target amount suited to dozens of targets. These are interim choices until 9.10.
- **Restart** resets the script and every group. Snapshots carry the current stage and its waypoints for 9.7.
- **A test mission** on the 9.1 fixture covers each API call, run only in practice rooms.

**Files.**
- New: `src/server/objectives/scripted.ts`, `src/server/mission-runtime/` and `src/shared/missions/theater/` (types and the test mission).
- Existing: `src/shared/missions/catalog.ts`, `src/shared/strike.ts`, `src/shared/protocol.ts`, `src/shared/rewards.ts` and `src/server/strike.ts`, plus `src/client/strike-view.ts` and `objective-views.ts` for instanced units and moving groups.

Tests are in a new `tests/mission-runtime.test.ts`, with a benchmark.

**Done when.**
- Tests show:
  - a script advancing through stages on a zone entry, a destroyed group and route progress
  - a restart that reproduces the same run tick for tick
  - objective rewards paid once
  - a snapshot that leaves unchanged static units out
- The benchmark reports server step time and snapshot bytes for 80 units, 30 of them moving.
- The browser regression passes, and an IWER screenshot shows the test mission's units.

**Deploy.** Protocol change: increase `PROTOCOL_VERSION` and deploy the Worker.

## 9.3 Theater layout

**Agent.** Claude.

**Owner decisions.** 1, 2, 3, 6, 8 and 11.

**What it produces.** A layout document, `docs/phase-9-theater.md`, with a top-down map drawn as SVG or as a rendered image. The owner approves it before 9.6 starts.
- **Name and size.** The proposal is about 14 × 10 km. The Swift crosses it in about 3.5 minutes and the trainer in about 5. That leaves transits of 1 to 3 minutes inside a 10 to 20 minute mission. (Owner change: no fog; distant terrain uses lower-detail tiles.)
- **Regions:**
  - the home airfield on a coastal plain
  - a forward airstrip and a forward helipad, the resupply points
  - a mountain range with a pass
  - a deep river valley wide enough to fly along
  - a narrow canyon for the valley run
  - a plateau
  - a town of blocky buildings
  - a field of rock pillars or sea stacks
  - roads joining them, for the convoys
- **Target sites.** Each site has a sketch of how it uses cover (owner decision 3), and of the approach that sets the gunner up and the one that wastes the pass. For example:
  - a depot at the bottom of the valley, reached by flying along it
  - vehicles that circle a pillar
  - guns on a ridge behind the town
- **Mission placement** for each mission in 9.8 and 9.9: start, routes and sites.
- **Scale checks:** how long each transit takes at each aircraft's cruise speed, and the landing distance to the nearest resupply point.

**Done when.** The owner approves the layout. Approval is recorded in ADR 34 as an owner decision.

## 9.4 Damage, AA guns and respawn

**Agent.** Codex.

**Owner decisions.** 5 and 17.

**Proposed AI decisions.**
- **Aircraft health.**
  - Every aircraft gets a health value in `src/shared/aircraft.ts`. A large aircraft has more.
  - Enemy fire damages the aircraft the crew shares.
  - The defense mission's bomber hull folds into this health if that stays simple. If not, it stays as it is and the ADR says why.
  - Training missions on the islands deal no damage, unless their objective already does.
- **AA guns** are an `aa` unit behavior for the 9.2 runtime:
  - range about 700 m, so crews can answer it (the player's guns reach 360 to 480 m; [ADR 34](../adr/34-theater-layout.md))
  - fires only with a clear line of sight from 9.1, so terrain is cover for the crew too
  - visible tracer or flak projectiles slow enough to fly out of
  - aims with a small lead
  - a muzzle flash and sound that give the gun away

  Relaxed, Standard and Hard scale AA damage and rate of fire. A mission sets this as `intensity: 'aa'`.
- **Feedback when hit:**
  - a direction cue for incoming fire
  - a health readout for the pilot and the gunner
  - a warning tone below 30 %
  - smoke from the aircraft below 30 %, visible to the other crew
- **Respawn. Owner decision 17.**
  - When a theater aircraft is destroyed, its crew fades out. About 5 seconds later the aircraft respawns at the friendly airfield nearest the wreck, already flying on the approach. A helicopter respawns hovering over the nearest helipad.
  - It comes back with full health and the mission's starting loadout.
  - The mission carries on.
  - The debrief counts losses. Hard fails the mission at the second loss, Standard at the third (three lives), and Relaxed never.
  - Flying off the map warns the crew first, then turns them back with Assisted Crew. It does not count as a loss.
  - The training missions keep today's instant reset.

**Files.** `src/shared/aircraft.ts`, `src/shared/strike.ts`, `src/shared/protocol.ts`, `src/server/room.ts`, `src/server/strike.ts`, the runtime behaviors from 9.2, and `src/client/strike-view.ts`, `flight-text.ts`, `instruments.ts` and `strike-panel.ts`. Tests are in a new `tests/damage.test.ts`.

**Done when.**
- Tests show:
  - an AA gun damages an aircraft in the open and not one behind a ridge
  - a destroyed aircraft respawns at the nearest airfield with the mission still running
  - the loss limit for each intensity
  - training missions dealing no damage
- IWER screenshots show incoming fire, the health readout and smoke.
- The browser regression passes.

**Deploy.** Protocol change: increase `PROTOCOL_VERSION` and deploy the Worker.

## 9.5 Land to rearm and repair

**Agent.** Codex.

**Owner decisions.** 6 and 19.

**Proposed AI decisions.**
- A map lists its **service points**: runways and helipads, each friendly or not. A theater map has the home airfield, the forward airstrip and the forward helipad from 9.3.
- **Helicopters can land.**
  - Skids touch down on terrain whose slope is under about 10°, at a gentle sink rate and bank. Anything harder or steeper is a crash.
  - Raising the collective lifts off.
  - Landing works anywhere suitable, not only at service points, for the supply run in 9.9.
- **Fixed-wing aircraft** land and roll to a stop on a runway with the existing contact check. Then they take off again under throttle. Check that a stopped aircraft can take off on every fixed-wing airframe.
- **Servicing.** A friendly service point starts when the aircraft is on the ground and nearly stopped, below about 3 m/s.
  - Over about 10 seconds it refills pilot and crew ammunition, bombs, glide bombs and Pulse rounds to the mission loadout. It also repairs health from 9.4.
  - Progress shows on the HUD and the crew screen.
  - Taking off early keeps what has been loaded so far.
  - There is no fuel.
- **Helicopter speed (owner decision 19).** Raise the helicopter's cruise speed from 24 to about 35 m/s on every map. Keep the rest of its handling; a full flight-model pass comes later.

**Files.** `src/shared/maps.ts`, `src/shared/rotary-wing.ts`, `src/shared/runway.ts`, `src/server/room.ts`, `src/server/strike.ts`, `src/shared/protocol.ts`, and `src/client/flight-text.ts` and `instruments.ts`. Tests are in `tests/rotary.test.ts`, `tests/flight.test.ts` and a new `tests/service.test.ts`.

**Done when.**
- Tests show:
  - a helicopter landing gently, crashing on a steep slope or at a high sink rate, and lifting off
  - a fixed-wing aircraft landing, stopping, servicing and taking off
  - a partial service
  - no service at an enemy point
- IWER screenshots show a helicopter on a pad and the service progress.
- The browser regression passes.

**Deploy.** Protocol change: increase `PROTOCOL_VERSION` and deploy the Worker.

## 9.6 Build the theater

**Agent.** Claude.

**Depends on** 9.1 and the approved 9.3 layout.

**Owner decisions.** 2, 3, 8 and 18.

**Proposed AI decisions.**
- Write the theater's terrain and obstacle data in the 9.1 format, following the approved layout. Add it to `src/shared/maps.ts`.
- **A renderer for large terrain:**
  - a grid of tiles with a level of detail that drops with distance, built once at load from the shared height function
  - one shared material that blends grass, rock, sand and road from height and slope, as Outer Island does ([ADR 26](../adr/26-outer-island-scenery.md))
  - no fog (owner decision 18): the terrain draws to the map edge, and the far plane covers the whole map
  - no allocation per frame
- **Scenery.** Buildings, pillars, hangars, the runways, helipads, roads and bridges are procedural models instanced from parentless prototypes in `src/scene-assets/`. A drawn obstacle matches its 9.1 volume exactly, because a test compares them.
- **Landmarks** that help navigation: a radio mast on each pass, a lighthouse on the coast, and the town's water tower.
- **Budget.** The theater stays within the frame time of Outer Island in IWER, from the cockpit, low in the valley and high over the range. Report draw calls and triangles. Tune the tile size, level of detail and scenery draw distance until it fits.

**Files.** `src/shared/maps.ts`, the theater data in `src/shared/terrain/`, new scene assets, `src/assets.ts`, and `src/client/visuals.ts` or a new terrain view module. Tests are in `tests/scenery.test.ts`.

**Done when.**
- IWER runtime screenshots show the theater from the cockpit: in the canyon, along the valley, over the town, among the pillars, and at each airfield.
- The test that drawn and simulated obstacles match passes.
- Frame time and draw calls are reported against Outer Island.
- A physical-headset frame-time check is added to `IMPLEMENTATION_STATUS.md`.
- The browser regression passes.

**Deploy.** Client and map data. Deploy the Worker, because the server reads the terrain.

## 9.7 Cockpit map and waypoints

**Agent.** Claude.

**Depends on** 9.2 (stages and waypoints) and 9.6 (the theater).

**Owner decision.** 9. The gunner-as-navigator role is deferred.

**Proposed AI decisions.**
- **A moving map on its own cockpit screen.** It is a dedicated display on the pilot's console, not a page on the crew screen, so it stays visible in flight. Gunner seats with console room get one too. It sits outside the clear forward view from [ADR 25](../adr/25-airframes-from-the-seat.md).
- **What the map shows:**
  - the terrain, shaded once at load from the height function
  - roads, the town and water
  - service points
  - the current stage's objectives and waypoints
  - sites, known and destroyed
  - range rings for known AA guns
  - the player's own aircraft, the crew's other aircraft, and convoys
- Track-up and north-up modes and three zoom levels, chosen with flush switches on the console.
- **Drawing cost.** It is drawn on a canvas texture a few times a second, not every frame, with no per-frame allocation.
- **Waypoints.** The HUD shows a heading caret and the distance to the active waypoint. A world marker sits at the waypoint. The waypoint advances with the mission stage.
- **Desktop.** The same map is an overlay toggled with M, and in the flight panel.
- Training missions get the map too. It shows the island and its targets.

**Files.** New: `src/client/map-display.ts`. Existing: `src/client/cockpit.ts`, `cockpit-layout.ts`, `cockpit-actions.ts`, `flight-text.ts`, `strike-view.ts`, `flight-panel.ts`, `input.ts` and `src/scene-assets/control-panel.scene-asset.ts`. Tests are in `tests/client.test.ts`.

**Done when.**
- Tests cover the map model: what is listed for each stage, and the waypoint advancing.
- IWER screenshots show the map from each pilot seat and in the desktop overlay.
- The frame cost of the map is reported.
- The browser regression passes.

**Deploy.** Client only, unless the snapshot changes.

## 9.8 Theater missions: strike, valley run, close support, search

**Agent.** Claude.

**Depends on** 9.4 to 9.7.

**Owner decisions.** 3, 4, 10 and 11.

Each mission is a 9.2 script with data. Each has a `suited` list, interim rewards and an `after` link (see 9.10), and lasts 10 to 20 minutes at Standard. Each one tests that the script completes, using a scripted crew that destroys the primary objectives.
- **Theater strike.** About 40 to 60 targets on four or five sites:
  - a depot in a valley, defended by AA
  - bunkers on the plateau
  - vehicles among the town's buildings
  - guns among the pillars

  Primary objectives are the main sites. Secondary objectives are the rest. Resupply is part of the plan: one load cannot clear the map.
- **Valley run.** The one mission that punishes flying high (owner decision 4). The target sits at the end of the canyon.
  - Climbing above the canyon rim for more than about 3 seconds is seen. The target begins to escape, and a stage fails if it gets away.
  - The HUD shows the rim height as a band.
  - Checkpoints along the canyon guide the pilot.
- **Close air support.** A friendly outpost has health. Enemy ground groups advance on it in waves along roads that run behind ridges and around the town, and appear only at the last bend.
- **Search.** Real targets are hidden among decoys in the town and the pillars. A target is identified when the gunner's scope or the aircraft gets within about 600 m with a clear line of sight. Only then is it marked and worth points.

**Files.** `src/shared/missions/theater/`, `src/shared/missions/catalog.ts`, `src/shared/strike.ts` (`activities`), and objective cues in `src/client/objective-views.ts`. Tests are in `tests/mission-runtime.test.ts`.

**Done when.**
- A script test completes each mission.
- IWER screenshots show each mission's key moment.
- A timed solo run at Standard falls within 10 to 20 minutes, flown by a scripted pilot or measured on desktop.
- The browser regression passes.

## 9.9 Theater missions: convoys, intercept, supply run

**Agent.** Codex.

**Depends on** 9.4 to 9.7.

**Owner decisions.** 7, 10 and 11.

- **Convoy escort, reworked.** A friendly column drives a road through the valley and the town.
  - Ambush groups wait 2 to 3 km out and set off when the convoy reaches set points on its route.
  - They drive in along roads and can attack only within about 150 m.
  - The map shows each group once it moves, so the crew can intercept it on the way.
  - A missed group is still recoverable.
  - The convoy has health, and the mission fails if it is lost.

  Also rebuild the Starter Island **Convoy escort** on the runtime with the same rule: scouts start far out and drive in. It stays in the training branch.
- **Convoy interdiction.** An enemy column drives toward its base through a covered bridge, built from an obstacle, and around the pillars. The crew must stop it, by destroying its lead vehicles or a set number, before it arrives.
- **Intercept.** Waves of enemy bombers fly a route toward the home airfield. Each is fragile but escorted by drones that shoot back, reusing the defense drone behavior. A bomber that reaches the airfield damages it. The mission fails when the airfield is lost.
- **Supply run.** For helicopters only, through `needs: { rotary: true }`, the one aircraft restriction this mission cannot work without.
  - The crew lands at three outposts in turn to deliver cargo.
  - The landing zones are in a valley, beside the town and on the plateau, under light AA.
  - Delivery is a landing held for about 5 seconds.

**Files.** `src/shared/missions/theater/`, `src/shared/missions/catalog.ts`, `src/shared/strike.ts`, the runtime behaviors, and `src/client/objective-views.ts`. Tests are in `tests/mission-runtime.test.ts`.

**Done when.**
- A script test completes and fails each mission.
- An escort test shows that each ambush group destroyed on its approach never reaches attack range.
- The island escort test shows the same behavior.
- The browser regression passes.

## 9.10 Progression rework interview

**Agent.** Claude, with the owner.

**Owner decision.** 13.

**Interim AI decisions, used until this task.**
- The training branch stays as it is.
- Theater strike opens after Island strike. The other theater missions open from Theater strike. The supply run opens with any helicopter mission.
- Rewards use the kill, time and clear buckets, plus the `objective` bucket from 9.2. Kill amounts are scaled so a full theater strike pays about three times the Outer Island strike.

**What this task does.**
- Interview the owner on what progression should reward, using the theater missions as they actually play. Topics:
  - credits and aircraft purchases
  - per-mission challenges
  - difficulty
  - losses
  - the order missions open in
  - whether the training branch gates the theater
- Write the result as ADR 41, and either implement it or write the Phase 10 brief, as the owner chooses.

## Parallel runs and ports

Each task runs in its own worktree under `~/wt/`, on the Linux filesystem, with its own servers. Two tasks never share a port. Install dependencies with `npm ci --onnxruntime-node-install-cuda=skip`.

| Task | Worktree | Branch | Room server and preview | Vite dev |
| --- | --- | --- | --- | --- |
| 9.1 | `~/wt/p9-terrain` | `p9/terrain` | 8461 | 8191 |
| 9.2 | `~/wt/p9-runtime` | `p9/runtime` | 8462 | 8192 |
| 9.3 | main repo (docs only) | `p9/layout` | — | — |
| 9.4 | `~/wt/p9-damage` | `p9/damage` | 8464 | 8194 |
| 9.5 | `~/wt/p9-service` | `p9/service` | 8465 | 8195 |
| 9.6 | `~/wt/p9-theater` | `p9/theater` | 8466 | 8196 |
| 9.7 | `~/wt/p9-map` | `p9/map` | 8467 | 8197 |
| 9.8 | `~/wt/p9-missions-a` | `p9/missions-a` | 8468 | 8198 |
| 9.9 | `~/wt/p9-missions-b` | `p9/missions-b` | 8469 | 8199 |
| Merge | main repo | `main` | 8443 | 8081 |

The browser regression and IWSDK dev-server commands are the same as in [Phase 8](phase-8-plan.md#parallel-runs-and-ports).

## Delegating to Codex

```sh
git worktree add ~/wt/p9-terrain -b p9/terrain main
cd ~/wt/p9-terrain && npm ci --onnxruntime-node-install-cuda=skip
codex exec -C ~/wt/p9-terrain -s workspace-write -c sandbox_workspace_write.network_access=true \
  --add-dir /mnt/c/Users/rdbea/src/vr-flying-game/.git -o ~/wt/p9-terrain.result.md \
  "Read docs/phase-9-plan.md and implement task 9.1 only." < /dev/null
```

The `--add-dir` flag lets Codex commit, because a worktree's git data lives in the main repo. The `< /dev/null` stops Codex waiting for input when it runs in the background.

## Integration and handoff

Follow the [Phase 8 handoff](phase-8-plan.md#integration-and-handoff) after each wave:
1. Codex merges the branches in task order.
2. One `PROTOCOL_VERSION` increase covers the whole wave.
3. Run the full checks on ports 8443 and 8081.
4. Claude reviews and fixes what it finds, then pushes `main`, confirms GitHub Pages, deploys the Worker with Wrangler, checks the health endpoint, and runs a one-room two-client check in production.

A wave that changes what the owner can fly, such as the theater, the map or new missions, ends with a playtest note listing what to try on the headsets.

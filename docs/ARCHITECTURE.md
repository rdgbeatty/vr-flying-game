# Architecture

The server owns the game. A player alone plans in the browser and asks the server for a flight, which ends when they land. A room is for two, and holds their briefing as well ([ADR 104](adr/104-rooms-are-for-two.md)). Both are a `Room` that steps a deterministic simulation at 30 Hz and sends a snapshot to its players about 20 times a second. Clients send flight or aim commands at 30 Hz and render the snapshots they receive. The same room code runs under Node for local and LAN play and in a Cloudflare Durable Object for the public game ([ADR 10](adr/10-cloudflare-room-server.md)).

## Modules

| Path | Owns |
| --- | --- |
| `src/shared/` | Protocol and message validation (`protocol.ts`), flight models (`flight.ts`, `fixed-wing.ts`, `rotary-wing.ts`), combat state types (`strike.ts`), progression (`progression.ts`: aircraft and weapon purchases) and reward buckets (`rewards.ts`). No DOM or Three.js. |
| `src/shared/` catalogs | `aircraft.ts` defines airframes, seats, weapon mounts and liveries. `weapons.ts` defines weapon systems, and `maps.ts` defines play areas. `missions/catalog.ts` owns the mission IDs and picker order, plus each mission's map, objective, targets, spawn, loadout, requirements, unlock path, recommended aircraft and rewards ([ADR 31](adr/31-mission-tree.md)). `missions/plan.ts` defines the briefing choices and validates plans against the catalogs. `missions/places.ts` groups missions into the Mission page's places by map, and orders each place's branches ([ADR 66](adr/66-mission-page-by-place.md)). |
| `src/server/` | `room-server.ts` routes connections, profiles and listed games. Its `Member` is a player's place in a flight or room, which belongs to the profile and outlives a window. `room.ts` handles the briefing, flight and debrief, along with seat ownership, input authority and stepping. `strike.ts` handles weapons, projectiles, drops, damage and score; `pose-history.ts` lets guns fire from the pose each player saw. `objectives/` holds the targets, range, escort, defense and scripted objective rules. `mission-runtime/` holds theater scripts and anti-air logic. `socket.ts` and `start.ts` are the Node transport. |
| `cloudflare/worker.ts` | The Worker and Durable Object that host `RoomServer`. |
| `src/client/` | The browser client, described below. |
| `src/scene-assets/`, `src/assets.ts` | Procedural models and their asset manifest. |
| `src/look/` | The materials, the light they share, aircraft liveries and cockpit trims ([ADR 87](adr/87-visual-pass.md)). |
| `scripts/bake-coast.ts` | Bakes Hollow Coast's ground, light and trees into `public/coast/`. Run `npm run bake:coast` after changing its terrain, targets or routes. `public/look/` holds the sky, and `public/basis/` the decoder for the baked maps. |
| `tests/` | Node tests (`*.test.ts`), benchmarks, and the two-browser Playwright regression (`browser.ts`). |
| [Gesture testing](guides/gestures.md) | `tests/xr.ts` drives the emulator, `tests/gestures.ts` checks the game, and `src/client/gesture-targets.ts` exposes live targets to the IWSDK CLI during development. |
| [`scripts/quest-probe/`](../scripts/quest-probe/) | [Quest GPU test runbook](guides/quest-probe.md#agent-quick-start). The runner launches the lobby with a light shader, a heavy shader and the light shader again. It matches headset GPU readings to each trial. |

## Client

`game.ts` is the composition root. It creates the modules below, wires their events, and runs the frame loop: it places the rig, samples input, sends commands and renders the cockpit.

| Module | Role |
| --- | --- |
| `session.ts` | `ClientSession`: everything the server has said, plus every player request. It derives the seat context on each snapshot. Pure. |
| `seat-context.ts` | `deriveSeat()`: the player's seat, aircraft, station and `SeatCapabilities`, which say what the seat may do. Also the crewmate to draw and the Assisted Crew seat-switch offer. Pure. |
| `cockpit-actions.ts` | Cockpit action ids, the console `panelSwitches` and `switchVisible()`. Pure. |
| `cockpit-menu.ts`, `crew-screen.ts` | `CrewMenu`: the crew screen's Mission, Comfort, Help and Performance pages as tiles, pure. The VR cockpit draws it on a console screen with the lobby renderer; the desktop flight panel draws its Mission tiles as buttons ([ADR 29](adr/29-control-panels.md)). |
| `settings.ts` | `Store` plus comfort settings, the `comfortRows` every menu lists, and lobby options. Pure. |
| `flight-text.ts`, `lobby/lobby-text.ts` | Text and choices for the HUD and both lobbies. Pure. |
| `lobby/lobby-menu.ts` | `LobbyMenu`: every lobby page as tiles (home, join, hangar, settings, the briefing hub and its mission, aircraft and seat pickers). Both lobbies draw it. Pure. |
| `lobby/desktop-lobby.ts`, `flight-panel.ts` | DOM views of `index.html`: the lobby tiles, and the seated panel with comfort settings. |
| `lobby/immersive-lobby.ts`, `immersive-menu.ts` | The full menu in VR, behind B or Y at the desk: a canvas panel within reach. Point and pull either controller trigger, touch with a tracked fingertip, or navigate with the thumbstick and A/X. B/Y goes back. |
| `lobby/desk/`, `lobby/dispatch/` | The VR lobby: a hangar with two desks, a home page, briefing and debrief made of objects ([ADR 98](adr/98-two-desks.md), [ADR 99](adr/99-back-to-the-desk.md), [guide](dispatch-handoff.md)). `Rules` is pure and says what a hand's work does; `Desk` draws its state; `Dispatch` reads the controllers. It loads only where VR is available. |
| `thumbnails.ts` | Aircraft pictures for the lobby tiles, rendered once at load from the procedural models. |
| `input.ts`, `menu-input.ts` | `CockpitInput` samples keyboard, mouse, gamepad and tracked controllers. `readyAfterMenu()` defines when immersive controls resume after the crew screen takes focus. |
| `cockpit.ts`, `cockpit-layout.ts`, `instruments.ts`, `glareshield.ts`, `hud-alert.ts`, `strike-panel.ts`, `lettering.ts`, `panel-surface.ts`, `gunner-scope.ts` | The local cockpit: control positions, each seat's consoles (`panelSpec`, built from `scene-assets/control-panel.scene-asset.ts`), instruments and displays. A pilot reads mission status on the glare shield and urgent alerts above the sight; a gunner reads a display at the station ([ADR 55](adr/55-glareshield-hud.md)). |
| `player-rig.ts` | Places the player and camera: in a seat, in the VR lobby, or orbiting on desktop. Handles recentering, waiting for settled tracking on entering VR ([ADR 54](adr/54-settled-vr-calibration.md)), and samples the seat-local head and hand poses sent for the crewmate's figure. |
| `crew-figure.ts` | `CrewFigure`: the crewmate seated in a shared cabin, from snapshot poses (`shared/crew-pose.ts`) or posed at the controls ([ADR 28](adr/28-crewmate-figures.md)). |
| `immersive-mode.ts`, `frame-timing.ts` | Entering and leaving VR, refresh and resolution, frame timing and headset reports. |
| `seat-handoff.ts` | Assisted Crew seat changes and the fade to black around them. |
| `visuals.ts`, `strike-view.ts`, `objective-views.ts`, `gun-sight.ts` | Aircraft, targets and effects in the world, plus the convoy and bomber-gate cues and the impact-point gun sight. `StrikeView.receiveEvents()` filters out old events before dispatching effects and audio. |
| `flight-prep.ts` | Readies the planned aircraft, cockpit and shaders during the briefing, so a launch doesn't stall. |
| `look-files.ts`, `terrain-view.ts`, `coast-woods.ts`, `map-scenery.ts` | Load the baked maps and draw the land, trees and scenery of the current map. |
| `dress.ts`, `corner-shade.ts`, `own-shadow.ts`, `cockpit-light.ts` | Paint and merge each cockpit, shade its corners as it loads, and draw the aircraft's own shadow across the seat each frame. |
| `haul.ts`, `laser-scope.ts`, `scope-grips.ts`, `seeker-eye.ts`, `bomb-station.ts`, `visor.ts`, `bomb-cockpit.ts` | The Bulwark gunner's fittings ([ADR 85](adr/85-gunner-stations.md)). `Haul` moves each one between put away and locked out, `ScopeGrips` shows a push on the scope's handles ([ADR 101](adr/101-handles-show-their-push.md)), `BeamDial` shows where its beam points on the RECENTER key ([ADR 107](adr/107-laser-recenter.md)), `Visor` takes the gunner into the bomb, and `fitting-parts.ts` has the button, stick and lamps they share. `lock-cue.ts` draws the brackets on a Seeker's target. |
| `glide-view.ts`, `strike-replay.ts`, `strike-blast.ts` | The view from the gunner's glide bomb, and the replay of its hit ([ADR 100](adr/100-watch-the-bomb-hit.md)). `StrikeReplay.hide()` keeps the hit out of what `StrikeView` receives until the gunner has seen it. |
| `picture-target.ts` | Textures the world is drawn into: the laser scope, the Seeker, the bomb's picture and the lobby pictures. |
| `audio/` | `flight-audio.ts` interprets flight state and strike events. `mixer.ts` loads the WAVs, smooths loop changes, pans nearby sources and dips the background under alerts ([ADR 86](adr/86-cockpit-audio.md)). |
| `map-model.ts`, `map-display.ts` | The moving map ([ADR 38](adr/38-cockpit-map.md)): what each snapshot puts on it (pure), and the canvas drawn for the console screen and the desktop overlay. `MapContents.targetsLeft` feeds the cockpit's count. In VR the screen redraws only while in view and changed ([ADR 68](adr/68-pilot-seat-frame-time.md)). |
| `mission-moments.ts` | Kill, site and completion moments between two snapshots (pure), stage banners and asset alarms from the mission's data ([ADR 97](adr/97-fort-rounds.md)), and the head-fixed banner that shows them ([ADR 65](adr/65-mission-pacing.md)). |
| `connection.ts` | WebSocket with ping, timeout and reconnect. After the page itself freezes, it allows two seconds to read waiting messages before it counts the server as silent. |

Server messages arrive through `connection.ts` into `ClientSession.receive()`. `session.briefing` is the room's briefing, or the player's own plan (`draft`) while they are alone, so the menu and the desk read both the same way. The session updates its state and emits `changed`, `snapshot`, `joined`, `left`, `cleared` or `rejected`. `FlightGame` reacts, then `render()` refreshes the DOM views and marks the VR menu for redraw. Views call session methods or update a `Store`; they never change another view.

For incoming client messages, [readClientMessage](../src/shared/protocol.ts) parses the wire payload, [RoomServer.receive](../src/server/room-server.ts) handles connection and membership rules, and [Room.handle](../src/server/room.ts) checks what the player can do in the room's current phase.

## Where to change things

| Task | Files |
| --- | --- |
| Lobby behavior on desktop or in VR | `session.ts` for requests and state, `lobby/lobby-menu.ts` for pages and tiles, `lobby/lobby-text.ts` for shared labels. The renderers in `lobby/desktop-lobby.ts` and `immersive-menu.ts` rarely change. Test in `tests/client.test.ts`. |
| What a seat may do, or which switches appear | `seat-context.ts`, `cockpit-actions.ts`, then `cockpit-menu.ts` for crew-screen choices, or `cockpit-layout.ts` and `scene-assets/control-panel.scene-asset.ts` for console switches. |
| A comfort setting | A field in `CockpitSettings` and one entry in `comfortRows` (`settings.ts`), then whichever module uses it. The VR lobby, the crew screen and the desktop panel list the rows. |
| HUD or control-guide text | `flight-text.ts` |
| Controller or keyboard mapping | `input.ts` and `cockpit-layout.ts` |
| A new client-to-server message | `shared/protocol.ts` (type, `readClientMessage`, `PROTOCOL_VERSION`), `server/room-server.ts` or `server/room.ts`, and `client/session.ts`. Deploy the Worker with Wrangler. |
| Briefing mission choices and suggestions | Start at [`Room.handleBriefingPlan`](../src/server/room.ts) for `plan`, `suggest`, and `aircraft`. Verify in [`progression.test.ts`](../tests/progression.test.ts). |
| A new mission on an existing objective | Add an entry to [`missions`](../src/shared/missions/catalog.ts) in picker order and give it `after` and `rewards`. Both lobbies derive their order from the catalog. Add target or route data in `shared/missions/` and a goal label in [`lobby-text.ts`](../src/client/lobby/lobby-text.ts). Verify in [`catalog.test.ts`](../tests/catalog.test.ts). |
| A new objective kind | A class in `server/objectives/` implementing `Objective`, a case in `createObjective` in `server/strike.ts`, and any world cue in `client/objective-views.ts`. |
| Theater staging | Start at [`ScriptedObjective.stage`](../src/server/objectives/scripted.ts) and the mission script in [`server/mission-runtime/script.ts`](../src/server/mission-runtime/script.ts). Verify in [`mission-runtime.test.ts`](../tests/mission-runtime.test.ts). |
| Islands lessons | Layouts, tips and stages are in [`missions/lessons.ts`](../src/shared/missions/lessons.ts); [`scripts/lessons.ts`](../src/server/mission-runtime/scripts/lessons.ts) picks the stage. A stage's `tip` replaces the objective on the glare shield. Verify in [`lessons.test.ts`](../tests/lessons.test.ts). |
| Friendly assets, attacks on them, sight and landing checks | Declare `assets` and unit `attack` in the theater data ([`theater/types.ts`](../src/shared/missions/theater/types.ts)); scripts use the [`MissionApi`](../src/server/mission-runtime/script.ts). Verify in [`runtime-api.test.ts`](../tests/runtime-api.test.ts). [ADR 46](adr/46-shared-mission-primitives.md) |
| Terrain and collision | Start at [`Terrain.heightAt` and `Terrain.segmentBlocked`](../src/shared/terrain/index.ts) and [`stepFlight`](../src/shared/flight.ts) for aircraft contact. Verify in [`terrain.test.ts`](../tests/terrain.test.ts). |
| Checkpoints | Set `checkpoints` in the [catalog](../src/shared/missions/catalog.ts). The mission's script keeps its progress in `api.remember`, and saves with `api.checkpoint` or by achieving an objective named after a site ([`script.ts`](../src/server/mission-runtime/script.ts)). Name the save in `saves` in [`lobby-text.ts`](../src/client/lobby/lobby-text.ts), and the loss in the mission's `defeat`. Saving and going back are `Room.saveCheckpoint` and `Room.recover` in [`room.ts`](../src/server/room.ts), and the restart place is [`checkpointSpawn`](../src/server/checkpoint.ts). [`checkpoints.test.ts`](../tests/checkpoints.test.ts) plays every mission that has the flag. |
| Aircraft damage and respawn | Start at [`Room.loseAircraft` and `Room.step`](../src/server/room.ts) for loss and respawn timing, and [`AntiAir`](../src/server/mission-runtime/anti-air.ts) for incoming fire. Verify in [`damage.test.ts`](../tests/damage.test.ts). |
| Land to rearm and repair | Start at [`stepService`](../src/server/service.ts) and the service points in [`shared/maps.ts`](../src/shared/maps.ts). Verify in [`service.test.ts`](../tests/service.test.ts). Lining up after service follows the rules in [`shared/line-up.ts`](../src/shared/line-up.ts), which `Room.lineUp` and the client's map prompt share. Verify in [`line-up.test.ts`](../tests/line-up.test.ts) ([ADR 61](adr/61-line-up-after-service.md)). |
| How something looks | Its material in `src/look/`. New models use `PaintMaterial`, or an aircraft's `airframeMaterial`; the renderer has no lights, so Three's own lit materials draw black. Keep lamps, sights and screens on `MeshBasicMaterial`. |
| Aircraft paint or cockpit trim | [`liveries.ts`](../src/look/liveries.ts) outside, [`trims.ts`](../src/look/trims.ts) inside. |
| A new aircraft | An entry in `shared/aircraft.ts` with its mounts from `shared/weapons.ts`, an exterior model in `src/scene-assets/` registered in `src/assets.ts`, and its gunner interior in `client/cockpit.ts` if it has a new one. The model groups the parts around the crew as `Cabin shell` and builds a `Cabin` for the seats with `scene-assets/cabin.ts` ([ADR 25](adr/25-airframes-from-the-seat.md)); `tests/airframe.test.ts` checks the eyes, forward views, pilot gun and turret muzzles. Sights and gun timing: [ADR 53](adr/53-gun-sights-on-the-bullet-path.md). |
| A new weapon | An entry in `shared/weapons.ts`, then mount it on aircraft. |
| Flight handling | `shared/fixed-wing.ts` or `shared/rotary-wing.ts`, tested in `tests/flight.test.ts` and `tests/rotary.test.ts`. |


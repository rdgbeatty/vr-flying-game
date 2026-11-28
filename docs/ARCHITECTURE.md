# Architecture

The server owns the game. Each room steps a deterministic simulation at 30 Hz and sends a snapshot to its players about 20 times a second. Clients send flight or aim commands at 30 Hz and render the snapshots they receive. The same room code runs under Node for local and LAN play and in a Cloudflare Durable Object for the public game ([ADR 10](adr/10-cloudflare-room-server.md)).

## Modules

| Path | Owns |
| --- | --- |
| `src/shared/` | Protocol and message validation (`protocol.ts`), flight models (`flight.ts`, `fixed-wing.ts`, `rotary-wing.ts`), combat state types (`strike.ts`) and progression (`progression.ts`). No DOM or Three.js. |
| `src/shared/` catalogs | Separate systems that grow independently: `aircraft.ts` (airframes, seats, weapon mounts, liveries), `weapons.ts` (weapon systems), `maps.ts` (play areas) and `missions/catalog.ts` (each mission's map, objective, targets, spawns, loadout and requirements, plus arcade sorties). Mission data files live beside the catalog in `missions/`. `layouts.ts` holds the fixed crew presets that room creation still uses. |
| `src/server/` | `room-server.ts` routes connections, profiles and listed games. `room.ts` handles seats, input authority and stepping. `strike.ts` is the combat core: weapons, projectiles, drops, damage and score. `objectives/` holds one rule set per objective kind (targets, range, escort, defense). `socket.ts` and `start.ts` are the Node transport. |
| `cloudflare/worker.ts` | The Worker and Durable Object that host `RoomServer`. |
| `src/client/` | The browser client, described below. |
| `src/scene-assets/`, `src/assets.ts` | Procedural models and their asset manifest. |
| `tests/` | Node tests (`*.test.ts`), benchmarks, and the two-browser Playwright regression (`browser.ts`). |

## Client

`game.ts` is the composition root. It creates the modules below, wires their events, and runs the frame loop: it places the rig, samples input, sends commands and renders the cockpit.

| Module | Role |
| --- | --- |
| `session.ts` | `ClientSession`: everything the server has said, plus every player request. It derives the seat context on each snapshot. Pure. |
| `seat-context.ts` | `deriveSeat()`: the player's seat, aircraft, station and `SeatCapabilities`, which say what the seat may do. Also the Assisted Crew seat-switch offer. Pure. |
| `cockpit-actions.ts` | Cockpit action ids and `switchVisible()`. Pure. |
| `settings.ts` | `Store` plus comfort settings and sandbox options shared by the desktop page and the VR menu. Pure. |
| `flight-text.ts`, `lobby/lobby-text.ts` | Text and choices for the HUD and both lobbies. Pure. |
| `lobby/desktop-lobby.ts`, `flight-panel.ts` | DOM views of `index.html`: the home and room lobby, and the seated panel with comfort settings. |
| `lobby/immersive-lobby.ts`, `immersive-menu.ts` | The VR lobby menu: its pages and rows, and the canvas renderer. |
| `input.ts` | `CockpitInput`: keyboard, mouse, gamepad and tracked controllers to commands and actions. It reads capabilities and settings and never sets them. |
| `cockpit.ts`, `cockpit-layout.ts`, `instruments.ts`, `strike-panel.ts`, `gunner-scope.ts` | The local cockpit: control positions, meshes, instruments and displays. |
| `player-rig.ts` | Places the player and camera: in a seat, in the VR lobby, or orbiting on desktop. Handles recentering. |
| `immersive-mode.ts`, `frame-timing.ts` | Entering and leaving VR, refresh and resolution, frame timing and headset reports. |
| `seat-handoff.ts` | Assisted Crew seat changes and the fade to black around them. |
| `visuals.ts`, `strike-view.ts`, `objective-views.ts` | Aircraft, targets, effects and audio in the world, plus the convoy and bomber-gate cues. |
| `connection.ts` | WebSocket with ping, timeout and reconnect. |

Server messages arrive through `connection.ts` into `ClientSession.receive()`. The session updates its state and emits `changed`, `snapshot`, `joined`, `left`, `cleared` or `rejected`. `FlightGame` reacts, then `render()` refreshes the DOM views and marks the VR menu for redraw. Views call session methods or update a `Store`; they never change another view.

## Where to change things

| Task | Files |
| --- | --- |
| Lobby behavior on desktop or in VR | `session.ts` for requests and state, `lobby/lobby-text.ts` for shared labels, then `lobby/desktop-lobby.ts` with `index.html` and `lobby/immersive-lobby.ts`. Test in `tests/client.test.ts`. |
| What a seat may do, or which switches appear | `seat-context.ts`, `cockpit-actions.ts`, then `cockpit-layout.ts` for positions and `cockpit.ts` for meshes. |
| A comfort setting | `settings.ts`, the control in `index.html` and `flight-panel.ts`, the row in `lobby/immersive-lobby.ts`, and whichever module uses it. |
| HUD or control-guide text | `flight-text.ts` |
| Controller or keyboard mapping | `input.ts` and `cockpit-layout.ts` |
| A new client-to-server message | `shared/protocol.ts` (type, `readClientMessage`, `PROTOCOL_VERSION`), `server/room-server.ts` or `server/room.ts`, and `client/session.ts`. Deploy the Worker with Wrangler. |
| A new mission on an existing objective | An entry in `shared/missions/catalog.ts` (with a data file in `missions/` if it has new targets or routes) and its id in `shared/strike.ts` `activities`. Requirements decide which aircraft can fly it. Add an `<option>` to `index.html` for the sandbox. |
| A new objective kind | A class in `server/objectives/` implementing `Objective`, a case in `createObjective` in `server/strike.ts`, and any world cue in `client/objective-views.ts`. |
| A new aircraft | An entry in `shared/aircraft.ts` with its mounts from `shared/weapons.ts`, an exterior model in `src/scene-assets/` registered in `src/assets.ts`, and its gunner interior in `client/cockpit.ts` if it has a new one. |
| A new weapon | An entry in `shared/weapons.ts`, then mount it on aircraft. |
| Flight handling | `shared/fixed-wing.ts` or `shared/rotary-wing.ts`, tested in `tests/flight.test.ts` and `tests/rotary.test.ts`. |


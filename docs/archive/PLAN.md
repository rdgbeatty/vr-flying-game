# PLAN.md — Cooperative VR Air Combat Sandbox

> Archived product specification and milestone contracts. See the [design overview](../DESIGN.md) for current product goals and the [roadmap](../ROADMAP.md) for planned work.

**Status.** Phases 1–6 are complete. Phase 7 has saved Arcade progression, host-led mission changes within the same room, a mission tree opened by flying with aircraft bought separately, and a second island with the Swift. Phase 8 deployment is in place on GitHub Pages and Cloudflare Workers, and its cockpit, crew and weapon polish tasks are done; physical-headset checks remain. Phase 9 builds a large theater map with terrain cover, longer missions, AA threats, resupply and a cockpit map: see the [Phase 9 plan](phase-9-plan.md).
**Target:** Meta Quest 2 and Quest 3 (standalone WebXR), plus conventional desktop browsers  
**Stack:** TypeScript, Meta Immersive Web SDK (IWSDK), Three.js, Vite, and a lightweight TypeScript multiplayer server  
**Working title:** Cooperative Air Combat Sandbox (placeholder; no branding work yet)

## 0. Instructions for the building agent

This document defines the desired finished game, the architectural decisions that must survive across phases, and the ordered implementation milestones. It is not a request to build everything at once. It is background reference: read only the sections for the phase or feature you are changing. [docs/ARCHITECTURE.md](../ARCHITECTURE.md) maps the current code.

A typical implementation request is: **Read `PLAN.md` and implement Phase 1 only.**

When executing a phase:

1. Inspect the relevant code, the matching sections of this plan, open items in `IMPLEMENTATION_STATUS.md`, and tests. If starting from an empty repository, use the official IWSDK project generator and follow its current setup instructions.
2. Implement the requested phase and any genuinely necessary prerequisite fixes. Do not begin later phases without explicit instruction. Keep future functionality as design intent, not speculative code.
3. Prefer a working, playable vertical slice to a large framework. Reuse simple components, typed interfaces, and data-driven definitions where they have immediate value. Avoid excessive abstractions and dependencies.
4. Use the IWSDK AI tooling and XR emulator where available. Test in ordinary browsers and multiple independent client sessions. Run automated tests, type checking, linting if configured, and the production build.
5. Keep `README.md` short, with startup steps and links. Put mode instructions, controls, deployment and test commands in the matching guide under `docs/guides/`. Keep `IMPLEMENTATION_STATUS.md` to open verification items and known limits. Record decisions in an ADR and verification results in the ADR or commit message. Preserve `PLAN.md` as the product specification unless explicitly asked to change it.
6. At completion, report what actually works, how to play it, what was tested, and what needs a real headset test. Do not claim actual device tests or performance measurements based on emulation alone. Stop after the requested phase.

If an SDK API or dependency differs from this plan, consult its official current documentation and choose the simplest supported alternative. Do not silently abandon the core requirements. Ask for guidance only when a decision would materially change the product or prevent progress.

---

# Part I — Desired game

## 1. Vision

Build a cooperative, approachable arcade air combat game inspired by the accessibility of War Thunder's arcade modes, the tactile cockpits of VTOL VR, and the variety of crewed aircraft in aerial combat games. It should offer enjoyable flying and shooting within minutes, not hours of aircraft familiarization.

The primary use case is two people playing together, on the hosted game or on a home network, either in separate aircraft or as crew members of one aircraft. Either player can choose either role. One player may be more experienced with aviation than the other. The game must be fun even when the skill levels of the two players are very different.

Use fictional, stylized vehicles and environments. Combat is against vehicles, robots, drones, turrets, and installations; avoid graphic injury, civilian targets, real-world targeting data, and realistic weapons procedures. Weapons are deliberately arcade abstractions, not simulations of real equipment.

### Design pillars, in priority order

1. **Cooperation:** Two people can play together from the first milestone. Shared aircraft and separate aircraft are equally legitimate session configurations.
2. **Tactile VR:** The physical cockpit and gun controls are the main interaction model. Motion-controller grabs, movements, button presses and pointing should feel natural.
3. **Accessible flight:** Assisted flight, forgiving controls, quick restarts, optional autopilot, and low cognitive overhead. Additional complexity is opt-in.
4. **Satisfying combat:** Responsive arcade weapons, clear visual feedback, readable targets, sound, hit confirmation, and visible destruction.
5. **Meaningful crew roles:** Both players have independent responsibilities, controls, and opportunities to contribute, with shared rewards.
6. **Variety through reuse:** Different aircraft, seats and missions build on common infrastructure rather than becoming separate games.
7. **Easy distribution:** Open a URL, join a private session, and play. No app-store submission, installation, accounts, or paid services.
8. **Performance and comfort:** A modest, well-running game on Quest 2 is preferable to a visually impressive game that stutters. Support non-VR desktop play and mixed desktop/VR sessions.

## 2. The four flagship experiences

These are modes within the same game, not four separate applications. Aircraft and crew layouts should be configurable, allowing future variants without duplicating the game loop.

| Mode | Aircraft and seats | Pilot role | Second player role | Primary fantasy |
| --- | --- | --- | --- | --- |
| A — Strike Squadron | Two independent single-seat attack planes | Fly, aim fixed guns, release arcade bombs | Same, in their own aircraft | Two friends flying ground-attack missions together |
| B — Attack Crew | Shared two-seat helicopter or attack aircraft | Fly, position aircraft, operate fixed guns and optional pilot weapons | Aim independent nose/belly turret; designate targets; launch guided game weapons | Pilot and weapons officer working in parallel |
| C — Bomber Defense | Shared WWII-inspired bomber | Navigate, maneuver, deliver payload and protect aircraft | Defend against AI aircraft from belly, rear, or dorsal turret stations | Survive a bombing run and return together |
| D — Flying Fortress | Shared side-firing gunship | Fly and manage positioning; optionally engage orbit assistance | Operate side-mounted cannons and other arcade weapons | A flying shooting gallery with meaningful pilot cooperation |

### A. Strike Squadron

- Both pilots have their own flight stick, throttle, guns, and bomb-release controls.
- Attack fictional vehicle convoys, drone sites, destructible installations, and clearly marked objective props.
- Shared objectives and team score. Formation flying is possible but never mandatory.
- Targets react to both players in one shared world; destroying a target must not require duplicate hits on each client.
- Eventually allow friendly marking of targets and cooperative designation, but not in the initial MVP.

### B. Attack Crew

- Provide both a fixed-wing two-seat attack aircraft and a helicopter variant over the course of development. Reuse the weapons station between them where practical.
- The pilot controls flight and forward-facing fixed guns, independent of the weapons officer.
- The weapons officer has their own view, tracked controls, adjustable aiming device, movable turret, weapon selection, and guided weapon interface.
- The pilot can continue shooting fixed guns while the weapons officer tracks another target. Neither seat should steal or override the other's inputs.
- Target designation and guided weapons are game abstractions: the gunner selects or marks a highlighted game target using a simple virtual sensor or pointer. A guided projectile or glide bomb follows the game's selected target or marker with easy-to-understand feedback. Allow loss of designation, canceling, or retargeting only as straightforward gameplay rules. Do not implement real missile guidance, ballistic targeting, laser codes, or actual aircraft procedures.
- Support guided rockets/missiles and glide bombs as distinct game weapon types. The latter should feel like a slower, dramatic projectile with a visible approach and clear impact feedback, rather than a realistic ordnance simulator.
- The pilot and gunner should be able to contribute at the same time. Later, experiment with optional cooperative handoff: the gunner marks a target and the pilot releases a compatible weapon, or vice versa where explicitly configured.

### C. Bomber Defense

- Start with a belly or rear turret, then add additional stations once the basic experience works.
- The gunner can switch between turret positions with a simple cockpit control; use an immediate fade/transition rather than forced camera animation.
- AI fighters or drones approach in readable waves with obvious direction indicators and arcade behavior.
- The pilot flies to checkpoints or a bombing objective, manages the aircraft, avoids obstacles, and returns to safety. No prolonged waiting for the gunner.
- Unoccupied turrets can eventually be inactive or controlled by simple AI; decide per mission.

### D. Flying Fortress

- The pilot flies a large, forgiving fixed-wing aircraft; the weapons officer operates side-facing gun stations or a simplified sensor station.
- Side weapons are fun arcade cannons with distinct fire rates, impact effects, and cooldowns. Model a side-facing field of view and mount constraints for gameplay variety, not actual aircraft fire-control systems.
- Provide optional orbit/route-hold assistance so the pilot can help manage objectives, communicate, or enjoy a lower-workload flight experience.
- Convoy protection, moving targets, and waves of ground drones are particularly suitable missions.
- The gunner must have independent aim from the aircraft's heading. Pilot movements visibly affect the available view without making aiming frustrating.

## 3. Controls — physical interaction first

### 3.1 VR motion controllers (primary)

Interpret “touch controls” primarily as the tracked Meta Quest Touch-style controllers and direct manipulation of virtual cockpit objects. These are not just conventional gamepad inputs. Design, implement, and test this interaction model from Phase 1 onward.

- **Flight stick:** Reach toward a visible virtual stick and grab it with the grip control. Hand/controller movement manipulates the stick; release returns commanded axes to neutral. Calibrate around a comfortable resting pose, with dead zones, sensitivity settings, and limited travel. Avoid requiring continuous unsupported arm extension.
- **Throttle:** Grab and move a virtual throttle lever. The selected setting remains when released. Provide an accessible alternative when the other hand is busy.
- **Helicopter:** Virtual cyclic stick and collective lever, plus an accessible yaw input (e.g. thumbstick). A simplified control mapping is more important than fidelity to a real helicopter.
- **Buttons and switches:** Physically point at or touch cockpit controls. Give visible hover/press feedback, sound, and haptics where supported. Use simple controls for mode selection, assisted flight, gear if implemented, reset, and weapon selection.
- **Weapons station:** Grab a movable aiming grip or use a tracked pointer/reticle to aim. Trigger fires; another obvious control designates or selects a target. Support both comfortable one-handed pointing and a grab-based turret control where useful.
- **Pilot weapons:** Trigger on the flight-stick hand can fire fixed guns while that hand stays on the stick. Use a distinct, discoverable control for bombs or other pilot weapons.
- **Left/right-handed support:** Avoid assuming every player is right-handed; provide hand assignment or mirrored controls, with sensible defaults.
- **Feedback:** Show hands/controllers or readable control proxies, selected control, grab state, lever position, and relevant state changes. Provide optional haptics; never require them for operation.
- **No head-steering:** Looking around the cockpit must not steer the aircraft or inadvertently aim its main weapons. Head tracking is always independent of flight and turret commands.
- **Fail gracefully:** Handle tracking loss, controller disconnect, menu entry, focus loss, and exiting immersive mode. Release active grabs and stop firing; neutralize transient axes without unexpectedly changing persistent throttle settings. The aircraft's assistance or server-side safe fallback handles the transition.
- **Fallback:** Thumbsticks, buttons, and alternative input bindings can improve comfort/accessibility, but should never displace direct cockpit interaction as the primary design.

Hand tracking without controllers is a possible later experiment, not a requirement. Keep the input action model capable of accommodating it, but prioritize reliable tracked controllers.

### 3.2 Conventional desktop and optional touchscreen

- Desktop mode is a first-class client, not a debug-only spectator. Keyboard/mouse and gamepad should support flying and gunning; provide a short control reference.
- Support mouse-based interaction with visible cockpit controls where practical. Gunner mouse aim should be easy and responsive.
- Allow VR pilot + desktop gunner and desktop pilot + VR gunner, and two desktop clients, using the same room protocol.
- Provide basic screen-touch-friendly menu controls and a clean input abstraction for future mobile/tablet touch gestures. Full touchscreen flight/gunnery is optional, after core modes are playable; do not confuse touchscreen input with Quest Touch controller interaction.
- All input adapters produce logical commands (flight axes, throttle, grab intent, weapon fire, aim, designation, menu actions). Flight and weapon systems must not depend directly on a particular device API.

### 3.3 Comfort and accessibility

- Seated play by default, adjustable cockpit/seat position, recenter, readable HUD, scalable text, and sensitivity controls.
- Keep a visible cockpit frame as a stable reference. Maintain correct headset tracking; never fake or smooth the user's head movement.
- Offer optional auto-leveling, bank/pitch limits, subdued motion effects, no camera shake by default in VR, and comfortable turn/acceleration tuning. Make pause/exit easily reachable.
- Do not implement forced first-person walking or artificial camera movement for seat switching. Avoid mandatory crouching or reaching outside a comfortable seated range.
- Offer desktop play for people who cannot or should not use VR. Do not require a child to use a headset below its manufacturer's supported age.

## 4. Flight model and flight assistance

The flight model should feel consistent, predictable, and enjoyable. This is not a flight training simulator. Model enough behavior to make aircraft feel different without reproducing real aircraft engineering.

### 4.1 Shared flight architecture

Define an input/device-independent flight command and a common flight model interface that accepts state, commands, configuration and timestep and produces updated simulation state. Fixed-wing and rotary-wing models should implement the same lifecycle but have different control semantics.

Common state includes position, orientation, linear/angular motion as needed, health, throttle/power, model-specific state, and active assistance mode. Keep camera state, hand tracking, meshes, and cockpit controls out of the core flight simulation.

Use a stable simulation timestep with bounded catch-up after stalls. Define coordinate conventions, units, and spawn orientation centrally. Prefer simple, testable equations and configuration over a general-purpose aerodynamic simulator.

Implement a rudimentary fixed-wing model and a basic rotary-wing/hover model in the foundation phase. The second is a small proof that the architecture supports different aircraft types; its handling is intentionally rough until the dedicated helicopter phase. Do not require full helicopter fidelity before building combat.

### 4.2 Fly-by-wire-style assistance

In this game, “fly-by-wire” means the player commands a desired movement or attitude and the game handles stabilization, rather than directly modeling control surfaces or aircraft-specific flight-control laws.

- Default mode: predictable roll/pitch/yaw response, coordinated turns, gentle auto-leveling when controls are released, and a forgiving flight envelope. Tunable control sensitivity and limits.
- Optional more direct/advanced control mode later, retaining arcade physics.
- Pilot ability to engage or disengage assistance explicitly, with clear indicators.
- Fixed-wing assistance may include heading/altitude hold and a simple route/orbit mode in later phases. No automatic hover for ordinary fixed-wing aircraft.
- Helicopter assistance may include auto-stabilization, assisted hover, altitude hold, and straightforward translation controls. Provide a predictable escape/reset mechanism for new pilots.
- Assistance logic uses the same commands as human pilots and is independent of XR input; it can be reused for unoccupied pilot seats and AI aircraft.

### 4.3 Aircraft configurations

Define data-driven aircraft archetypes containing at least:

- Identifier, display name, flight model type, physical/arcade tuning parameters.
- Visual and collision representation; spawn/reset defaults.
- Crew station identifiers, local transforms, view bounds and control permissions.
- Weapon mount identifiers, local transforms, broad game aiming limits and assigned controller station.
- Health, damage and assistance capabilities.

Initially use simple procedural meshes and primitive collision volumes. Do not block gameplay on art, imported aircraft, textures, or detailed cockpit instrument modeling.

## 5. Weapons, targeting and damage

### 5.1 Shared weapon system

- A fixed weapon uses the aircraft's orientation and a local mount; a turret has independent aim within its game's allowed arc. Both use the same weapon lifecycle and combat event handling.
- An aircraft may have multiple mounts, with different players operating them concurrently. The server validates station ownership before accepting a fire/aim command.
- Common weapon configuration: fire cadence, game damage, cooldown, optional ammunition, visual effects, projectile type, and eligible target categories.
- Begin with simple arcade hits or visible projectiles and destructible props. Add slower projectiles, splash effects, and guided game weapons incrementally.
- Different weapon types should feel distinct: rapid-fire gun, slower cannon, free-falling arcade bomb, rocket, game-guided missile, and game-guided glide bomb.
- Friendly fire off by default. Clear target identity, readable hit markers, and team-wide objective credit. Effects are stylized, with no gore or graphic harm.
- A local visual flash or sound may be immediate, but damage, destruction, score and objective completion are server-authoritative.

### 5.2 Target designation and cooperative weapons operation

- A designated target is an explicit shared game entity or marker, with owner, status, and visible feedback. It is not just a local camera reticle.
- For the gunner, a straightforward arcade loop: point, mark, see confirmation, select a weapon, release it, and see the result. The pilot can keep flying and operating independent weapons throughout.
- Guided projectiles use abstract game behavior and clear hit/miss outcomes. Do not implement real-world targeting or guidance algorithms, realistic weapon performance data, or tactical procedures.
- Provide optional assistance such as forgiving selection, large target indicators, and forgiving aiming. Make each weapon usable within a short tutorial.
- A later shared designation feature can allow one station to mark a target for another station, making communication useful without requiring complex menus.

## 6. Missions, enemies and progression

### Mission types

The game has two tiers of missions.

- **Training** on the two small islands: short exercises of 1 to 3 minutes that teach flying, each weapon and each crew role. They stay short, replayable and forgiving, with instant resets. Free play and the weapon drills are part of this tier.
- **Theater** missions on large maps: 10 to 20 minutes, with dozens of targets spread over several sites, AA threats that can shoot the crew down, landing to rearm and repair, and a cockpit map. One large map comes first, and more maps may follow.

Mission kinds include:
- ground strike against sites of mixed targets, completed when the primary objectives are destroyed
- convoy escort, where attackers start far away and approach so the crew can stop them before they reach attack range
- convoy interdiction
- close air support of a friendly position
- intercepting enemy bombers
- searching for targets hidden among decoys
- helicopter landing-zone supply runs
- a valley run through a canyon
- bomber defense against waves of drones

Formation, landing and race challenges remain possible later additions.

### Mission design principles

- **Terrain is cover.** Valleys, ridges, buildings and rock pillars block shots and line of sight, for the crew and for enemy guns alike. The pilot's flying sets the gunner up: flying along or above a valley gives long firing windows, while crossing it at a right angle gives almost none. Targets that move around obstructions reward the same teamwork.
- **No general penalty for flying high.** There are no radar mechanics. Individual missions, such as the valley run, may set their own altitude rule as a challenge.
- **Clearly show what the team must do next.** Use the cockpit map, waypoints and world markers rather than text-heavy cockpit UI.
- **Keep failure recoverable.** Training resets instantly. In theater missions a destroyed aircraft respawns at a friendly airfield while the mission carries on, and difficulty sets how many losses the crew can take.
- **Keep AI simple and readable:** route following, holding, orbiting, attacking within range, and readable waves. No sophisticated tactics.
- **Both players contribute.** Give the pilot activities of their own (navigation, landing, positioning for the gunner) when the gunner would otherwise have all the fun.
- **Write missions as TypeScript scripts.** Each is a small data file plus a deterministic script on a shared mission runtime that runs unchanged on Node and in the Worker. Do not use an embedded interpreter or a visual scripting engine ([Phase 9 plan, task 9.2](phase-9-plan.md#92-mission-runtime)). The training missions keep their simpler objective classes.

### Progression

- Completing missions earns credits, which buy aircraft and weapons. Missions open by completing the mission before them on a tree ([ADR 31](../adr/31-mission-tree.md)). Credits are saved per player, and each participating player earns the full value of a crew accomplishment.
- Rewards are paid once per profile and mission, in buckets such as kills, time, objectives and first clear. Reward rules are catalog data, so they can be reworked.
- The progression system is due for a rework, informed by the theater missions. The [Phase 9 plan, task 9.10](phase-9-plan.md#910-progression-rework-interview) gathers the owner's direction.
- Avoid complex inventory and economy systems.
- Profiles are anonymous and remembered by the browser, with a private recovery code. They are stored in local SQLite for Node and in the room service's Durable Object storage when hosted. No external user accounts or microtransactions.

---

# Part II — Technical foundation

## 7. Platform, toolchain and deployment

- Use the official IWSDK scaffold, TypeScript, Three.js, Vite, and IWSDK ECS/interaction facilities where they fit. Use the official SDK input APIs rather than hardcoding raw gamepad indices when practical.
- Prefer a small Node.js TypeScript server or another equivalent supported runtime if justified. Node is the initial default to minimize toolchain complexity; Deno is acceptable if it cleanly integrates with the chosen SDK tooling.
- Use npm scripts for development, testing, building, and local multiplayer startup. Pin dependencies via the lockfile. Keep external dependencies modest.
- Use a browser-based XR emulator and AI agent tools for repeatable development. Actual Quest 2 and 3 tests remain mandatory before claiming real-device compatibility.
- Serve both client and multiplayer connection through HTTPS/WSS for immersive browser use. Prefer one origin/port with a WebSocket proxy or same-origin server so the headset needs only one URL and there is minimal certificate/CORS setup.
- A secure context is required for immersive WebXR. Document a practical trusted-certificate approach for LAN devices, including whether the chosen route requires a trusted local CA, a domain/certificate or another supported HTTPS setup. Do not assume that a self-signed certificate accepted in one browser will work on the Quest. Never disable browser security or TLS validation as the standard workflow.
- Document Windows/WSL2 LAN reachability if applicable: bind the intended server to the LAN, check firewall/port forwarding or mirrored networking, and identify the host address. Keep the game private to the home network unless explicitly requested otherwise.
- The desired startup workflow is a single command (for example `npm run dev:lan`) followed by a URL on either client. A separate desktop localhost command is acceptable for emulator/tool integration if needed.
- The public game is hosted: GitHub Pages serves the client and a Cloudflare Worker with a Durable Object runs the same room server code ([ADR 09](../adr/09-github-pages-deployment.md), [ADR 10](../adr/10-cloudflare-room-server.md)). Hosting must stay at $0 on provider-enforced free limits. Local and LAN play still work without internet access.
- No APKs, app-store publishing, native signing, paid services, or account system.

### Official documentation to consult

- IWSDK overview and docs: https://iwsdk.dev/
- Official source and scaffold: https://github.com/meta/immersive-web-sdk
- SDK agent guidance: https://github.com/meta/immersive-web-sdk/blob/main/docs/public/skill.md
- AI tools / setup: https://iwsdk.dev/ai/getting-started.html
- XR input: https://iwsdk.dev/concepts/xr-input/
- Input actions: https://iwsdk.dev/concepts/xr-input/actions.html
- Grabbing: https://iwsdk.dev/concepts/grabbing/interaction-types.html
- Meta WebXR overview: https://developers.meta.com/vr/documentation/web/webxr-overview/

These are starting references; use the versions applicable to the installed SDK.

## 8. Multiplayer is the game model, not an add-on

### 8.1 Session topology

Use a lightweight authoritative server and browser clients communicating over WebSockets. A host starts a private room; a second player joins using a room code or direct URL. The server owns the canonical session state. A one-player session is the same architecture with only one connected player; do not maintain a separate divergent single-player game loop.

Conceptual layout:

```text
Quest / Desktop Client A ──┐
                           ├── Room server (LAN Node or hosted Worker) ── Authoritative world
Quest / Desktop Client B ──┘       rooms, seats, simulation, missions
```

Keep the initial limit to two human players. The data model should not assume exactly two forever: larger aircraft with more seats are planned. Rooms can be listed in a simple **Join game** directory. Do not implement large lobbies, matchmaking, or anti-cheat beyond basic validation for private play.

### 8.2 Ownership and synchronization

Separate player identity, connection identity, aircraft identity, and crew station identity. A player occupies a station, not necessarily an entire aircraft.

- One player may own the pilot station on aircraft A while another owns the pilot station on aircraft B.
- Both may occupy different stations on aircraft A. There is only one simulated aircraft A, one health state, and one position/orientation.
- Only the assigned pilot station sends flight commands for that aircraft. Each weapon or designation station has its own permissions. Unoccupied seats can eventually be AI-controlled without changing the architecture.
- Server atomically grants/releases seats and prevents duplicate occupancy or control by the wrong player. Seat changes happen at controlled points or with explicit permission, not unexpectedly in flight.
- Server runs the authoritative lightweight flight simulation, AI, target health, projectile/hit logic, mission state, spawn/reset, and scoring. Clients submit logical input commands, not damage claims or final authoritative aircraft poses.
- Clients render independent camera/seat/head poses locally, interpolate remote aircraft and shared world state, and use responsive local cockpit visuals. Optional local pilot prediction/reconciliation can be added when latency requires it; avoid replicating head-tracking latency over the network.
- Use shared simulation code in client/server only where needed for prediction, tests or visualization; simulation authority remains server-side.
- Use stable entity IDs, simulation ticks, input sequence numbers, snapshots and discrete gameplay events. Keep the protocol versioned and typed. Ignore stale input and prevent duplicate authoritative effects.
- Start with a modest fixed-step server simulation (e.g., 30 Hz) and snapshots around 15–20 Hz, as tunable initial targets rather than rigid requirements. Rendering is independent of network and simulation frequency. Measure and adjust.
- Do not transmit every rendering frame, full scene graph, or high-frequency raw hand/head pose unless a feature needs it. Remote avatar pose is optional cosmetic data later.

### 8.3 Disconnect and failure handling

- If the connection drops, immediately show clear status and stop accepting input from the lost player. On the server, expire stale input and release/neutralize transient controls.
- If a pilot leaves a shared aircraft, provide a simple safe behavior: park/reset in early builds, or engage an appropriate assisted mode when available. Never leave a continuous fire command or stuck controls active.
- If the gunner leaves, disable that station's commands while allowing the pilot to continue. AI replacement is later.
- Rejoin should obtain a fresh snapshot and request a valid seat. Reconnection with persistent identity can be refined later; basic rejoin is a foundation acceptance criterion.
- Room reset and mission restart are explicit shared actions, not local-only scene resets. Define simple host permissions for these operations.

### 8.4 Code boundaries

[docs/ARCHITECTURE.md](../ARCHITECTURE.md) maps the current modules. Keep server code free of browser/XR globals and avoid importing rendering code into pure gameplay modules.

Gameplay content is defined in separate, typed catalogs that can grow independently: **maps**, **aircraft** (airframe, flight model and seats), **weapon systems** (mounted on aircraft stations), and **missions** (map, objective, spawns, targets and requirements). Almost any aircraft should be able to fly almost any mission. A mission states what it needs, such as a gunner station or a bomb mount, rather than listing aircraft. Expect more maps, aircraft, seat types and weapons over time.

## 9. Rendering and performance

- Build a simple low-poly island/airfield with a visible horizon, enough landmarks to navigate, stylized trees/buildings/roads, and readable target geometry. Training islands stay small. Theater maps are larger, around 14 × 10 km, and are drawn as terrain tiles whose detail drops with distance, out to the map edge, without fog. One shared, deterministic height function defines the ground for both the server (collision and line of sight) and the client (drawing). Avoid photorealism, external maps and complex shaders.
- Use procedural meshes or appropriately licensed simple assets, with consistent attribution. No dependence on a paid asset store or network-hosted assets at runtime.
- Reuse meshes/materials and use instancing/pooling where profiling shows a benefit. Limit real-time shadows, expensive transparencies, particles, postprocessing, draw calls and garbage allocation in per-frame loops.
- Set a nominal Quest 2 target of smooth 72 Hz operation where supported; use measured frame time, not a desktop FPS estimate, to assess. Add quality controls and adjust the environment/effects as needed. Quest 3 improvements are secondary to Quest 2 usability.
- Early diagnostics: client FPS/frame timing, server simulation tick, RTT, player count, room/seat state, and current input state, with a debug toggle. Do not clutter normal gameplay.
- VR cameras are attached to crew-station anchors under aircraft transforms; the XR tracking rig remains correctly composed with local head pose. Avoid implementing head pose in the aircraft flight model.

## 10. Cross-phase quality requirements

Every phase must preserve previously working functionality. Automated checks should include relevant pure simulation tests, server ownership tests, multi-client integration tests and at least a browser smoke test. Use the XR emulator to verify physical interactions and camera behavior when available. Manual headset testing is separately tracked.

Pay particular attention to the following regressions:

- Two players cannot control the same exclusive station.
- One player's look direction never changes another player's camera or aircraft heading.
- The pilot and gunner can act simultaneously without input interference.
- Both clients see the same aircraft, damage, destroyed targets, mission completion and scores.
- Loss of focus, controller tracking or network connection never causes sustained unwanted input or firing.
- Desktop and VR players can join the same room with identical gameplay state.
- Client refresh, rejoin, reset and seat reassignment do not create duplicate aircraft or orphan entities.
- Tests and build succeed from a clean checkout using documented commands.

---

# Part III — Incremental delivery plan

Phases 1–6 met their acceptance criteria in desktop browsers and the IWSDK headset emulator; the [status history](implementation-status-2026-11-27.md) has the evidence. Physical Quest checks are tracked in [IMPLEMENTATION_STATUS.md](../../IMPLEMENTATION_STATUS.md).

## Phase 1 — Multiplayer flight and tactile controls foundation

**Goal:** Two players can join the same private world, physically fly simple aircraft using virtual controls, and occupy independent stations on a shared aircraft. Demonstrate that fixed-wing and rotary-wing models work with the same core architecture. No combat yet.

This is the most important architectural phase. Keep the environment, UI, flight physics and shared station deliberately minimal. A playable two-player flight prototype is the deliverable, not a complete game engine.

### 1A. Scaffold and connectivity

- Initialize the IWSDK project and agent/emulator tooling. Establish desktop and immersive XR entry, type checking, build, and tests.
- Build a minimal LAN-capable authoritative server, typed protocol, and two-player room join flow. Establish the HTTPS/WSS path or document the precise remaining certificate/device blocker.
- Render a simple ground plane/island, horizon, a few landmarks, and basic procedural aircraft.
- Create a room lobby with three test layouts: separate fixed-wing aircraft; one shared fixed-wing aircraft with pilot and observer/test-gunner seats; and a basic rotary-wing test aircraft layout. Minimal menu UI is enough.

### 1B. Flight simulation and station ownership

- Implement the common flight-state/model interface, fixed simulation timestep, simple fixed-wing flight and default fly-by-wire-style stabilization.
- Implement a rudimentary helicopter model capable of simple hover, climb/descent, yaw, and directional translation. Use primitive visual geometry. No advanced handling, animation, or physical realism.
- Define aircraft and seat configuration with different local transforms, camera anchors, allowed input, and pilot/observer or test-gunner permissions.
- Synchronize aircraft state and interpolate remote movement. Implement basic reset, stale-input handling, disconnect, and rejoin. Keep spawning simple (e.g., airborne at a comfortable altitude); runway takeoff and landing refinement is later.

### 1C. Physical VR controls and desktop fallback

- Build a functional, visible, grabbable stick and throttle (cyclic/collective for the rotary-wing proof) using tracked controllers. Include a recenter/reset control and a basic assist indicator.
- Build a test gunner/observer station with its own tracked aiming grip or pointer and visible aim marker; no firing or damage. Synchronize its aim to a dummy mount so independent station control is proven.
- Provide desktop keyboard/mouse flying and aiming plus common gamepad support if available. Keep the logical input actions shared between desktop and XR.
- Provide minimal comfort settings, camera independence, and release/loss-of-input safety. Record the chosen mappings in README.

### Acceptance criteria — Phase 1

- [x] A documented command starts the game/server; two independent browser clients can join the same private room, with a clear URL and HTTPS/WSS instructions for headsets.
- [x] In separate aircraft, both clients can fly simultaneously, see each other's moving aircraft, and reset without affecting the other's controls.
- [x] In a shared aircraft, the pilot can maneuver while the second player independently looks around and operates a dummy aiming control. Both see the same single aircraft transform; the gunner cannot commandeer flight.
- [x] A basic rotary-wing test aircraft can hover, change altitude, yaw, and translate using the same room/seat system; its flight model is separate from fixed-wing logic.
- [x] Grabbing/releasing a virtual flight stick and moving a throttle visibly affect the proper commands in the XR emulator (and on real hardware if available). Releasing the stick neutralizes transient axes; releasing the throttle retains its setting.
- [x] Head movement is independent of the aircraft and other player's camera. Desktop and immersive clients use the same game protocol; emulator integration or real mixed-mode play is exercised where feasible.
- [x] Duplicate seat claims are rejected; disconnect/rejoin and reset do not leave stuck input or duplicate entities.
- [x] Automated flight-model and seat/room tests plus a two-client smoke/integration test pass. Production build succeeds.
- [x] Quest 2/3 test instructions are documented; any untested real-device items are explicitly listed.

**Out of scope:** Actual weapons, damage, AI enemies, missions, progression, detailed art, full helicopter handling, native publishing, Internet matchmaking, and sophisticated client prediction. Do not implement later-phase stubs unless necessary for a working foundation (e.g., the dummy aiming station is intentional).

**Stop point:** A two-person flight sandbox that is worth testing for VR comfort and input feel. Human playtest before adding combat.

## Phase 2 — Strike Squadron: two aircraft, first combat

**Depends on:** Phase 1 accepted.

**Goal:** First genuinely game-like experience: two independently piloted aircraft attacking shared ground targets.

- Add data-driven weapon mounts, pilot-controlled fixed guns, and simple arcade bomb release, all driven by logical actions and tactile cockpit controls.
- Add shared target health, destructible vehicles/props, authoritative hit/damage events, and team score. Make effects, sound, and hit confirmation satisfying without expensive rendering.
- Add a small ground-attack training range with stationary targets and a short cooperative strike mission. Add simple moving targets only if stationary gameplay is working well.
- Add ammo/cooldown indicators, clear targets, optional aim assistance, quick aircraft/mission restart, and unlimited-ammo free play.
- Improve handling and cockpit ergonomics based on Phase 1 playtesting, not detailed simulation.

### Acceptance criteria

- [x] Two pilots in one room can fly and use guns/bombs simultaneously against the same targets.
- [x] Both clients see consistent target damage, destruction, hit feedback, shared score, and objective completion; duplicate network events do not award double score.
- [x] A short strike mission can be completed and restarted; free play is available without a mission.
- [x] Firing works naturally while grabbing the VR flight stick and in desktop mode; focus loss/disconnect stops firing.
- [x] Phase 1 acceptance remains intact, automated combat/state tests pass, and a performance baseline is recorded.

**Out of scope:** Functional shared crew weapons, guided weapons, defensive aerial AI, advanced helicopter model, persistent progression.

## Phase 3 — Attack Crew: shared aircraft and guided game weapons

**Depends on:** Phase 2 accepted.

**Goal:** Validate the most important cooperative fantasy with a simple fixed-wing two-seat attack aircraft before investing in helicopter refinement.

- Upgrade the test-gunner seat into a real independent weapons station. Add a movable nose or belly turret, a physical aiming control, simple weapon selector and readable targeting display.
- Retain pilot fixed forward guns and optionally pilot bombs. Allow pilot and gunner weapons to be operated simultaneously and independently; define mount ownership explicitly.
- Add simplified designation of fictional game targets, designation feedback shared between players, game-guided projectiles, and a glide-bomb variant. Use intentionally abstract game behavior, not realistic weapon guidance or ballistic targeting.
- Add a simple assisted flight mode or route hold suitable for shared-aircraft sessions, and an explicit safe behavior when the pilot disconnects.
- Build a crew training mission with marked targets, separate roles and shared objectives. Allow seat selection and swapping at safe points so each player can try both roles.
- Keep the gunner station compatible with the later helicopter and gunship variants.

The bulwark station uses a powered glazed nose with a steady gunner seat and a reusable two-handle yoke. Physical Quest comfort, reach and stereo glazing checks are pending. A wider medium-aircraft variant follows those checks. [Nose station implementation and evidence](ww2-nose-gunner-implementation.md)

### Acceptance criteria

- [x] One player pilots and fires fixed forward guns while another aims and fires an independent turret on the same aircraft; no authority or control conflict.
- [x] The gunner can select/designate a game target and release a guided projectile or glide bomb while the pilot continues maneuvering. Both clients see shared designation and consistent outcomes.
- [x] Tactile target selection and weapon controls work in XR and are mapped to desktop inputs. A mixed-platform session is playable in either role assignment.
- [x] Shared aircraft reset, safe seat swapping, and pilot/gunner disconnect are handled without duplicate entities or unwanted fire.
- [x] Both separate-aircraft and crewed-aircraft missions remain playable; network authorization tests cover unauthorized station commands.

**Out of scope:** Detailed flight sensors, real-world weapon procedures, advanced helicopter dynamics, multiple defensive turret stations, progression.

## Phase 4 — Flying Fortress: side-facing gunship

**Depends on:** Phase 3 accepted.

**Goal:** Introduce a meaningfully different cooperative experience using the existing aircraft, crew, and turret architecture.

- Add a large, forgiving side-firing aircraft archetype and side-facing weapons station; support at least two distinct arcade weapon choices with different feedback/cooldowns.
- Add pilot route/orbit assistance as a game convenience, with easy override. Gunner can aim independently within the configured side-facing view.
- Add simple ground convoy AI, friendly convoy protection, and moving-target missions. Reuse existing ground target and objective systems.
- Keep the pilot engaged through positioning, navigation, mission choices, optional secondary tasks, and aircraft safety. Avoid turning the pilot into an idle spectator.
- Tune the station camera, aiming comfort, and field of view for side-facing play. If using a camera display, allow a stable cockpit reference rather than forced camera motion.

### Acceptance criteria

- [x] A shared gunship can complete a cooperative ground-target or convoy-protection mission.
- [x] The gunner can switch weapons and independently aim side-facing guns while the pilot flies or enables/disables route assistance.
- [x] Moving enemies and friendly convoy progress are identical on both clients; success/failure and scoring are shared.
- [x] The new aircraft is implemented using reusable flight/station/mount definitions, not a separate networking or mission engine.

## Phase 5 — Bomber Defense: defensive turrets and aerial enemies

**Depends on:** Phase 3 accepted; Phase 4 normally completed first.

**Goal:** Provide a defensive shooting experience rather than another ground-attack variant.

- Add a WWII-inspired bomber archetype, a simple payload objective, and a defensive belly or rear turret. Add a second defensive station if the first is fun and stable.
- Implement simple authoritative enemy aircraft/drone AI with readable movement and waves, configurable difficulty, arcade projectiles and damage to the player's aircraft.
- Add turret switching via an accessible virtual control and comfortable fade/recenter if necessary. Enforce seat permissions and prevent conflicting commands.
- Create a short bombing-and-survival mission: fly checkpoints, defend the aircraft, complete the objective, and reach an exit or return point. Add an optional endless defense mode.
- Give the pilot meaningful navigation and flight tasks while the gunner defends. Provide forgiving respawn and adjustable enemy intensity.

### Acceptance criteria

- [x] Pilot and gunner can complete a shared bomber mission with AI opponents attacking the aircraft.
- [x] The gunner can track and shoot aerial game targets; damage to the shared aircraft is consistent on both clients.
- [x] Any implemented turret switching is safe, responsive, and preserves independent camera tracking and seat ownership.
- [x] Mission survival, failure, success, and retry behave correctly. Earlier ground-attack modes remain functional.

## Phase 6 — Helicopter handling and attack-helicopter experience

**Depends on:** Phases 1 and 3 accepted; recommended after the initial fixed-wing variants.

**Goal:** Turn the early rotary-wing proof into an enjoyable attack helicopter with independent pilot and weapons officer roles.

- Refine the rotary-wing flight model for intuitive acceleration, hover, yaw, climb/descent, transition to forward flight, and low-speed control. Keep it arcade-friendly.
- Refine tactile cyclic/collective controls, accessible yaw, optional stabilization, assisted hover, altitude hold and easy recovery. Keep more demanding control options optional.
- Add a recognizable procedural helicopter cockpit/exterior and animated rotor if performant. Use the previously implemented crewed weapons system: pilot fixed guns, gunner independent turret and guided game weapons.
- Add a short helicopter-appropriate ground-target mission with low-speed positioning and optional hover assistance. Reuse the existing targets and objective infrastructure.
- Tune comfort and responsiveness specifically for rotary-wing flight. Do not introduce expensive real-world dynamics or separate multiplayer code.

### Acceptance criteria

- [x] Two players can complete a shared helicopter ground-attack mission: pilot flies and operates fixed weapons, gunner operates independent aiming/designation/weapons.
- [x] A new pilot can hover, translate, turn, climb and recover using the assisted tactile controls without needing a flight manual.
- [x] The helicopter can use the same room, seat, mission, damage, and weapon systems as other aircraft; no duplicated game engine.
- [x] Flight-model tests verify bounded, stable response and safe neutral-input behavior across resets and reconnects.
- [x] Existing fixed-wing modes still work; real-headset comfort and performance checks are documented or marked pending.

## Phase 7 — Mission framework, progression and replayability

**Depends on:** Earlier flagship experiences accepted.

**Status: in progress.** Done: saved per-player credits and unlocks, a scored starter sortie with a personal debrief, listed games, the in-headset lobby, and Assisted Crew (an autopilot for an empty pilot seat). Next: separate catalogs for maps, aircraft, weapons and missions; rooms that move through briefing, flight and debrief so a crew can change missions without leaving; then a second, larger map, more aircraft and new objectives. The detailed design and delivery gates are in [docs/phase-7-plan.md](phase-7-plan.md).

**Goal:** Turn the set of prototypes into a cohesive game with reasons to replay.

- Generalize the working mission logic into simple reusable mission definitions with objectives, waves, spawn rules, and shared completion/failure conditions. Phase 9 adds scripted theater missions on a shared runtime (see §6).
- Add a mission/aircraft/seat selection menu, difficulty settings, short tutorials and clear controls reference in both XR and desktop.
- Add saved personal credits, a small upgrade list, and unlockable aircraft, weapons or missions. Point players toward Arcade. Keep Sandbox practice available for testing; it may be removed once Arcade covers practice, because it bypasses progression.
- Add basic resupply/repair, return-to-base or mission transition mechanics if they improve pacing. Implement takeoff and landing challenges if desired and practical.
- Add optional simple AI for unoccupied seats or autopilot so a single player can practice gunnery or flight; reuse the same station commands and simulation.
- Tune mission pacing, target readability, aim assistance and accessibility from actual playtesting. Prioritize fun over feature count.

### Acceptance criteria

- [ ] Two players can choose different missions, change aircraft/roles, earn team rewards, and replay without restarting the server.
- [x] Progress is saved per player, cannot be double-awarded, and survives a server restart.
- [ ] Training/free play, solo assisted practice and the four flagship modes work under the same session architecture.
- [ ] New players can discover flight and weapon controls in-game without consulting a large external manual.

## Phase 8 — Polish, deployment and optional experiments

**Depends on:** Playable game from earlier phases.

**Goal:** Improve the actual play experience and simplify repeated distribution rather than adding complexity indiscriminately.

**Status: deployment and polish tasks done, device checks remaining.** The production build deploys to GitHub Pages from `main`, and the room service runs on Cloudflare Workers Free. Headset timing reports reach Workers Logs. The [Phase 8 plan](phase-8-plan.md) delivered seat interiors, auto-lock, console controls with a crew screen, the flown glide bomb and crewmate figures. Physical-device profiling and the extended test pass below are still open; see [IMPLEMENTATION_STATUS.md](../../IMPLEMENTATION_STATUS.md).

- Profile and optimize on physical Quest 2 and Quest 3. Reduce unnecessary scene complexity, effects and allocations. Tune settings with measured data.
- Polish cockpit ergonomics, controller feedback, readable indicators, sound, effects, art consistency, crash/restart transitions, and network resilience.
- Add a production build/start script and optional GitHub Actions static deployment; document backend hosting separately. Keep the private LAN workflow simple and supported.
- Consider remote avatar hands, hand tracking, full touchscreen play, additional stations, expanded aircraft, mission editor, and broader multiplayer only if the existing experience justifies them. These are optional backlog items, not completion gates.
- Test clean install/start, two real headsets, mixed VR/desktop, two desktop clients, reconnect, role changes, all mission types, and extended sessions. Document any unresolved limitations.

### Acceptance criteria

- [x] The supported deployment path is repeatable using documented commands; both headsets can load the game from a secure URL when hardware and certificates are available.
- [ ] A meaningful real-device performance/comfort report exists for the intended targets, or each unavailable hardware test is clearly identified.
- [ ] All flagship experiences and regression tests pass; known limitations and future work are clearly documented.

---

## Phase 9 — The theater

**Depends on:** The mission tree and Phase 8 polish.

**Status: planned.** The design, the owner decisions and the task briefs are in the [Phase 9 plan](phase-9-plan.md).

**Goal:** Grow from island exercises to longer missions on a large map, where the terrain shapes how the crew fights.

- Make terrain and obstacles solid and shared by the server and client. Shots, locks and AA fire need a clear line of sight.
- Add a mission runtime for scripted missions with sites, moving groups, stages, and primary and secondary objectives.
- Build one large theater map with valleys, a canyon, a town, rock pillars, airfields and a forward helipad.
- Add aircraft health, AA guns and a respawn rule. Let helicopters land, and let aircraft land to rearm and repair.
- Add a moving map on a cockpit screen, with waypoints.
- Write theater missions: strike, valley run, close air support, search, convoy escort, interdiction, intercept and supply run.
- Rework the existing convoy escort so its attackers start far away.
- Then interview the owner to rework progression.

### Acceptance criteria

- [ ] Terrain and obstacles stop aircraft, rounds, bombs and locks on every map, and the training missions still work.
- [ ] Two players can fly a 10 to 20 minute theater mission together: navigating by the cockpit map, landing to rearm and repair, recovering from a loss, and completing it for rewards.
- [ ] Convoy escort attackers can be destroyed before they reach attack range.
- [ ] The theater runs within the Outer Island frame budget in emulation, and a physical-headset check is listed.
- [ ] The room server stays within Cloudflare Workers Free limits with 80 mission units, measured.

## Phase ordering rationale and gates

| Phase | First playable result | Key risk retired | Status |
| --- | --- | --- | --- |
| 1 | Two-player flight sandbox, including shared seat and basic helicopter proof | WebXR input, LAN deployment, seat ownership, simulation abstractions | Done |
| 2 | Two-player ground-attack game | Shared combat, targeting feedback and mission state | Done |
| 3 | Pilot + weapons officer on one aircraft | Simultaneous crew controls and designation/weapon ownership | Done |
| 4 | Side-firing gunship (shipped as the Portside Gunship) | Different crew geometry and meaningful pilot/gunner cooperation | Done |
| 5 | Defensive bomber | Enemy aircraft AI, survival and defensive turret play | Done |
| 6 | Refined attack helicopter | Rotary-wing flight feel and tactile control tuning | Done |
| 7 | Replayable game | Mission pacing, progression, role flexibility | In progress |
| 8 | Reliable, polished distribution | Actual device performance, comfort and deployment robustness | Deployment and polish done; device checks open |
| 9 | Long missions on a large map | Terrain cover, scale, resupply and navigation within free hosting | Planned |

Phases 4–6 can be reprioritized after Phase 3 based on playtest results. The suggested order deliberately reuses fixed-wing flight for early crew experiments, develops combat before AI air combat, and postpones sophisticated helicopter tuning without postponing the helicopter architecture. If Phase 1 physical controls or networking are not enjoyable/reliable, fix them before moving on. If a later experience is not fun, improve or cut it rather than mechanically implementing every feature in this plan.

## Explicit non-goals

Photorealistic simulation; realistic combat tactics, real-world weapon systems or weapon guidance; avionics replicas; accurate aircraft aerodynamics; detailed fuel or engine modeling; realistic startup procedures; a seamless open world or free-roam mode (large per-mission maps are in Phase 9); radar and stealth mechanics; dogfighting AI fighters, weather, night and carrier operations (candidates for later phases); MMO architecture; public matchmaking; account systems; paid services; native APK packaging; external asset pipelines; and production-scale infrastructure.

The success criterion is a small game two people genuinely enjoy playing together, with satisfying physical controls and a variety of cooperative flying and shooting experiences. Keep every phase pointed toward that outcome.

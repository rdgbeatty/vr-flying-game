# Phase 8 polish plan — Cockpits, crews and weapons

> Archived Phase 8 delivery plan. See the [headset checklist](../../IMPLEMENTATION_STATUS.md#open-physical-headset-checks) for open verification.

**Phase 8 design.** Polish makes each seat feel like a place inside an aircraft. The controls are built into the airframe, and every gunner weapon has a clear way to use it. This plan records the owner decisions from the 28 November 2026 planning session and splits the work into tasks that one agent, Claude or Codex, can each finish and verify. [Phase 8 brief](PLAN.md#phase-8--polish-deployment-and-optional-experiments)

## Status

| Task | Item | Wave | ADR | Status |
| --- | --- | --- | --- | --- |
| [8.1 Rename the Tandem to the Bulwark](#81-rename-the-tandem-to-the-bulwark) | 7 | 1 | — | Done |
| [8.2 Auto-lock replaces Mark](#82-auto-lock-replaces-mark) | 3 | 1 | 24 | Done |
| [8.3 Airframes you can see from the seat](#83-airframes-you-can-see-from-the-seat) | 1, 2 | 1 | [25](../adr/25-airframes-from-the-seat.md) | Done |
| [8.4 Control panels and the crew screen](#84-control-panels-and-the-crew-screen) | 5 | 2 | [29](../adr/29-control-panels.md) | Done |
| [8.5 Flown glide bomb](#85-flown-glide-bomb) | 4 | 2 | [27](../adr/27-flown-glide-bomb.md) | Done |
| [8.6 Crewmate figures](#86-crewmate-figures) | 6 | 3 | [28](../adr/28-crewmate-figures.md) | Done |
| Gunner comfort toggles | 8 | — | [22](../adr/22-ride-the-turret.md) | Done in `6b38a83`; headset check open. On the crew screen's Comfort page since 8.4. |

Tasks in a wave can run in parallel. A later wave starts after the tasks it depends on are merged to `main`. The ADR numbers are reserved so that parallel branches do not collide.

## Owner decisions

1. **Show the aircraft around each seat.** Every seat shows enough of the aircraft that the player can tell they are inside one, without blocking their view. Looking behind the Portside gunner must not show only open sky.
2. **Fix the Portside gun.** The gun sits where it looks right from the gunner's seat, and shots leave its drawn barrels.
3. **Remove the Mark button and lock on automatically.** With a guided weapon selected, the target nearest the sight is locked automatically, with a lock box and a tone. The trigger launches. A/X cycles weapons. Do not add more large round buttons. Lock-on weapons added later use the same interaction.
4. **Let the gunner fly the Glide bomb.** After launch, the gunner hops into the fly-by-wire bomb and steers it to the target. In VR the view rides the bomb by default. A comfort setting shows the bomb's view on a cockpit monitor instead, with the gunner staying in their seat.
5. **Build the controls into the aircraft.** Replace the round buttons that stick out with controls that look like part of a control panel. Flight assist, comfort options, mission reset and similar choices go on a menu screen built into the aircraft, outside the main forward view.
6. **Show the other crew member.** Show the crewmate as a seated figure whose head and hands follow that player's headset and controllers. This applies in the Kestrel, the Bulwark and the Portside Gunship. The Lantern ball turret is sealed off from the pilot and is excluded.
7. **Rename the Tandem trainer to the Bulwark.** It is a twin-engine attack aircraft with a nose ball gun, not a trainer. Rename the internal id to `bulwark` as well. Saved unlocks and profiles may break or be wiped, including in the deployed version, because this is a development build.
8. **Make riding the turret and levelling the horizon comfort toggles.** Done: [ADR 22](../adr/22-ride-the-turret.md).

## Rules for every task

- Read `AGENTS.md`, `docs/ARCHITECTURE.md` and the task brief below. Read other docs only as the brief needs them.
- Work on the task's own branch, `p8/<task>`, in its own worktree. Commit there. **Do not push, merge to `main` or deploy.** The integrator does that during the [handoff](#integration-and-handoff).
- Write the task's ADR in `docs/adr/` using its reserved number. Label decisions as **Owner decision** (quoting this plan) or **AI decision**. Record verification results in the ADR or commit message.
- Run `npm run typecheck` and `npm test` before committing. Run the browser regression and IWER screenshots on the task's own ports, listed below, and stop every server you start before finishing.
- Add each check that needs a physical headset to `IMPLEMENTATION_STATUS.md` under *Open physical-headset checks*.
- When a task changes how the server reads a message or what a snapshot contains, increase `PROTOCOL_VERSION` in `src/shared/protocol.ts` and say so in the commit message, so the integrator knows to deploy the Worker.
- Keep per-frame code allocation-free. Share geometries and materials across meshes. Report draw calls before and after any task that adds models (`renderer.info.render.calls` from the seat).

## 8.1 Rename the Tandem to the Bulwark

**Scope.** The `tandem` aircraft becomes the **Bulwark**: both its displayed name and its internal id `bulwark`. Rename the id everywhere it appears:
- the aircraft catalog, liveries and asset ids such as `tandemPlane` → `bulwarkPlane`
- progression unlocks, the sortie id (`tandem` → `bulwark`) and the mission catalog and plans
- scene assets, client text and tests

Code identifiers follow the new name. The sortie label becomes "Bulwark crew sortie". Update `README.md`, `docs/guides/` and `docs/phase-7-plan.md`. Leave ADRs and `docs/archive/` as history.

**Owner decision.** Saved unlocks and profiles may break or be wiped, locally and in the deployed Worker. This is a development build. No migration is needed. A stored profile that still lists `tandem` must load without errors: the unknown id is dropped, or the profile resets.

**Done when.** `grep -rn -i tandem src tests cloudflare index.html` finds no matches. Typecheck, Node tests and the browser regression pass. A test shows that a profile containing the old `tandem` id loads without throwing.

**Deploy.** Archetype and sortie ids travel in messages and profiles, so increase `PROTOCOL_VERSION` and deploy the Worker.

## 8.2 Auto-lock replaces Mark

**Today.** `MARK` calls `Strike.mark`, which designates the live target nearest the aim ray (`markTarget` in `src/server/strike.ts`). The guided weapons, Pulse and Glide bomb, fly to the designation and refuse to launch without one. The turret and Burst cannon ignore it. Every gunner sees MARK and WEAPON buttons, A/X marks, and gamepad button 1 marks.

**Owner decision.** Owner decision 3.

**Proposed AI decisions.**
- While a guided weapon is selected, the server updates `crew.designation` each tick to the live target nearest the aim ray within an acquisition cone of about 8°. A held lock persists until the target leaves a cone of about 12° or is destroyed. The difference between the two cones prevents flicker. While the turret or Burst cannon is selected, the designation is cleared.
- The client draws a lock box from the snapshot's `designation` in the scope, the sight and the world, and plays a short tone when it changes. Launching with no lock spends nothing and shows **No lock**.
- `mark` leaves `crewActions`, the protocol, the switches, the layout, the desktop panel and the key bindings. A/X and gamepad button 1 send `cycle`. The WEAPON button goes away, and the selected weapon appears as a readout on the gunner's displays. The Bulwark gunner lesson ([ADR 19](../adr/19-tandem-gunner-lesson.md)) and the control guide describe the new flow.
- Lock-on behaviour is a property of the weapon (`kind: 'guided'` in `src/shared/weapons.ts`), so a later pilot missile can reuse it.

**Files.** `src/shared/weapons.ts`, `src/shared/protocol.ts`, `src/server/room.ts`, `src/server/strike.ts`, `src/client/input.ts`, `cockpit-actions.ts`, `cockpit-layout.ts`, `cockpit.ts`, `flight-panel.ts`, `flight-text.ts`, `strike-panel.ts`, `strike-view.ts`, `gunner-scope.ts`, `index.html` and `docs/guides/controls.md`. Tests are in `tests/crew.test.ts`, `tests/client.test.ts` and `tests/browser.ts`.

**Done when.** Server tests show that selecting Pulse with the aim on a target locks it within a few ticks. They also show that moving outside the release cone drops the lock, that launching with no lock spends no ammunition, and that a `mark` action is rejected. No gunner switch is labelled MARK or WEAPON. The browser regression passes.

**Deploy.** Protocol change: increase `PROTOCOL_VERSION` and deploy the Worker during the handoff.

## 8.3 Airframes you can see from the seat

**Today.** `AircraftView.showExterior` hides the player's own exterior unless they ride the Lantern ball. Every fixed-wing pilot gets the same `Trainer cockpit shell`. The gunner stations in `gunner-stations.scene-asset.ts` are a console and a few frame bars. Both Portside eyes are outside the fuselage ellipsoid (scale `[1.55, 1.28, 6.9]`): the gunner eye `[-0.92, 1.18, 0.45]` scores 1.21 and the pilot eye scores 1.15, where anything over 1 is outside. The Portside gun pivot `[-1.38, 0.35, 0.45]` is 0.83 m below and 0.46 m outboard of the gunner's eye, and no gun is visible from the seat.

**Owner decisions.** Owner decisions 1 and 2, and leave room for 6.

**Proposed AI decisions.**
- From the seat, draw the player's own exterior. Hide the exterior pieces that would enclose the eye, which are named shell parts such as the fuselage and canopy. Wings, nacelles, propellers and the tail stay visible. Add one interior kit for each airframe as a parentless `Object3D` prototype in `src/scene-assets/`, registered in `src/assets.ts`. A kit contains canopy frames, a seat back and headrest, side walls and the floor. In the Portside Gunship it also contains the cargo cabin behind the gunner, open forward to the cockpit.
- **Clear forward view.** Around each seat's facing, nothing opaque sits within ±50° horizontally or between 12° below and 35° above the line of sight, except canopy frames up to 4 cm wide at arm's length. Cues that show the airframe go to the sides, below and behind.
- Move each seat eye inside its airframe. Add a Node test that checks every station eye against the cabin volume of its airframe, so later model changes cannot push a seat outside the hull again.
- **The Portside gun.** Replace the low remote turret with a gun on a window mount below eye level, with its barrels in view. `aimMount.position` becomes the mount's pivot, and `muzzle` and `muzzleOffset` match the drawn barrels. One set of numbers in `src/shared/aircraft.ts` places the model and is used by the server for the shot origin and by the client for the tracers. Add a test that the drawn barrel tips match the server muzzle within 5 cm. Keep the sensor scope.
- Leave clear sightlines and seat space between crew stations in the Kestrel, the Bulwark and the Portside Gunship for task 8.6.

**Files.** `src/scene-assets/*`, `src/assets.ts`, `src/client/visuals.ts`, `src/client/cockpit.ts`, `src/shared/aircraft.ts`, and tests.

**Done when.** IWER runtime screenshots taken from every seat, with the pilot of each airframe and every gunner station, show the view forward, left, right, behind and down. Save them in `docs/cockpit-evidence/` and link them from the ADR. The eye and muzzle tests pass. Draw calls are reported. The browser regression passes.

**Deploy.** The shot origin moves, so deploy the Worker. Change the protocol version only if message meanings change.

## 8.4 Control panels and the crew screen

**Depends on** 8.2, because it settles which switches exist, and 8.3, which provides the consoles to build into.

**Owner decision.** Owner decision 5. The owner offered two places for the screen: low on the left or right side, or behind the pilot.

**Proposed AI decisions.**
- **Two tiers.** Frequent in-flight actions map to controller buttons first. Each also gets a small flush control modelled into a console: a toggle switch, a guarded switch for the bomb, or a pushbutton with a placard. The controls stay flush rather than protruding, and highlight on hover. Pilot primary controls are ASSIST, HOLD and BOMB. The Portside gunner's primary control is ZOOM.
- **One crew screen per seat** for everything else. It replaces the lap tablet. Pages:
  - **Mission:** Retry, which needs a press-and-hold to confirm, plus Return to lobby and Switch seat.
  - **Comfort:** Ride the turret, Level horizon, Seat height, Center view, Reach, Sensitivity, Stick on left and Large HUD.
  - **Help:** the gunner lesson.
  - **Performance:** the timing readout.

  It reuses the tile renderer and touch input from the VR lobby (`lobby/lobby-menu.ts` and `immersive-menu.ts`), so fingertip touch, the thumbstick, A and B behave the same as in the lobby. The desktop flight panel reads the same menu model.
- **Placement.** The screen goes low on the left console, angled toward the eye, outside the clear forward view from 8.3. It moves to the right with **Stick on left**. It does not go behind the pilot, because a seated player cannot comfortably turn 180° and controllers lose tracking behind the head. On the ball turret, the screen rides with the seat.
- After this task, no round button cap remains in any cockpit.

**Files.** `src/client/cockpit.ts`, `cockpit-layout.ts`, `cockpit-actions.ts`, `input.ts`, `immersive-menu.ts`, `lobby/lobby-menu.ts` (or a new pure `cockpit-menu.ts` beside it), `flight-panel.ts`, `settings.ts`, `src/scene-assets/cockpit.scene-asset.ts` and the interior kits from 8.3. Tests are in `tests/client.test.ts`.

**Done when.** Menu-model tests cover each page for the pilot, gunner, host and guest seats. IWER screenshots show the screen and switches from each seat, and that the screen is outside the forward view. The reach and legibility checks are added to `IMPLEMENTATION_STATUS.md`. The browser regression passes.

**Deploy.** Client only, unless message meanings change.

## 8.5 Flown glide bomb

**Depends on** 8.2.

**Owner decision.** Owner decision 4.

**Proposed AI decisions.**
- **Flight.** The server simulates the flown bomb as a deterministic body in `src/server/strike.ts`. It launches from the mount along the aim and flies at a constant speed of about 60 m/s, never climbing. While it is flying, the gunner's aim command steers it as yaw and pitch rates, with turns limited to about 25°/s and no roll.
- **End of flight.** It explodes on the ground or on a target, with splash damage at about the arcade-bomb radius. If it is still flying after about 20 s, it destroys itself. B/Y releases control and detonates it.
- Each gunner flies one bomb at a time, and the turret is quiet while they fly. The aircraft keeps flying under its pilot or under Assisted Crew.
- The auto-lock box from 8.2 is drawn in the bomb's view as a cue. It does not steer the bomb. The Pulse remains a lock-and-launch weapon.
- **Ride view, the default.** The camera rides the bomb's nose with a level horizon and no roll. A vignette scales with turn rate, and a fixed sight frame gives a steady reference. The view fades on entry and exit.
- **Monitor view, a comfort setting.** A render target of about 512 × 512, updated at most 30 times a second, appears on a screen at the gunner station. Measure its frame cost on the target headset before shipping it.
- Desktop uses the ride view, steered by the mouse or keys.
- Snapshots carry the bomb's pose, and clients interpolate it in the same way as aircraft.

**Files.** `src/shared/weapons.ts`, `src/shared/strike.ts`, `src/shared/protocol.ts`, `src/server/strike.ts`, `src/server/room.ts`, `src/client/player-rig.ts`, `strike-view.ts`, `input.ts`, `game.ts`, `settings.ts` and the comfort rows. Tests are in `tests/crew.test.ts`.

**Done when.**
- Server tests show that steering left lands the bomb left of an unsteered one, that it times out, that it deals splash damage, that it spends ammunition, and that the turret stays quiet in flight.
- IWER screenshots show both views.
- The frame cost of the monitor view is reported.
- The browser regression passes, including a gunner who launches and flies a bomb.

**Deploy.** Protocol change: increase `PROTOCOL_VERSION` and deploy the Worker.

## 8.6 Crewmate figures

**Depends on** 8.3. Coordinate the protocol version with 8.5 if both are open at once.

**Owner decision.** Owner decision 6.

**Proposed AI decisions.**
- **Sending poses.** Each VR client adds its head pose and tracked hand poses to its existing 30 Hz command message. The poses are seat-local and quantized.
- **Relaying them.** The server keeps the latest pose for each seat and includes it in the aircraft's snapshot. Nothing is relayed for the Lantern ball.
- **Cost.** No new messages are sent, so the request count on Workers Free does not change. Measure and report how much larger a snapshot gets.
- **The figure.** It is stylized: a helmet with a visor, a flight suit and gloves, with no face. It sits in the seat geometry from 8.3. Hands appear only while they are tracked, and the poses are interpolated.
- **Desktop and autopilot seats** get a posed figure. A gunner's head follows the aim, and a pilot's head follows the nose.
- The player's own body is not drawn.

**Files.** `src/shared/protocol.ts`, `src/server/room.ts`, `src/client/session.ts`, `input.ts` or `player-rig.ts` for the poses, a new view module for the figure, and a model in `src/scene-assets/`. Tests are in `tests/client.test.ts` and server tests.

**Done when.** A protocol test round-trips quantized poses. A server test shows that poses reach only the same aircraft. IWER screenshots show the crewmate from each eligible seat. The two-client regression passes.

**Deploy.** Protocol change: increase `PROTOCOL_VERSION`, deploy the Worker, check the public health endpoint, and run a one-room two-client check in production.

## Parallel runs and ports

Each task runs in its own worktree under `~/wt/`, on the Linux filesystem, with its own servers. Two tasks never share a port.

| Task | Worktree | Branch | Room server and preview | Vite dev |
| --- | --- | --- | --- | --- |
| 8.1 | `~/wt/p8-bulwark` | `p8/bulwark` | 8451 | 8181 |
| 8.2 | `~/wt/p8-lock` | `p8/lock` | 8452 | 8182 |
| 8.3 | `~/wt/p8-interiors` | `p8/interiors` | 8453 | 8183 |
| 8.4 | `~/wt/p8-panel` | `p8/panel` | 8454 | 8184 |
| 8.5 | `~/wt/p8-glide` | `p8/glide` | 8455 | 8185 |
| 8.6 | `~/wt/p8-crew` | `p8/crew` | 8456 | 8186 |
| Merge | main repo | `main` | 8443 | 8081 |

- **Browser regression:** `npm run build`, then `npm run preview -- --port <port>`, then `FLIGHT_TEST_URL=http://127.0.0.1:<port>/ npm run test:browser`.
- **IWSDK dev server:** the IWSDK runtime does not move off a busy port, so start each worktree's server on its own port with `FLIGHT_DEV_PORT=<port> npx @iwsdk/cli dev up` (the default is 8081). Read the URL from `npx @iwsdk/cli dev status`. Run `npx @iwsdk/cli dev down` before finishing.

## Delegating to Codex

Codex reads `AGENTS.md` natively. Start a Codex task like this:

```sh
git worktree add ~/wt/p8-lock -b p8/lock main
cd ~/wt/p8-lock && npm ci
codex exec -C ~/wt/p8-lock -s workspace-write -c sandbox_workspace_write.network_access=true \
  --add-dir /mnt/c/Users/rdbea/src/vr-flying-game/.git -o ~/wt/p8-lock.result.md \
  "Read docs/phase-8-plan.md and implement task 8.2 only."
```

The `--add-dir` flag lets Codex commit, because a worktree's git data lives in the main repo.

## Integration and handoff

**Owner decision.** When every agent in a wave has finished, Codex merges the branches into `main`, and Claude does a final review.

1. Merge the branches one at a time, in task order, into `main` in the main repo. Resolve any conflicts.
2. When more than one branch increases `PROTOCOL_VERSION`, the merged value is the version before the wave plus one. Every client and the Worker deploy together, so one increase per wave is enough.
3. After the final merge, run typecheck, `npm test`, the production build and the browser regression on ports 8443 and 8081.
4. Claude reviews the merged diff against this plan, fixes what it finds, and does the handoff: commit and push `main`, confirm the GitHub Pages deployment, deploy the Worker with Wrangler, check the public health endpoint, and run a one-room two-client check in production.
5. Remove the merged worktrees with `git worktree remove` and delete their branches.

# Implementation status history (to 2026-11-27)

Archived verification record for each phase. Current open items are in [IMPLEMENTATION_STATUS.md](../../IMPLEMENTATION_STATUS.md).

## Powered nose gunner

The tandem has a glazed nose, steady seat, working two-handle yoke, moving sight and articulated barrels. The Portside Gunship retains its scope and controls and shows the working gun. The existing room protocol still owns aim, seat permissions and projectiles. Quest 3 emulation verified independent head motion, two-hand to one-hand transition and thumbstick fallback. A second client observed concurrent pilot and gunner fire. Physical Quest comfort, optics, reach and frame timing are pending. [Implementation notes and seven views](../ww2-nose-gunner-implementation.md)

## Phase 7 · First arcade playtest

Scored play starts with a two-target training sortie. Each participating player has a saved wallet and can spend credits on Arcade payload, the Tandem trainer and its crew sortie, or the longer Second Shift. The personal debrief shows target, objective and completion rewards. Tandem guests can take either seat with their own profile. The next sortie uses a new room invite in this slice. The immersive lobby supports seats, purchases, sortie selection and room changes. Guns now fire traveling rounds that hit the body of the target. Same-room mission changes, larger maps and later aircraft remain in the [Phase 7 plan](../phase-7-plan.md). [Playtest instructions](../guides/missions.md#arcade-progression-playtest) · [Architecture decision](../adr/12-projectiles-and-immersive-lobby.md)

TypeScript, the production build, 44 automated tests and the local Worker’s two-client wallet and recovery check passed. Two separate Chromium browsers completed the starter sortie, bought on different branches, reloaded a save and joined a shared aircraft. Verify Quest 2 and Quest 3 controller ergonomics, the lobby transition and credit pacing during physical play.

## Public deployment

GitHub Actions publishes the built client to Pages at `flight.ryanbeatty.net`. The public client connects to the Cloudflare room service at `wss://flight-api.ryanbeatty.net/flight`. The Worker uses the same room and simulation code as the local Node server and emits headset timing reports to Workers Logs. [Deployment guide](../guides/deployment.md#publish-to-flightryanbeattynet) · [Architecture decision](../adr/10-cloudflare-room-server.md)

The clean production builds, 43 tests including Wrangler's local Worker, and the full two-browser LAN regression passed. The public API domain resolves and its health endpoint responds over trusted HTTPS. Two independent Chromium clients joined the same public room and took separate pilot seats. A production WebSocket test verified shared flight state and rejoining. Physical headset play and reporting remain manual checks.

## Phase 6 · Helicopter strike

The Kestrel is available in **Helicopter → Flight practice** and **Helicopter → Helicopter strike**. The flight model uses gentler cyclic response near center, smooth yaw, and a combined horizontal speed limit. Hover Hold captures position and altitude. Cyclic input releases position hold while altitude hold stays active, and collective movement releases altitude hold. In the strike, the pilot fires fixed guns and the independent gunner can aim, mark targets, and use the turret, Pulse, or Glide bomb. Both stations share the four-target objective. [Architecture decision](../adr/05-helicopter-strike.md)

| Check | Result |
| --- | --- |
| Shared strike | Two independent Chromium clients saw the same motion and hold transitions. The pilot fired fixed guns while the gunner marked and launched. Pulse and Glide destroyed marked targets, both received the same 500-point completion, and the host reset targets and reloaded both stations. |
| Immersive controls and exterior | An active Quest 3 emulator pilot pressed Hold, translated and turned at 34 m, then climbed after moving the grabbed collective to 72%. Releasing the lever kept that setting, and cockpit Reset restored the approach at 50%. The pilot fired from the grabbed cyclic with a separate desktop gunner who marked and destroyed a target. The exterior rotor turned in chase view. |
| Recovery | Automated simulation covered the combined speed limit, braking and return to a hover anchor, altitude hold while translating, stale input, disconnect, and reset after a pilot rejoined. |
| Regression | All 36 automated tests, TypeScript, the production build, and the full two-browser game test passed, including earlier flight layouts and missions. Desktop aiming also passes through the unused space beside the controls and diagnostics labels. |

On physical Quest 2 and Quest 3, verify seated reach, left-handed controls, thumbstick yaw, comfort during low-speed hover and translation, instrument readability, and frame timing. Fly the strike with two headsets and a mixed crew, then repeat after a pilot disconnects during a climb.

## Phase 5 · Bomber Defense

**Lantern Bomber → Bombing sortie** puts both players in the bomber. The pilot flies through a checkpoint, delivers one payload, and reaches the exit. The gunner defends from a single rear turret against two waves of Kite drones. The host chooses Relaxed, Standard, or Hard intensity. **Endless defense** repeats waves for score and replenishes gunner ammunition while hull damage carries over. A lost aircraft can retry in the same room. [Architecture decision](../adr/04-bomber-defense.md)

| Check | Result |
| --- | --- |
| Shared sortie | Two independent Chromium clients saw identical hull hits and drone state at the same ticks. The pilot banked, dropped the payload, and reached the exit. The gunner cleared both waves with the turret and burst cannon. Both clients received the same 850-point completion, then saw the bomber lose an undefended retry. |
| Endless defense | A two-browser room used the selected intensity and received the first wave. Simulation tests advanced into wave three, verified renewed ammunition, and kept the accumulated score. |
| Immersive controls | In an active Quest 3 emulator session, the gunner faced rearward, grabbed the aiming lever, selected Burst, and downed a drone. A separate desktop pilot delivered the payload and advanced the shared mission to the exit stage. Both saw the same 250-point score. |
| Regression | All 32 automated tests, TypeScript, the production build, and the two-browser game test passed. Desktop aim passes through flight readouts while buttons remain interactive. Route Assist reengagement clears an older manual command and still yields to fresh flight input. |

On physical Quest 2 and Quest 3, check the rear view in turns, gunner switch and grip reach, pilot payload release, hull and target readability, and frame timing during drone waves. Fly a complete sortie with two headsets and repeat with a mixed desktop and headset crew.

## Phase 4 · Portside Gunship

**Portside Gunship → Convoy escort** puts a pilot and port-facing gunner in a larger fixed-wing aircraft. Route Assist follows an authored circuit and disengages on manual flight input. The gunner independently aims and switches between a rapid-fire turret and a burst cannon. Three friendly haulers move as one convoy, and moving scouts drain its shared health when they approach. The existing room and strike state carry motion, damage, score, restart, and mission outcome. [Architecture decision](../adr/03-flying-fortress.md)

| Check | Result |
| --- | --- |
| Escort movement and outcomes | Two independent Chromium clients received identical convoy and scout positions, health, and scoring at the same ticks. They disabled all three scouts with both side weapons for a 600-point rescue, restarted, and saw the same zero-point convoy loss. |
| Pilot and gunner independence | The browser test used both weapons with Route Assist active. Manual bank input disengaged assistance, and the pilot could reengage it. Simulation tests confirmed the convoy pauses when the pilot seat is empty and route assistance advances to another leg. |
| Immersive station | In the IWSDK Quest 3 emulator, the gunner faced port. Turning the emulated head 25° changed the rendered view while aircraft and turret angles stayed fixed. In a mixed session, the gunner pressed Weapon and fired Burst with the grabbed grip. A separate desktop pilot used Route Assist and received the same 100-point hit. |
| Regression | All 28 automated tests, TypeScript, the production build, and the two-browser game test passed. The browser test also covered flight practice, Strike Squadron, free play, and Attack Crew. |

On physical Quest 2 and Quest 3, check the side-facing view through a full turn, weapon switch reach, friendly and enemy marker readability, and frame timing with moving vehicles and both firing effects. Run one escort with two headsets and repeat with a desktop pilot.

## Phase 3 · Attack Crew

**Shared plane → Crew training** puts a pilot and gunner in one tandem trainer. The pilot owns forward guns and Heading Hold. The gunner owns the nose turret, target marks, Pulse, and Glide bomb. Both share the four-robot objective. The pilot can reset the aircraft and reload both stations. The host can restart the mission. Returning to the lobby releases a seat for swapping. [Architecture decision](../adr/02-attack-crew.md)

| Check | Result |
| --- | --- |
| Independent crew controls | Two Chromium processes shared one aircraft and fired both mounts while the pilot banked and overrode Heading Hold. Both saw the same marks, Pulse and Glide hits, and the same 500-point completion snapshot. Both returned to the lobby and swapped seats. |
| Mixed platforms | An active Quest 3 emulator gunner used the aiming grip, Weapon switch, Mark switch, and grip trigger to launch Pulse. A separate desktop pilot banked, saw the shared mark and projectile, and received the 100-point hit. The gunner used Retry to restore the range. With roles reversed, an emulated pilot banked and fired the forward gun while a separate desktop gunner marked and launched Pulse. Chase view showed the nose turret at the gunner's selected angle. |
| Authority and regression | All 25 automated tests, TypeScript, and the production build passed. Room and WebSocket tests covered seat permissions, stale requests, shared reset, pilot loss, and stopping held turret fire. The two-browser regression covered earlier flight layouts, Strike Squadron, and free play. |

On physical Quest 2 and Quest 3, verify reach for the aiming grip and switches, mark and ammo readability, fire interruption during menu entry or tracking loss, and frame timing while both stations fire. Repeat the mission with two headsets and with a desktop player, swapping roles.

## Phase 2 · Strike Squadron

Separate-plane rooms offer **Strike mission** and **Free play range**. The strike has four stationary robot targets, finite ammo, and a shared 500-point objective. Free play has unlimited ammo and respawning targets. Both offer fixed forward guns, arcade bombs with a landing cue, optional gun aim assist, cockpit controls, and synchronized target health and effects. [Architecture decision](../adr/01-strike-squadron.md)

| Check | Result |
| --- | --- |
| Two independent pilots | Two Chromium processes fired guns and dropped a bomb in the same room. Both received the same target state, events, 500-point score, and completion snapshot at the same tick. |
| Completion, restart, and free play | The host restarted the strike in both clients. Both saw fresh targets and zero score. Free play displayed unlimited ammo and restored a destroyed target. Tests covered duplicate requests, score counting, and host authorization. |
| Immersive controls | In an active IWSDK Quest 3 emulator session, squeezing the stick and pulling its trigger fired with a simultaneous 0.23 roll command. Disconnecting that controller cleared gun and roll commands. Releasing grip while holding trigger also stopped fire. A cockpit Bomb press used one round, destroyed a target, and awarded 100 points. Both near target markers projected above the glare shield on approach. |
| Phase 1 regression | Twenty automated tests, TypeScript, the production build, and the two-browser game test passed. The smoke test covers all three flight layouts, including a shared-plane roll and stall, as well as the strike and free-play paths. |
| Server baseline | On the development PC (Core i9-14900KF, WSL), 20,000 measured two-pilot strike steps took 0.0007 ms at p50 and 0.0013 ms at p95, before serialization. JSON snapshots measured 2,092 bytes at p50 and 3,606 bytes at p95. Run `node --experimental-strip-types tests/strike.bench.ts` to repeat. |
| Emulated renderer baseline | One active Quest 3 emulator frame during a gun pass reported 256 draw calls and 70,392 triangles across the rendered views. Headset frame timing needs a physical-device run. |

On physical Quest 2 and Quest 3, verify stick and trigger ergonomics, reach for Bomb and Retry, target and ammo readability, and audio cues. Test two headsets and a mixed desktop/headset pair over Wi-Fi. Interrupt tracking and open the system menu during sustained fire, then check frame times while both pilots fire and effects overlap.

## Airfield ground detail

The island uses textured grass, mown bands, low grass tufts beside the runway, and scattered tree groves. Runway threshold paint and regularly spaced edge lights provide references on approach. The distant hills are visual landmarks.

Reviewed the overhead view and the cockpit during an 11 m pass in IWSDK’s Quest 3 emulator. TypeScript, the production build, 16 automated tests, and the two-browser smoke test passed. The smoke test uses 75% pixel scale to reduce contention between its two software renderers.

On Quest 2 and Quest 3, fly a low pass and a flare to check how easily the grass detail conveys height and closure rate. Check for shimmer in motion and measure headset frame times.

## Cockpit graphics pass

The cockpit uses a curved windscreen frame, a cowling ahead of the panel, beveled trim, a lined footwell, and shaped control grips. Three live instruments show speed, attitude with heading, and altitude. An illuminated strip carries mode, power, stall, and runway cues. **Larger instrument readouts** enlarges the numerical text and annunciations.

Desktop and emulated Quest 3 seated views were captured. In the active immersive session, the Assist button changed the mode indication, stick input moved both needles and the artificial horizon, and the throttle readout retained its setting after release. TypeScript, the production build, 16 automated tests, and the two-browser smoke test passed. Physical Quest readability and frame time remain to be verified.

## Phase 1 follow-up · Fixed-wing dynamics

The trainer and tandem trainer use one authoritative six-degree-of-freedom model. It integrates thrust, weight, lift, drag, and aerodynamic moments with sea-level density and still air. Assist shapes roll, pitch, and turn inputs. Direct commands control surfaces across the full attitude range. Multiplayer snapshots carry quaternion orientation and flight cues. The rotary-wing dynamics still use the original model.

| Check | Result |
| --- | --- |
| Energy and trim | Stable level spawn at 85 kt. Fixed-power pull-ups lost speed and push-overs gained speed. With idle selected and controls centered, the nose dropped and specific energy decreased. From 40 to 65 seconds after the cut, the glide averaged 66.8 kt and 9.45:1, with airspeed between 64.7 and 67.8 kt. |
| Stalls | Near-level stall at about 45 kt. The scripted accelerated stall reached about 83 kt and 3.3 g. The warning preceded the near-level stall, and unloading cleared the accelerated stall. |
| Rolls and control modes | Both 360° roll directions passed automated simulation tests. Two independent Chromium clients shared the same inverted pose and completed the full roll and stall sequence. Assist leveled the wings on release. |
| Runway | A simulated power-off approach flared, touched down, and rolled to a stop. Hard and off-runway contact requested a reset. The room test confirmed a reset affects only the aircraft that touched down hard. |
| Immersive emulation | In an active IWSDK Quest 3 session, a controller pressed the cockpit mode button to select Direct and rolled the aircraft through 360°. A separate desktop observer received that motion while aiming. Releasing the stick cleared the roll command, and the throttle retained idle after release. The desktop observer measured about 65 kt in that glide. The immersive cockpit displayed the approaching-stall and stall cues on a separate pull-up. |
| Regression and build | 16 Node tests, TypeScript, the production build, and the two-browser smoke test passed. The browser test dispatches a blur event because headless Chromium keeps both tabs focused. Server-side stale input is covered separately. |
| Server cost | The two-aircraft benchmark took about 0.004 ms at p95 over 20,000 server steps on the development PC (Core i9-14900KF, WSL). The 30 Hz server tick has a 33.3 ms budget. This measurement covers the simulation step before snapshot serialization and network work. |

The runway uses one flat contact surface, a touchdown envelope, and a straight rollout. Use reset to return to flying afterward. The neutral trim curve approximates how pitch balance changes with power and airspeed. Post-stall behavior is symmetric and tuned for a fictional trainer. **Physical Quest 2 and Quest 3 playtests remain pending**, including controller precision in a flare, comfort in Direct mode, and headset frame times.

## Phase 1 foundation

The two-player flight sandbox is implemented. The room layouts are separate fixed-wing trainers, one tandem trainer, and one shared helicopter. The latter two have a pilot and an observer with an independent dummy aiming marker. Solo practice uses the same server and room flow.

| Phase 1 criterion | Verification |
| --- | --- |
| One game/server command and a private two-player room | Built client served by the standalone server. Two independent Chromium processes joined by invite. The HTTPS and WSS path was also tested on one local port with two clients and an explicitly trusted test certificate. |
| Separate aircraft fly simultaneously, and reset is isolated | The browser smoke test flew both aircraft in opposite banks, checked motion from both connections, and reset one while the other continued turning. Separate chase-view captures showed both moving aircraft from each client. |
| One shared aircraft, independent pilot and observer | The WebSocket test compared the complete snapshot from both clients at the same tick. Desktop and mixed-mode tests exercised simultaneous piloting and aiming, independent observer look, and server rejection of observer flight and reset commands. Both mixed assignments were exercised. |
| Helicopter hovers, changes altitude, yaws, and translates | Verified by model tests and a two-browser flight with the observer on the second connection. |
| XR stick and throttle react to physical grabs and release | Active Quest 3 emulation in IWSDK IWER. Moving the held stick produced approximately −0.74 pitch and +0.83 roll. Releasing it sent zero for both axes. Moving the held throttle changed power from 46% to about 92%, and release retained the setting on both connections. Disconnecting the controller during a grab cleared the stick command. |
| Head motion is local, and desktop and immersive modes share gameplay state | With an active immersive session, the headset moved 16 cm and turned about 46° while aircraft heading and flight commands stayed unchanged. A desktop peer received the XR pilot's bank and throttle on the same aircraft while aiming. With roles reversed, the desktop pilot saw the XR observer's aiming grip and trigger pointer update the shared marker. |
| Seat exclusivity, safe disconnect, reset, and rejoin | Room and WebSocket tests covered duplicate seat claims, room capacity, stale and out-of-order input, generation checks after reset, disconnect, and reclaim. Chromium covered clearing pilot input on blur and refreshing into the same room. |
| Automated tests, type checking, and production build | Clean dependency install, seven Node tests, TypeScript, Vite build, and the two-browser test all passed. Vite emitted dependency annotation and bundle-size warnings. |
| Quest 2 and Quest 3 instructions | The README covers certificate trust, LAN DNS, WSS, Windows/WSL2, controls, and a two-headset test sequence. See hardware checks below. |

### Decisions and known limits

- Node runs the authoritative simulation at 30 Hz and publishes snapshots at about 20 Hz. The IWSDK client interpolates aircraft transforms and composes the local camera with its seat anchor. It sends logical flight and aim commands and keeps tracked head and hand poses local.
- Aircraft and station data choose the flight model, field of view for desktop look, seat anchors, role permissions, bounds, spawn settings, and dummy mount. A room keeps stable aircraft IDs through resets. Reset is a pilot action on the pilot's own aircraft.
- The stick and throttle use IWSDK's controller mapping and WebXR grip poses. The pivots apply bounded relative motion in cockpit space. The client releases grabs on tracking or focus loss. The server expires pilot commands after 300 ms, temporarily stabilizes on stale input, and parks an aircraft in place when its pilot leaves.
- Trainers spawn in the air and reset at the island safety bounds. The cockpit and island use procedural meshes. The observer station has an aiming marker.
- The SDK emulator ran from a Linux-filesystem copy because its managed browser could not register from the Windows-mounted workspace under this harness. Browser verification used Chromium. The standard desktop gamepad mapping is implemented and awaits testing with a physical controller.

### Manual hardware verification still required

- On each Quest 2 and Quest 3, confirm Quest Browser trusts the certificate, enters immersive VR from the LAN hostname, and keeps the WSS room open. Check the actual host firewall, Wi-Fi client reachability, and WSL2 forwarding if applicable.
- Verify controller grip and trigger ergonomics, full lever travel, hover and grab feedback, optional haptics, mirrored controls, and both pilot and observer roles. Cover controller sleep or tracking interruption, the Quest system menu, and leaving and re-entering immersive VR.
- Check seated reach, recenter, text readability, view stability, and comfort while climbing, banking, looking around, and resetting. Measure frame times on actual Quest hardware against the nominal 72 Hz target.
- Run two actual headsets in a room and repeat with a desktop peer, swapping pilot and observer. Exercise a network dropout and rejoin on the target Wi-Fi.

Phase 6 is the current stop point.

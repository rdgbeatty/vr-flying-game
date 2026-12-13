# Phase 10 plan — Polish

**Phase 10 design.** Phase 9 made the game big. Phase 10 makes it feel good to play. The work comes from the owner's first two-player Theater strike playtest and the progression interview. It covers how aircraft take off and roll on a runway, what the cockpit tells the crew, how pilots bomb, and how gunners pick up and use weapons. It also covers what pulls a player from mission to mission: places, aircraft, weapons, upgrades and harder versions of missions. Each task below can be picked up by a new agent session that has not seen the conversation that produced it. [Interview decision](adr/41-progression-interview.md) · [Phase 9 plan](archive/phase-9-plan.md)

## Status

| Task | Kind and agent | Depends on | ADR | Status |
| --- | --- | --- | --- | --- |
| [10.1 Run stats](#101-run-stats) | Technical · Codex | — | 56 | Live |
| [10.2 Takeoff and ground roll](#102-takeoff-and-ground-roll) | Technical · Codex | — | 57 | Live |
| [10.3 Enemy and friendly airfields in the cockpit](#103-enemy-and-friendly-airfields-in-the-cockpit) | Technical · Codex | — | 58 | Live |
| [10.4 Gun sights show "on target"](#104-gun-sights-show-on-target) | Technical · Codex | — | 59 | Live |
| [10.5 What counts at each site](#105-what-counts-at-each-site) | Technical · Codex | — | 60 | Live |
| [10.6 Line up after service](#106-line-up-after-service) | Interview, then code · Claude | 10.2 | 61 | Live |
| [10.7 Pilot bombing](#107-pilot-bombing) | Interview, then code · Claude | — | 62 | Live |
| [10.8 Gunner weapons as tools](#108-gunner-weapons-as-tools) | Interview and creative · Claude | — | 63 | 10.8.1 range readouts done; 10.8.2 Seeker live (protocol 27); 10.8.3 glide stick live (protocol 28); 10.8.4 designator live in the Bulwark, Kestrel and Portside; 10.8.5 Swift's repeater live (protocol 29) |
| [10.9 Progression and economy](#109-progression-and-economy) | Interview and creative · Claude | 10.1 playtest data, 10.8 | 64 | Open |
| [10.10 Theater mission length and pacing](#1010-theater-mission-length-and-pacing) | Interview and creative · Claude | 10.1 playtest data, 10.5 | 65 | Live (protocol 30) |
| [10.11 Mission page by place](#1011-mission-page-by-place) | Creative · Claude | — | 66 | Live |
| [10.12 Enemy airfield look](#1012-enemy-airfield-look) | Creative · Claude | — | 67 | Live |
| [10.13 Pilot-seat frame time](#1013-pilot-seat-frame-time) | Technical · Claude | — | 68 | Done, protocol 31; headset check open |

**Lanes.** Owner decision 17 splits the work three ways.
- **Codex, one run at a time** because of its usage budget: 10.1, then 10.2, 10.3, 10.5, 10.13 and 10.4.
- **Claude with the owner:** 10.6 (a short choice), 10.7, 10.8 and 10.10, then 10.9 once a playtest has produced run stats and 10.8 has a weapon list.
- **Claude, creative, at any time:** 10.11 and 10.12.

**Next playtest gate.** 10.1 must be live. 10.2, 10.3 and 10.5 should be, because they address what went wrong in the last playtest.

## Playtest findings, 4–6 December 2026

The owner and a co-op crewmate flew Theater strike in the Bulwark on Standard. "We had fun, and it was enjoyable." They did not clear it.

- **AA.** "Anti Air is wonderfully dangerous." The first try got them shot down several times. Dodging and shooting the guns was "fantastic" as a pilot and "hard in a good way."
- **Glide bomb against AA.** It was the best tool. "Getting into the AA range ring so the gunner could acquire a lock was good, then evading the shots while waiting for the bomb to land was excellent." The gunner enjoyed flying it, though he may not have understood it. He never understood the Pulse.
- **Gunnery while evading.** The gunner could not land hits while the pilot dodged, so they switched to glide bombs. The owner thinks it is a skill issue, and that building the skill could improve the game.
- **Wish.** "A way to engage AA outside their range." That might be a player wish rather than a gameplay need, or it "might be magnificent progression."
- **Ammunition and rearming.** The amounts were right. Deciding whether to make another pass or land to repair and rearm was "an exceptionally good co-op experience."
- **Waypoints.** "Fantastic for knowing what to do." The crew didn't know the overall objective, but flew to waypoints and shot everything, which was what they wanted to do.
- **Length.** The owner estimated 20–30 minutes in total. The headset logs show about 44 (see below). "The mission felt long, and it felt like we should have succeeded much earlier." The gunner liked it but wanted a break afterwards. They destroyed the Millbridge yards, the Table bunkers, the Gorge depot and the AA around North Field. *Agent's note:* North Field's AA is optional. The primary objective there is the nine parked aircraft and fuel on the apron, so the mission was still running.
- **Enemy airfield.** They landed at North Field hoping to rearm. The owner had seen enemies around it and its red mark on the map, but the gunner thought that wasn't enough evidence. Nothing happened, they crashed on the takeoff run, and the mission ended: "an unsatisfying failure."
- **Ground handling.** Landing feels realistic. Leave the flare and landing alone for now. Rolling out uses too much runway, and takeoffs after rearming often ran out of runway and crashed.
- **Takeoff.** The aircraft "pops" into the air at rotation, which "feels really bizarre as a pilot." *Agent's note:* `rollAlongRunway` in `src/shared/runway.ts` snaps the nose to 14° in one tick and adds a climb rate.
- **Bombing as pilot.** The owner could not see the ground ring through the cockpit floor. Banking 90–120° to drop was fun to discover but not fun to use. The green "good target" ring is excellent, and guns should have it too. The owner could not find the bomb count, and dropping with **A** felt odd. *Agent's note:* in a two-seater the pilot's weapon readout (`crewArsenal` in `src/client/flight-text.ts`) never shows bombs.
- **Weapons as tools.** The turret is "a wonderful grab and use item." More gunner weapons should work the same way. See 10.8.

### From the headset timing logs

The owner exported the session's `headset-timing` events from Cloudflare Workers Logs: 655 reports from two Quest headsets, `76ec…` and `6077…`, between 20:27 and 21:33 UTC on 6 December. Each headset kept one connection for the whole session. Both ran at 72 Hz and render scale 0.82, with fixed foveation off. [Reading the logs](guides/headset-playtest.md#headset-timing-logs)

- **Session.** The owner flew Starter Island in the Bulwark from 20:27 to 20:35. Then both players flew it in two Trainers until 20:44.
- **Theater strike length.**
  - Reports ran from 20:44 to 21:28 in the pilot seat and from 20:45 to 21:33 in the gunner seat. That is about **44 minutes**, against the owner's estimate of 20–30 and the Phase 9 target of 10–20.
  - The pilot's reports stop at 21:28. The gunner's continue until 21:33, with less to draw. So the logs do not show exactly when the run ended.
- **Losses.**
  - Six times, both seats paused together, mostly for 16–24 seconds: at 20:49, 20:56, 20:58, 21:03, 21:05 and 21:27. Reports pause while a seat is not live. Each gap fits the 5-second respawn notice after a loss, and a quick Retry would look the same.
  - Standard ends a run at the third loss, so the crew probably retried at least once ("our first try").
  - Between 21:05 and 21:27 they flew 22 minutes without a loss.
  - Only run stats (10.1) can say which pause was which.
- **Pilot seats drop frames. The Bulwark nose gunner does not.** Slow frames are intervals over 1.5 refresh intervals, as a share of all frames. The FPS and p95 columns are medians of the 10-second reports.

  | Headset | Seat and mission | Slow frames | FPS | p95 frame |
  | --- | --- | --- | --- | --- |
  | 76ec | Bulwark pilot, Theater strike | 4.0% | 69.7 | 20 ms |
  | 6077 | Bulwark nose gunner, Theater strike | 0.2% | 71.8 | 15 ms |
  | 76ec | Bulwark pilot, Starter Island | 1.2% | 71.6 | 16.5 ms |
  | 76ec | Trainer pilot, Starter Island | 0.9% | 71.6 | 17 ms |
  | 6077 | Trainer pilot, Starter Island | 8.4% | 66.6 | 24 ms |

  Main-thread work stayed far inside the 13.9 ms budget everywhere: the medians of the update p95 and the render-submission p95 never exceeded 1.4 ms and 5.9 ms.
  - Headset 6077 is probably the slower Quest 2, because it submits the same Trainer view more slowly (4.6 ms against 3.2 ms median).
  - Yet 6077 held 72 Hz in the gunner seat, while the faster headset dropped frames as pilot. So what the pilot sees costs more on the GPU.
  - Every pilot seat has the moving map, which uploads a 512 × 512 texture five times a second, and the Bulwark nose has none ([ADR 38](adr/38-cockpit-map.md)).
  - `gpuRender` was null in every report, so Quest Browser gave no GPU timer samples.

  See 10.13.
- **Load hitches.** The first report after launching Theater strike had a 120–130 ms frame on both headsets. Otherwise, a frame over 50 ms appeared in only a few reports, which fits a one-off shader compile. These spikes do not need a task yet.
- **Server and network.**
  - With two players in Theater strike, the Durable Object never had a scheduling gap over 10 ms. It had no stalls and skipped no simulation time.
  - Median round trip was 63 ms for the pilot and 50 ms for the gunner, and at most 176 ms.
  - Workers Free held the session.

## Owner decisions

From the interview and the playtest notes, 4–6 December 2026.

1. **What pulls a player forward:** new places, new aircraft, harder versions of missions, and new weapons and upgrades that let you complete the harder versions.
2. **Expand the weapons and add upgrades.** "We don't have many weapons (and the ones we do have all feel the same), and we don't have any upgrades at all. This should be expanded and explored."
3. **The Mission page groups missions by place at the top level.** The training island and its missions gate the later areas. The flat list is cluttered, and it needs at least a tree.
4. **More things to buy, and things should cost more.**
5. **Keep the AA danger, the ammunition amounts, the rearm decisions and the waypoints.**
6. **Leave landing and flare as they are for now.** Non-pilots may struggle, but don't change them yet.
7. **Fix the takeoff pop.** "We have fine aerodynamic modelling on landing, so our flight model can handle something smoother than popping the aircraft up."
8. **Ground handling.** Use brakes that engage after 1–2 seconds on pavement, or another way to avoid using so much runway. After rearming, offer to reset the aircraft to the front of the runway. A possible interface is a flash on the map screen asking "do you want to reset to the front of the runway", with a **Yes** button. The agent evaluates this and suggests alternatives.
9. **Tell the crew they can't land at an enemy airfield.**
10. **Adopt the bomb sight's green "on target" ring for guns.**
11. **Rethink pilot bombing.** This covers seeing the target, showing the bomb count and the release control. Ideas so far: a view near the pilot's feet, a targeting camera like the Portside scope or the glide bomb view, the left trigger on the throttle hand, and a big fist-smash button on the panel instead of the guarded switch. This is a task with its own interview.
12. **Gunner weapons as grab-and-use tools.** Grab the turret for bullets. Grab a laser pointer to guide missiles that need the laser kept on the target. Grab a joystick to fly the glide bomb into the target. Grab a still-to-be-designed device to launch lock-on, fire-and-forget missiles. Working out more weapons is a task of its own.
13. **A way to engage AA from outside its range** is a candidate for progression.
14. **Theater strike felt long,** and the crew needed a break afterwards.
15. **Build run stats before the next playtest.**
16. **No playtest card.** The owner writes notes in Notepad and pastes them into the session. Anything that makes that loop easier is welcome.
17. **Start Phase 10, polish.** Split the work into technical tasks for Codex, tasks for Claude that need an interview before coding, and purely creative tasks for Claude. Each runs in a separate session.

## Rules for every task

- Read `AGENTS.md`, `docs/ARCHITECTURE.md` and the task brief below. Read other docs only as the brief needs them.
- Work on the task's branch, `p10/<name>`, in its own worktree, using the ports below. Commit there. **Do not push, merge to `main` or deploy.** The release step does that.
- **Interview tasks** start by asking the owner the brief's questions, one small group at a time, before writing code. Record the answers as **Owner decision** in the task's ADR, attributed to the owner's words. Changing an earlier owner decision needs the owner's approval.
- Write the task's ADR in `docs/adr/` with its reserved number. Keep it to one or two paragraphs.
- Run `npm run typecheck` and `npm test` before committing. Run the browser regression and take IWER screenshots on the task's own ports. Stop every server you start.
- Add each check that needs a physical headset to `IMPLEMENTATION_STATUS.md`.
- When a task changes how the server reads a message or what a snapshot contains, increase `PROTOCOL_VERSION` in `src/shared/protocol.ts` and say so in the commit message.
- Keep per-frame code allocation-free. Report draw calls (`renderer.info.render.calls` from the seat) before and after adding models.
- **Hosting stays at $0.** A task that adds server work each tick reports the server step time from the Node benchmarks and its worst-case snapshot size.
- Keep the training missions working. The existing tests and the browser regression guard them.

## 10.1 Run stats

**Agent.** Codex. **Owner decisions.** 15 and 16.

**Why.** Future playtests need measured numbers instead of estimates: how long each mission took, what was hit with which weapon, when the crew ran dry, what shot them down and how often they rearmed. Tasks 10.9 and 10.10 tune prices, upgrades and mission length from these numbers. The 6 December headset logs show when play paused, but not why. A loss and a Retry look the same.

**Owner decision.** Keep counters and add a timestamped record of each flight path. The playtest needs to show where the crew spent time, when they engaged each site, when they serviced and what happened before each retry. Keep the desktop debrief easy to paste into existing notes.

**Implementation.**
- Record one attempt per launch or Retry. Keep the outcome, weapon accuracy and kills by seat, aircraft damage and losses, time grounded and out of ammunition, and service totals.
- Sample position, altitude, speed, heading, bank and flight mode at 1 Hz per aircraft. Timestamp site visits, stage changes, objective completion, weapon releases and impacts, kills, damage, service and interruptions. Keep target position and site separate from firing position. Bucket gunfire by second and keep exact totals.
- Batch into the existing Durable Object SQLite database and use local SQLite for Node. Keep 30 days of runs. Retain saved batches from interrupted runs. Keep the `mission-run` log under 4 KB and key it to the run ID.
- Show the summary on the room page and in the cockpit, with **Copy stats** on desktop. The owner can export the full record and open a local map and timeline. The report distinguishes recorded activity from player intent. [ADR 56](adr/56-mission-run-recording.md) · [Export guide](guides/headset-playtest.md#mission-run-stats)

**Done when.**
- A scripted Theater strike proves both aircraft paths, site timing, cross-site kill attribution, accuracy for gun, bomb and glide bomb, partial service, a loss and respawn, and objective timing.
- Retry starts fresh, room closure emits once, committed batches survive a restart, and the log meets its size limit.
- Typecheck, Node tests, strike benchmark and two-browser regression pass. Desktop and IWER screenshots show the debrief.
- The release verifies the Worker with two clients and finds the run ID in Cloudflare Observability and the owner export.

**Released.** The protocol 22 client and Worker are live. The production two-client check recorded one Theater strike attempt, received the same summary in both clients, and retrieved its trace using the owner export credential. The matching `mission-run` event appeared in the Worker logs. [Pages deployment](https://github.com/rdgbeatty/vr-flying-game/actions/runs/47966772139)

## 10.2 Takeoff and ground roll

**Agent.** Codex. **Owner decisions.** 6, 7 and 8.

**Facts.**
- `rollAlongRunway` in `src/shared/runway.ts` handles takeoff. At full throttle, once lift at a fixed 14° (`takeoffPitch`) reaches 1.07 g, it sets the pitch to 14° in a single tick and adds 1.25 m/s of climb. `takeoffAssist` in `src/shared/fixed-wing.ts` then trims toward a climb up to 100 m. The pilot's pitch input plays no part.
- Braking at throttle ≤ 0.35 is 0.21 g, so stopping from about 35 m/s takes roughly 300 m.
- Leaving the runway rectangle at any speed is a crash, which counts as a loss in a theater mission.
- Hollow Coast runways: Gull Field is 900 m, Ridge Strip 620 m, and North Field (enemy) 700 m.

**Proposed AI decisions.**
- **Rotation is gradual.** Above each airframe's rotation speed, pulling back raises the nose at a limited rate of about 3–5°/s, up to 14°. With **ASSIST** on and no pitch input, the aircraft rotates itself at that rate.
- **Lift-off is continuous.** The aircraft leaves the runway when lift at its current pitch exceeds its weight. Position, velocity, attitude and pitch rate carry through lift-off without a jump. Remove the one-tick pitch snap and the added climb rate. The climb assist blends in from lift-off instead of switching on.
- **Brakes.** At throttle ≤ 0.35 on the runway, wheel braking ramps up to about 0.5 g over 1.5 s after touchdown.
- **Overrun.** An aircraft that leaves a runway's end or edge below taxi speed (about 8 m/s) stops at the edge. Faster than that, it still crashes.
- Landing contact limits and the flare stay unchanged (owner decision 6). The helicopter is not affected.

**Files.** `src/shared/runway.ts`, `fixed-wing.ts`, and `flight-state.ts` or `aircraft.ts` if a rotation state or a per-airframe rotation speed is needed. Tests are in `tests/flight.test.ts` and `tests/service.test.ts`.

**Done when.**
- Tests cover every fixed-wing airframe (Trainer, Swift, Bulwark, Portside Gunship, Lantern Bomber) at full mission load, from a standing start at the threshold:
  - The pitch rate stays under 6°/s from brake release to 30 m.
  - Vertical speed changes by less than 3 m/s in any 0.25 s.
  - Each aircraft passes 15 m before the end of a 620 m runway, with and without stick input when ASSIST is on.
  - A normal touchdown at approach speed stops within 300 m at idle.
  - Rolling off the end at 5 m/s stops without a loss, and at 20 m/s it crashes.
  - The existing landing tests pass unchanged.
- The ADR lists takeoff and stopping distances for each airframe, before and after.
- Add a headset check for the takeoff feel.

**Deploy.** The flight model runs on both sides, so release the client and the Worker together. If the snapshot's flight state changes, increase the protocol version.

**Released.** The client and Worker are live on protocol 22; the flight state added here stays inside the server's model. The release review found that a hands-off ASSIST climb-out in the Trainer or Bulwark pitched to 27°, slowed and sank 32 m. It also found that a low departure kept the takeoff pitch limits at any speed. The review replaced the climb trim and added tests for both ([ADR 57](adr/57-takeoff-and-ground-roll.md)). The production two-client check passed. [Pages deployment](https://github.com/rdgbeatty/vr-flying-game/actions/runs/47975825257)

## 10.3 Enemy and friendly airfields in the cockpit

**Agent.** Codex. **Owner decision.** 9.

**Facts.**
- `servicePoint` in `src/client/map-display.ts` draws friendly service points off-white and enemy ones pale pink (`#e8a49c`), with the same label colour.
- Nothing in the cockpit says a field is enemy, and an enemy point silently does nothing.
- North Field is the enemy field in every Hollow Coast mission.

**Proposed AI decisions.**
- **Map.**
  - Enemy runways and pads are strong red, labelled "‹name› · ENEMY". Each enemy runway gets a white X, the real marking for a closed runway.
  - Friendly service points get a green service mark and are labelled "‹name› · REARM".
- **Cockpit.**
  - During a landing approach to an enemy runway or pad, the annunciator shows **ENEMY FIELD · NO REARM**. That means within about 2 km, below about 300 m and slower than cruise.
  - On the ground at an enemy point, the alert line and the crew screen show **NO REARM HERE · ENEMY FIELD**.
- Every Hollow Coast mission's briefing notes name its friendly rearm points.
- 10.12 paints the X and other markings on the ground itself. This task draws only the map and the cockpit text.

**Files.** `src/client/map-display.ts`, `map-model.ts`, `hud-alert.ts`, `glareshield.ts`, `flight-text.ts`, `crew-screen.ts` and `lobby/lobby-text.ts`. Use `src/shared/maps.ts` if a helper is needed. Tests are in `tests/client.test.ts`.

**Done when.** Client tests cover the approach and on-ground messages. IWER screenshots show the map near North Field and Ridge Strip, and the warning on approach. The browser regression passes.

**Released.** The client is live; there was no server or protocol change, so the Worker was not redeployed. The branch was rebased onto 10.6. The release review ranked stall cues above the airfield warning in the desktop telemetry and took the IWER screenshots the branch lacked ([ADR 58](adr/58-airfield-identification.md)). One of three runs of the browser regression failed with an error that was not kept; the other two passed. [Pages deployment](https://github.com/rdgbeatty/vr-flying-game/actions/runs/47981636066)

## 10.4 Gun sights show "on target"

**Agent.** Codex. **Owner decision.** 10.

**Facts.**
- Gun sights are drawn where the rounds strike (`src/client/gun-sight.ts`, [ADR 53](adr/53-gun-sights-on-the-bullet-path.md)).
- The bomb cue on the glare shield lights green while a bomb would hit (`src/client/glareshield.ts`).
- The server's hit volumes are in `src/server/strike.ts`, for example the armored box `armorLow` and `armorHigh`.

**Proposed AI decisions.**
- Every gun sight turns the same green as the bomb cue when the predicted path of its rounds meets a live enemy target's hit volume within gun range. That covers the pilot's fixed guns, the Bulwark and Kestrel turrets, the Portside gun and the Lantern ball.
- The test uses the client's target positions and the server's hit sizes. Move those sizes to `src/shared/` so both sides use one definition.
- The glare shield's weapons lamp lights for guns too.
- The work stays allocation-free per frame.

**Files.** `src/client/gun-sight.ts`, `gunner-scope.ts`, `glareshield.ts`, `strike-view.ts` or `theater-targets.ts`, and a shared hit-volume helper. Tests are in `tests/client.test.ts` or a new sight test.

**Done when.**
- A unit test checks the predicate with a moving aircraft, a crossing target and terrain in the way.
- IWER screenshots show the green sight in a pilot seat and a gunner seat.
- The browser regression passes.

**Released.** The client and Worker are live on protocol 23, which this task did not change. Its server change only moved the hit volumes into `src/shared/target-hit-volume.ts`. The branch was rebased onto 10.3, and the release moved its headset check into the Phase 10 list. The owner confirmed on 7 December that the Cloudflare account is still on Workers Free with nothing paid activated. The production two-client check passed. [Pages deployment](https://github.com/rdgbeatty/vr-flying-game/actions/runs/47983615874)

## 10.5 What counts at each site

**Agent.** Codex. **Owner decisions.** 5 and 14.

**Facts.**
- Theater strike's glare shield reads "Destroy the primary sites · N left", and the waypoints lead to the sites. Nothing says which units at a site count.
- At North Field the primary objective is nine parked aircraft and fuel (group `airfield`). The three AA guns (`airfield-aa`) are optional. The playtest crew destroyed the guns and left the field standing.
- The objectives come from `strikeObjectiveGroups` in `src/shared/missions/theater/theater-strike.ts`.

**Proposed AI decisions.**
- **Name what is left.** The waypoint label and the glare shield name the nearest open site's objective and how many units remain, for example "North Field · aircraft and fuel · 6 left". Theater data gains an optional short noun for each objective group.
- **Map.** Units that count toward an open objective are drawn filled. Optional units, such as guns and escorts, are drawn hollow. Completed sites are dimmed and checked.
- **Briefing.** The briefing notes say what counts at each primary site.
- Apply this to every Hollow Coast mission with group objectives. Keep the existing wording where a mission already counts its units, such as the interdiction tally.

**Files.** `src/shared/missions/theater/types.ts` and the mission data files, `src/server/mission-runtime/scripts/*.ts` for stage text, and `src/client/glareshield.ts`, `map-display.ts`, `map-model.ts`, `objective-views.ts` and `lobby/lobby-text.ts`. Tests are in `tests/mission-runtime.test.ts` and `tests/client.test.ts`.

**Done when.**
- Tests show the remaining count falling as a site's objective units die, while optional units leave it unchanged.
- IWER screenshots show the glare shield and the map at North Field.
- The browser regression passes.
- 10.3 and 10.4 also change `glareshield.ts` and `map-display.ts`, so rebase on whichever merged first.

**Released.** The protocol 24 client and Worker are live. Two independent browsers joined one Theater strike room on the public site, saw the North Field apron targets in the briefing and read 12 depot targets remaining at the first waypoint. [Pages deployment](https://github.com/rdgbeatty/vr-flying-game/actions/runs/48097973903) · Worker version `c5d3841b-bf93-4329-bca2-41b6f587e121`

## 10.6 Line up after service

**Agent.** Claude: ask the owner, then implement. Codex can implement it from the ADR if the owner prefers. **Owner decision.** 8. **Depends on** 10.2, which shortens the rollout and makes a slow overrun safe.

**Why runways run out.**
- The aircraft is serviced wherever it stops, which is often well down the runway.
- At idle it stops in about 300 m.
- Turning around needs rudder at walking pace.
- Leaving the runway's end at any speed is a crash.

**Options for the owner.**
- **A. Prompt on the map screen (the owner's idea).** When service completes, the map console flashes and asks "Line up for takeoff?" with a large **Yes**. Both crew fade out and in, and the aircraft waits at the runway's start, facing the longer way, with brakes on until the throttle comes up. It keeps the choice with the pilot and uses a screen the pilot already reaches. A gunner flying with the autopilot needs the same tile on the crew screen.
- **B. Line up automatically after service.** Nothing to press, but it moves the crew without warning and takes away the choice to taxi.
- **C. A "Line up" control** on the crew screen and a console switch, usable whenever the aircraft is stopped on a friendly runway. Always available, but easy to miss.
- **D. Shorter rollouts only.** Rely on 10.2 and add a turn-around assist, with no relocation. The most immersive option, but it keeps taxiing, which is the weak part.
- **E. Service only at a pad by the runway's start.** Realistic, but it adds taxiing.

**Recommendation.** A, with C's crew-screen tile as the fallback, on top of 10.2.

**Owner choice, 7 December.** A, with the crew-screen tile, lining up at the threshold behind the aircraft and facing the way it landed. Built before 10.2 and released after it. With 10.2, every airframe climbs through 15 m within 407 m of the lined-up start. [ADR 61](adr/61-line-up-after-service.md)

**Done when.**
- The owner has chosen.
- Tests cover lining up at both ends of each runway, refusing at an enemy field, and refusing while moving.
- IWER screenshots show the prompt, and there is a headset check for the fade.

**Released.** The protocol 23 client and Worker are live. The branch was rebased onto 10.2 for release; the review renamed the takeoff state that line-up clears and made the lined-up takeoff test climb through 15 m before the runway ends. Production accepted protocol 23 before the client was published, and the production two-client check passed. [Pages deployment](https://github.com/rdgbeatty/vr-flying-game/actions/runs/47979041193)

## 10.7 Pilot bombing

**Agent.** Claude, interview first. **Owner decision.** 11.

**Facts.**
- Pilots release bombs with **A/X** on the stick hand, which is the guarded **BOMB** switch on the console ([ADR 29](adr/29-control-panels.md)).
- A drop has a 38-tick cooldown, shown as "Bomb cooling".
- Bombs land `bombTravel` (82 m) ahead. The impact ring is drawn on the ground, where the cockpit floor hides it.
- In two-seaters the pilot's weapon readout never shows the bomb count (`crewArsenal` in `src/client/flight-text.ts`). Fix that bug whatever the interview decides.
- The Lantern Bomber's payload follows its own rules.

**Ask the owner about:**
- **Seeing the drop.**
  - a window or clear panel in the cockpit floor
  - a bomb-sight camera on the map console, like the Portside scope or the glide bomb view
  - a release cue in the forward view, such as a drop line on the glare shield that walks toward the target, with a tone
  - changing the delivery to a shallow dive, so the impact point stays ahead in the forward view
- **The count and the cooldown.** Where they show, for instance on the weapons plate and the BOMB lamp.
- **The release control.**
  - A/X, as now
  - the left trigger on the throttle hand
  - a large fist-smash button on the panel
  - an arming switch plus a release button
- **Reach.** Check each candidate with **Stick on left**.

**Done when.** The ADR records the owner's choices, a prototype has been tried in IWER, and the chosen design is implemented, or briefed for Codex.

**Owner choice, 8 December.** Dive delivery: bombs keep the aircraft's speed and fall under gravity, so a dive brings the ring into the forward view. The throttle hand's trigger releases a bomb, and A/X stays as a backup. The count and cooldown go on the weapons plate. The IWER prototype showed that real gravity hides the ring behind the Bulwark's objective strip, so bombs fall at an arcade 4 m/s². A 30–40° dive from 60–100 m then shows the ring just above the strip, and a level drop from 100 m lobs about 500 m. Crew pilots could not drop at all before this change: the client only sent drops from seats with a BOMB switch. [ADR 62](adr/62-pilot-bombing.md)

**Released, 8 December.**
- The protocol 24 Worker and client are live. Production accepted protocol 24 before the client was published, and the production two-client check passed.
- The browser regression's strike step now bombs east-2, the far target, instead of east-1.
- [Pages deployment](https://github.com/rdgbeatty/vr-flying-game/actions/runs/48072611577)

## 10.8 Gunner weapons as tools

**Agent.** Claude. An interview, creative exploration, then a prototype. **Owner decisions.** 2, 12 and 13.

**Facts.**
- Every weapon in `src/shared/weapons.ts` is a damage, cooldown and ammo triple. Three things play differently:
  - the Arc repeater gets through shields
  - bombs get through the vault's armor
  - Pulse and Glide bomb guide themselves after an auto-lock
- Gunners cycle weapon slots with **A/X**. Each aircraft carries a fixed set.
- From the playtest:
  - The turret is "a wonderful grab and use item."
  - The glide bomb was the best tool against AA.
  - The Pulse was never understood.
  - The gunner could not hit while the pilot evaded.

**The owner's starting ideas.**
- Grab the turret to shoot bullets.
- Grab a laser pointer to fire laser-guided missiles that need the laser kept on the target.
- Grab a joystick to fly the glide bomb into the target.
- Grab a device still to be designed to launch lock-on, fire-and-forget missiles.

**Ask the owner about:**
- **A roster where each weapon has a job.** Which weapon for AA, armor, bunkers, moving vehicles and aircraft?
- **Standoff weapons** that outrange AA, as an unlock.
- **The Pulse:** what replaces it, or how it changes.
- **Tools in each station.** How they are stowed and grabbed in the Bulwark nose, Kestrel, Portside and Lantern ball. One hand or two, and selecting without a menu.
- **Crew awareness.** How the pilot sees which tool the gunner holds.
- **Skill and lessons.**
  - Gunner skill aids, for example a lead-computing sight as an upgrade.
  - Short lessons for each new tool, as proposed in the [Phase 7 lesson brief](archive/phase-7-plan.md#3-make-the-choices-usable-from-a-headset).
- **The Phase 7 question.** Can a gunner bring their own unlocked weapon to a crewmate's aircraft?

**Done when.**
- The ADR records the roster and interactions.
- The first tool, suggested to be the laser designator, is prototyped and tried in IWER.
- Implementation briefs for the rest are added to this plan.

**Owner choice, 8 December.** [ADR 63](adr/63-gunner-tools.md) records the full set of answers.
- **Roster.** Each tool has one job and one grip:
  - turret: aircraft, vehicles, soft targets
  - laser designator and missile: armor and single targets
  - glide bomb flown with a joystick: bunkers and AA clusters
  - Seeker: aircraft and fast movers. It replaces the Pulse.
  - The Burst cannon stays on the Portside and Lantern.
- **Counters are soft.** The Arc repeater's armor rule goes, and the Swift keeps a faster gun with more rounds.
- **Selecting.** Grab only, with one hand on the yoke and one on the tool.
- **Pilot awareness.** The pilot learns about the gunner only from the world: the beam, the dot, and the tool in the crewmate's hand. Nothing about the gunner goes on the pilot's plate.
- **Stations have character.** Handheld tools are the gunner's own kit.
- **Upgrades.** A stabiliser and a lead pipper. Standoff comes through both a laser range upgrade and a long-range glide bomb, and range feedback comes first.
- **No help cards.** Tools carry labels on the object.

**Released, 8 December.**
- The protocol 26 Worker and client are live. Production accepted protocol 26 before the client was published.
- The production two-client check passed. The pilot saw the gunner's beam relayed, a laser missile destroyed a range target, and the Pulse auto-lock still resolved.
- [Pages deployment](https://github.com/rdgbeatty/vr-flying-game/actions/runs/48117094696)

The designator is live in the Bulwark nose. The briefs below cover the rest. Each one adds its AI decisions to ADR 63, uses the 10.8 branch name with a suffix, such as `p10/gunner-tools-seeker`, and uses the 10.8 ports.

### 10.8.1 Range readouts

**Agent.** Codex. **Owner decision.** Standoff needs range feedback first.
- The turret sight shows the distance to its impact point beside the ring, using the designator's `RangeLabel` from `src/client/laser-view.ts`.
- With the glide bomb selected, a cue shows whether a locked target is within glide reach. Reach depends on height: the bomb flies at 60 m/s for 20 s and descends at no more than 65°. The cue is green when the target is in reach and amber when it is not.
- **Files.** `gun-sight.ts`, `laser-view.ts`, and a shared `glideReach(height, distance)` helper in `src/shared/weapons.ts`.
- **Done when.** A test covers `glideReach`, IWER screenshots show both readouts, and the browser regression passes.

**Done, 8 December,** on `p10/gunner-tools-range`, by Claude. ADR 63 records the decisions and the `range-` screenshots. The protocol is unchanged, so no Worker deploy is needed.

### 10.8.2 The Seeker replaces the Pulse

**Agent.** Claude, creative. **Stations.** The Bulwark nose and the Kestrel.
- **The tool.** A short launcher tube with a sighting ring, held in one hand and pointed. It stows in a second clip on the free hand's side.
- **Lock.** Held on an aircraft or vehicle within 8° and 480 m, it growls with a rising tone. After about 1 s the tone holds steady and the lock is set. Reuse the server's auto-lock (`lockTarget` in `src/server/strike.ts`) with the Seeker's ray instead of the turret's.
- **Firing.** The trigger launches, and the missile flies to the locked target on its own. It is soft against armor and bunkers.
- **Changes.** Remove `pulse` from `crewMounts` and the A/X cycle. Retire Pulse from the run stats weapon list.
- **Files.** `src/shared/weapons.ts`, `src/server/strike.ts` and `room.ts`, `src/client/laser-view.ts` (generalise it to a tool view), `input.ts`, `game.ts`, and a new `src/scene-assets/seeker.scene-asset.ts`.
- **Done when.**
  - Tests cover the lock and launch.
  - An IWER screenshot shows the lock.
  - The browser regression's Pulse step uses the Seeker.
  - The protocol version goes up.

**Done, 8 December,** on `p10/gunner-tools-seeker`, by Claude. Protocol 27. ADR 63 records the decisions, the draw calls and the `seeker-` screenshots of the Bulwark and the Kestrel. The desktop key is J, since K is the map range. A/X now cycles only the turret and the glide bomb, until 10.8.3.

**Released, 8 December.** The protocol 27 Worker went out first, and production accepted protocol 27 before the client was published. The production two-client check passed: a laser missile destroyed west-1, then both stations saw the Seeker lock and a Seeker destroyed the next target. [Pages deployment](https://github.com/rdgbeatty/vr-flying-game/actions/runs/48153758673)

### 10.8.3 The glide stick, and grab only

**Agent.** Claude. **After** 10.8.2.
- **The tool.** A small joystick box in a clip on the stick hand's side. Grabbing it and pulling its trigger launches at the auto-lock, as today. Tilting the stick then flies the bomb, replacing the thumbstick steering. Letting go of the box leaves the bomb flying straight.
- **Grab only.** Once the glide stick and the Seeker exist, remove A/X weapon cycling in VR. The yoke fires only the turret. Desktop keeps G.
- **Files.** `input.ts`, `glide-view.ts`, `game.ts`, `flight-text.ts` and `strike.ts` (`cycle`), and a new scene asset.
- **Done when.**
  - Tests cover launching and steering from the stick's tilt.
  - An IWER screenshot shows the stick in hand.
  - The browser regression passes.
  - A headset check covers steering by stick feel.

**Owner decision, 8 December.** The Kestrel drops the glide bomb, following the ADR 63 station table.

**Done, 8 December,** on `p10/gunner-tools-glide-stick`, by Claude. Protocol 28. ADR 63 records the decisions and the `glide-stick-` screenshots. In VR, A/X now cycles only the Portside and Lantern guns.

**Released, 8 December.** Production accepted protocol 28 before the client was published, and the production two-client check passed. [Pages deployment](https://github.com/rdgbeatty/vr-flying-game/actions/runs/48158519977)

### 10.8.4 The designator in the Kestrel and the Portside

**Agent.** Codex.
- Add `laser: 'laser-missile'` to the Kestrel's and the Portside's crew mounts.
- Add a clip position for each station in `designatorClip` in `src/client/cockpit-layout.ts`, on the free hand's side and clear of the scope and the lever.
- Add a launch point for each aircraft to `laserFlight`, or move the launch point onto the aircraft definition.
- **Done when.** Room tests cover a launch from each station, IWER screenshots show each clip, and the airframe tests keep the clips inside the cabin.

**Released, 8 December.** The protocol 28 Worker and client are live. Two independent clients verified the beam relay and launch in both new stations. Typecheck, all 249 Node tests and the two-browser regression passed. [ADR 63 and IWER captures](adr/63-gunner-tools.md) · [Pages deployment](https://github.com/rdgbeatty/vr-flying-game/actions/runs/48162584404)

### 10.8.5 The Swift's repeater

**Agent.** Codex. **Owner decision.** Remove the armor rule, raise the fire rate and the ammunition.
- `arc-repeater` becomes `repeater`, labelled "Repeater". Set `cooldown: 3`, `ammo: 107` and `damage: 12`. That is 10 rounds a second for the same 10.7 s of fire as the standard gun.
- Remove the `'arc'` shot effect and its armor exception in `projectileDamage`.
- Remove the Arc repeater practice mission.
- **Done when.** The catalog, strike and client tests pass with the practice mission gone, and the browser regression passes.

**Released, 9 December.** The protocol 29 Worker and client are live. The Swift fires the 12-damage Repeater at the fixed gun's rate, and Arc practice is gone. Typecheck, all 252 Node tests and the two-browser regression passed. Two independent production clients planned a Bulwark crew through the Islands place page, then the designator and Seeker each destroyed a target. [ADR 63](adr/63-gunner-tools.md) · [Pages deployment](https://github.com/rdgbeatty/vr-flying-game/actions/runs/48243794610)

### Carried into 10.9

These are unlocks, so the progression interview prices and gates them:
- the gunner's kit, meaning which handheld tools a new gunner owns
- the laser range upgrade, about 1.2 km against the AA's 700 m
- the long-range glide bomb
- the turret stabiliser and the lead pipper

Until then, every gunner carries every tool their station fits.

## 10.9 Progression and economy

**Agent.** Claude, interview first. **Owner decisions.** 1–4 and 13. **Depends on** a playtest with 10.1 stats and on the 10.8 roster.

**Facts.**
- Everything in the Hangar costs 440 credits in total.
- An island mission pays 100–170 credits at most. A Hollow Coast mission pays 380–645.
- Difficulty changes AA fire and lives but not pay. A loss costs only the run.
- Hollow Coast opens after Training strike and Island strike. The crew branch never leads there.
- The tree and buckets are in `src/shared/missions/catalog.ts`, `rewards.ts` and `progression.ts` ([ADR 31](adr/31-mission-tree.md)). Keep rewards as data.
- Task 10.10 split Theater strike in two and shortened Close air support and Convoy escort, so their pay needs a fresh look. **Fly next** after a completed mission is the carrot ([ADR 65](adr/65-mission-pacing.md)).

**Ask the owner about:**
- **Upgrades:**
  - airframe: armor, engine, handling
  - weapons: ammo, damage, rate, range
  - gunner: traverse, zoom, sight
  - support: rearm speed, lives, AA marked on the map
- **What else credits buy,** and prices.
- **Harder versions.** For example, Hard or Veteran tiers with more AA and new enemy types, and whether they pay more or open new things.
- **What a loss costs.**
- **Which training missions gate Hollow Coast.**
- **Per-mission challenges.**
- **The [Phase 7 pacing questions](archive/phase-7-plan.md#details-still-open-for-playtesting).** Time to first unlock for a solo pilot, two wingmen and a shared crew.
- **Suggested aircraft.** From the 10.10 interview: "Eventually the suggested aircraft concept goes away — the players should be flying whatever they find most interesting, and discover what weapon combos work best. We seem to have a tiered system where the Bulwark is the best for everything though." ([ADR 65](adr/65-mission-pacing.md))

**Done when.** The ADR records the design. Then either the data and Hangar changes are implemented, or Codex briefs for them are added to this plan.

## 10.10 Theater mission length and pacing

**Agent.** Claude. An interview, then mission design. **Owner decision.** 14. **Depends on** a playtest with 10.1 stats, and on 10.5.

**Facts.**
- Phase 9 owner decision 10 sets theater missions at 10–20 minutes on Standard. Changing that needs the owner's approval.
- Theater strike has three primary sites (depot, Table bunkers, North Field) and two secondary sites (Needles battery, Millbridge yards).
- The headset logs show about 44 minutes in Theater strike, against the owner's estimate of 20–30, with six losses or retries. The crew believed they had finished well before the end. [Log findings](#from-the-headset-timing-logs)

**Ask the owner about:**
- the target length
- a clear win state
- **Theater strike's shape:**
  - fewer primaries
  - one site per sortie
  - a "return to base" ending with partial credit
  - a natural break between sites
- what success should feel like

Then apply the answers to the other seven Hollow Coast missions, using their measured run times.

**Done when.** The ADR records the decisions, mission data and scripts are updated with tests, and the run times are measured in emulation.

**Done, 9 December.** The owner's answers are in [ADR 65](adr/65-mission-pacing.md): 10–15 minutes for a real crew, an announced win, a **Fly next** tile on the debrief, an always-on target count with kill and site moments, and a timing model that assumes time on station. Theater strike is now the Gorge depot and the Table bunkers, with the Millbridge yards as a bonus, and **North Field raid** follows it with North Field's apron and the Needles battery. A playtest crew model replays the 6 December attempt in 29 minutes and times all nine Hollow Coast missions at 9–14.3 minutes after Close air support and Convoy escort were cut down ([`tests/mission-pacing.test.ts`](../tests/mission-pacing.test.ts)). Protocol 30 adds `fly-next`. Pictures: [`phase-10-evidence/pacing-*.jpg`](phase-10-evidence/).

**Released, 9 December.** The protocol 30 Worker and client are live. Typecheck, all 270 Node tests and the two-browser regression passed; the regression now flies Fly next from Island strike to Low-level strike. In the emulated gunner's seat, draw calls stayed at 224–228 with the count and a banner showing. Two independent production clients planned a Bulwark crew, destroyed a target each with the designator and the Seeker, then cleared Training strike in two trainers and flew next to Island strike. [ADR 65](adr/65-mission-pacing.md) · [Pages deployment](https://github.com/rdgbeatty/vr-flying-game/actions/runs/48449476909)

## 10.11 Mission page by place

**Agent.** Claude, creative. **Owner decision.** 3.

**Facts.**
- The Mission page (`missionView` in `src/client/lobby/lobby-menu.ts`) is a flat grid of 17 Arcade missions in catalog order (`arcadeMissions`).
- The VR panel fits three tiles to a row and runs onto more than one page.
- Locked missions take full tiles that say "Complete X to open".
- `MenuSection` supports a heading and tiles only.

**Proposed AI decisions.**
- **Top level: one card per place.** Islands, which hold the training on Starter and Outer Island, and Hollow Coast. Each card shows progress, such as "4 of 9 completed", or what opens it.
- **Inside a place:** missions in tree order, with the branches visible. Locked missions are compact previews.
- Difficulty stays with the selected mission.
- Place gating uses the current `after` links until 10.9 changes them.
- Desktop and VR keep drawing from the one `LobbyMenu` model.

**Files.** `src/client/lobby/lobby-menu.ts`, `lobby-text.ts`, `desktop-lobby.ts`, `immersive-menu.ts` and `style.css`, plus a place grouping derived from each mission's map in `src/shared/missions/`. Tests are in `tests/client.test.ts`.

**Done when.** Client tests cover grouping, gating and the selected mission. Desktop and IWER screenshots show each page. The browser regression passes.

**Released, 9 December.** Live with protocol 29. [ADR 66 and screenshots](adr/66-mission-page-by-place.md) · [Pages deployment](https://github.com/rdgbeatty/vr-flying-game/actions/runs/48243794610)

## 10.12 Enemy airfield look

**Agent.** Claude, creative. **Owner decision.** 9.

**Brief.**
- Make North Field read as enemy from 1–2 km on approach:
  - white X closed-runway markings at both ends and the middle, matching 10.3's map symbol
  - enemy colours on the hangars
  - enemy markings on the parked aircraft
  - no friendly beacon or windsock
- Give the friendly fields a lit beacon, a windsock and marked service pads.

**Files.** `src/scene-assets/hollow-coast.scene-asset.ts`, `hollow-coast-ground.ts` and `helipad.ts`.

**Done when.** IWER approach screenshots of North Field and Ridge Strip show the difference. Draw calls are reported before and after. The Hollow Coast frame budget holds.

**Released, 9 December.** Live with protocol 29. The Worker was redeployed because the beacon masts are new shared obstacles. Draw calls rose by 2 at North Field and 8 at Ridge Strip. [ADR 67 and screenshots](adr/67-enemy-airfield-look.md) · [Pages deployment](https://github.com/rdgbeatty/vr-flying-game/actions/runs/48243794610)

## 10.13 Pilot-seat frame time

**Agent.** Codex. **Owner decision.** None. The task comes from the [6 December headset logs](#from-the-headset-timing-logs) and the open frame-timing check in `IMPLEMENTATION_STATUS.md`, which targets a stable 72 Hz on Quest 2.

**Why.** Pilot seats dropped 1–8% of frames at 72 Hz. The Bulwark nose gunner held 72 Hz, on what is probably the slower headset. Main-thread work was far inside the budget, so the cost is on the GPU or in texture uploads. Quest Browser returns no GPU timer samples, so the logs cannot tell which.

**Facts.**
- **The moving map.**
  - Every pilot seat has the moving map. `MapDisplay` in `src/client/map-display.ts` redraws its 512 × 512 canvas every 200 ms and uploads it as a texture ([ADR 38](adr/38-cockpit-map.md)).
  - The screen sits about 65° right of the line of sight and 40° below it, so it is usually out of view.
  - The Bulwark nose and the Lantern ball have no map.
- **Other cockpit canvases** upload only when their text changes: the glare-shield plates (`glareshield.ts`), the HUD alert (`hud-alert.ts`) and the instruments (`instruments.ts`).
- **The timing reports** cannot say which headset was the Quest 2. They carry no headset model, and the server gives each connection a random id (`src/server/room-server.ts`).
- **Render settings.** Fixed foveation (`fixedFoveation` in `src/client/settings.ts`) is off by default, and the render scale is 0.82.

**Proposed AI decisions.**
- Add the headset model to the timing report, from the Quest Browser user agent where it names one, such as "Quest 2" or "Quest 3". This changes the report the server reads, so increase `PROTOCOL_VERSION`.
- In IWER, measure each seat's draw calls, triangles and texture uploads per second from `renderer.info`:
  - seats: the Trainer pilot, the Bulwark pilot and the Bulwark gunner
  - maps: Starter Island and Hollow Coast

  Report what the pilot seat adds.
- Make the map cheaper:
  - Skip a redraw and its upload while the map face is outside the view, and when nothing on it has changed.
  - Redraw at once when it comes back into view.
  - Keep 5 Hz while the pilot looks at it.
- Add a URL flag that hides the map screen, for an A/B test on the headsets.
- Keep fixed foveation off by default. The owner's headset check compares it.

**Files.** `src/client/map-display.ts`, `game.ts`, `immersive-mode.ts`, `frame-timing.ts`, `src/shared/protocol.ts`, `docs/guides/headset-playtest.md`.

**Done when.**
- Tests cover the model field and the skipped redraws.
- The ADR reports each seat's numbers before and after.
- The browser regression passes.
- `IMPLEMENTATION_STATUS.md` has a headset check, to fly on each headset and compare with the 6 December numbers (4% and 8%):
  - seats: the Bulwark pilot over Hollow Coast, and the Trainer pilot on Starter Island
  - settings: the map on, the map off, and fixed foveation on

**Deploy.** Protocol change. Deploy the Worker, then confirm that `headset-timing` events in Cloudflare Observability carry the model.

**Done, 13 December.** Claude took the task while Codex's budget was low. Reports carry the headset `model` and, with `?map=off`, `mapHidden` (protocol 31). The map redraws only while its face is in the view frustum and something on it changed. In IWER the map's face sits about 40° right and 40° down, so its corner is in a Quest 3's view while the pilot looks ahead; redraws stop when the pilot looks left, aside or behind. Draw calls, triangles and uploads did not change, because three.js already skipped uploads for the culled face. The pilot seat adds 4–6 draws and about 23k triangles over the Bulwark gunner, 2 of them the map. The emulator cannot say which part costs Quest frames, so the headset check compares the map off and fixed foveation by model. [ADR 68](adr/68-pilot-seat-frame-time.md)

## Parallel runs and ports

Each task runs in its own worktree under `~/wt/`, on the Linux filesystem. Install dependencies with `npm ci --onnxruntime-node-install-cuda=skip`.

| Task | Branch | Room server and preview | Vite dev |
| --- | --- | --- | --- |
| 10.1 | `p10/stats` | 8471 | 8201 |
| 10.2 | `p10/ground-roll` | 8472 | 8202 |
| 10.3 | `p10/airfields` | 8473 | 8203 |
| 10.4 | `p10/sight-cue` | 8474 | 8204 |
| 10.5 | `p10/site-objectives` | 8475 | 8205 |
| 10.6 | `p10/line-up` | 8476 | 8206 |
| 10.7 | `p10/bombing` | 8477 | 8207 |
| 10.8 | `p10/gunner-tools` | 8478 | 8208 |
| 10.9 | `p10/progression` | 8479 | 8209 |
| 10.10 | `p10/pacing` | 8480 | 8210 |
| 10.11 | `p10/mission-page` | 8481 | 8211 |
| 10.12 | `p10/enemy-field` | 8482 | 8212 |
| 10.13 | `p10/frame-time` | 8483 | 8213 |
| Release | `main` | 8443 | 8081 |

The worktree is `~/wt/p10-<name>`, for example `~/wt/p10-stats`. The browser regression and dev-server commands are in the [development guide](guides/development.md).

## Starting a task

**Codex.** Run one at a time, at medium effort. Check the rate-limit fields in `~/.codex/sessions/<date>/*.jsonl` before launching.

```sh
git worktree add ~/wt/p10-stats -b p10/stats main
cd ~/wt/p10-stats && npm ci --onnxruntime-node-install-cuda=skip
codex exec -C ~/wt/p10-stats -s workspace-write -c sandbox_workspace_write.network_access=true \
  -c model_reasoning_effort=medium --add-dir /mnt/c/Users/rdbea/src/vr-flying-game/.git \
  -o ~/wt/p10-stats.result.md "Read docs/phase-10-plan.md and implement task 10.1 only." < /dev/null
```

**Claude.** Start a session in the main repo and say, for example: "Read `docs/phase-10-plan.md` and run task 10.7. Interview me first."

## Release

Release finished tasks one at a time:
1. A Claude session reviews the task's branch, merges it to `main`, and runs the typecheck, the tests and the browser regression on ports 8443 and 8081.
2. It pushes `main` and confirms the GitHub Pages deployment.
3. When server or protocol code changed, it deploys the Worker with Wrangler, checks the health endpoint and runs a one-room two-client check in production.
4. It marks the task done in the status table above and in the [roadmap](ROADMAP.md), and removes the worktree and branch.

When a release changes what the owner can fly, end it with a short playtest note listing what to try on the headsets.

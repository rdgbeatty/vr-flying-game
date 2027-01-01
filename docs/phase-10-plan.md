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
| [10.9 Progression and economy](#109-progression-and-economy) | Interview and creative · Claude | 10.1 playtest data, 10.8 | 64 | Interviewed 21 December; briefs [10.9.1–10.9.8](#1091-one-difficulty) done (protocol 39) |
| [10.10 Theater mission length and pacing](#1010-theater-mission-length-and-pacing) | Interview and creative · Claude | 10.1 playtest data, 10.5 | 65 | Live (protocol 30) |
| [10.11 Mission page by place](#1011-mission-page-by-place) | Creative · Claude | — | 66 | Live |
| [10.12 Enemy airfield look](#1012-enemy-airfield-look) | Creative · Claude | — | 67 | Live |
| [10.13 Pilot-seat frame time](#1013-pilot-seat-frame-time) | Technical · Claude | — | 68 | Done, protocol 31; headset check open |
| [10.14 Fixed-wing handling](#1014-fixed-wing-handling) | Technical · Codex or Claude | — | 72, 73, 75 | Done; throttle-led trim and Assist flight-path hold (ADR 73); Direct fly-by-wire setting and damper fix (ADR 75); headset check open |
| [10.14 follow-up · Pitch and stall recovery](flight-handling-investigation.md#implementation-brief) | Technical · Codex or Claude | 10.14 | 76, 77 | Implemented, headset check open. |
| Headset scene counters | Technical · Claude | 10.13 | 74 | Done, protocol 32 |
| [10.15 Islands as training](#1015-islands-as-training) | Interview and creative · Claude | 10.9.2 | [90](adr/90-islands-training.md) | Live 26 December, headset check open |
| [10.16 Gunner stations](#1016-gunner-stations) | Interview and creative · Claude | 10.8 | 85 | Interviewed 23 December. 10.16.1 laser scope live and approved in the headset, 27 December. 10.16.2 Seeker and 10.16.3 glide bomb station redesigned from the owner's notes and three rounds of drawings, live 29 December (protocol 44). 10.16.4 Kestrel and Portside stations live 30 December (protocol 45). Headset checks open |
| [10.17 Visual pass](#1017-visual-pass) | Creative · Claude | — | 87 | Live 26 December (protocol 40); headset check open |
| [10.18 Checkpoints](#1018-checkpoints) | Interview · Claude | — | [96](adr/96-checkpoints.md) | Live 28 December in all nine Hollow Coast missions and their Veteran versions; headset check open |
| [10.19 Close air support in rounds](#1019-close-air-support-in-rounds) | Interview · Claude | 10.18 | [97](adr/97-fort-rounds.md) | Live 29 December; headset check open |

**Lanes.** Owner decision 17 splits the work three ways.
- **Codex, one run at a time** because of its usage budget: 10.1, then 10.2, 10.3, 10.5, 10.13 and 10.4.
- **Claude with the owner:** 10.6 (a short choice), 10.7, 10.8 and 10.10, then 10.9 once a playtest has produced run stats and 10.8 has a weapon list.
- **Claude, creative, at any time:** 10.11 and 10.12.
- **Either agent:** 10.14, from the owner's 17 December handling review.
- **10.9 briefs:**
  - Codex takes 10.9.1, 10.9.2 and 10.9.7.
  - Claude takes 10.9.3, 10.9.4, 10.9.5, 10.9.6 and 10.9.8.
  - 10.15 starts with an owner interview.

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

## Playtest findings, 18 December 2026

The owner flew solo in the Swift on a Quest 3: Theater strike from 01:38 to 01:52 UTC (completed), then North Field raid until the room was lost at about 02:10. Run IDs `37461359` and `7f8a3a16`. The headset timing reports came from the [Workers Observability API](guides/headset-playtest.md#headset-timing-logs).

- **Handling (10.14).** "The Swift feels much better to fly." The other airframes were not tried.
- **Phugoid.** It is "definitely noticeable and distracting from gameplay." The run shows it after the takeoff at 315 s: at full power with wings level, 134 → 103 → 136 kt over about 33 s while climbing about 840 m. Decision 19 fixes it.
- **Frame timing.** All 175 reports came from one Quest 3 in the Swift pilot seat, with Fixed foveation off and the map on.

  | Setting | Reports | Slow frames | FPS | p95 frame | Update p95 | Render submit p95 |
  | --- | --- | --- | --- | --- | --- | --- |
  | 72 Hz, Balanced (0.82), Theater strike | 135 | 5.1% | 69.1 of 72 | 21 ms | 1.1 ms | 5.6 ms |
  | 90 Hz, Full resolution (1.0), North Field raid | 39 | 12.5% | 79.9 of 90 | 20 ms | 1.0 ms | 5.3 ms |

  - **The main thread is not the limit.** Update and render submission together stay under 7 ms against budgets of 13.9 ms at 72 Hz and 11.1 ms at 90 Hz. The slow frames come from GPU work or the compositor, which Quest Browser doesn't time (`gpuRender` was null again).
  - **The settings were switched mid-session.** From 02:03 the headset ran at **90 Hz** and **Full resolution** from **Controls and comfort**. That is about 1.5 times the pixels with a 20% shorter frame budget. Slow frames rose from 5% to 12.5%, as a GPU-bound load would predict.
  - **The Swift pilot is a little worse than the 6 December Bulwark pilot.** It ran 5.1% slow frames against 4.0%. The two runs used different headsets and seats, so this is not a regression measurement.
  - **The ADR 68 comparison is still open.** No report carried `mapHidden` or Fixed foveation, so this session can't say whether the map or the GPU's fill rate costs the frames. To settle it, fly the Swift pilot seat for two minutes each at 72 Hz and Balanced: as normal, with `?map=off`, and with Fixed foveation on. [Map on and off](guides/headset-playtest.md#map-on-and-off)
- **Room lost mid-flight.** At about 02:10 the North Field raid room disappeared, and the reconnecting client couldn't find it.
  - **The Durable Object restarted.** Rooms live only in its memory. The new instance marked the active run `interrupted` and closed the room sockets with code 1012. The run's last saved batch was at 02:09:51, and the next run began at 02:10:17. This is the only interrupted run in the 30-day archive.
  - **The server was healthy up to the loss.** The last headset report, at 02:09:58, shows a 10 ms peak timer gap, no stalls and no skipped simulation time. Round trip was normal (49–72 ms). No deployment happened then; the last was at 01:14.
  - **The cause is unknown.** `wrangler.jsonc` turns invocation logs off, so Workers Logs keeps no outcome, such as an exceeded CPU or memory limit or an exception. Turning them on would log every WebSocket message and could use up the Workers Free daily log allowance. One server step costs about 0.002 ms, so CPU exhaustion is unlikely. The likeliest cause is a restart by the Cloudflare runtime, which Durable Objects may have at any time.
  - **The Worker now logs a `room-server-start` event with the number of room sockets it closed,** and a `room-tick-error` event if a step throws. The next loss will at least show when it happened and whether our code threw.
  - **Rejoining the room after a restart** would need the room list and missions saved to Durable Object storage. That is a design choice for the owner, not yet planned.

### Second session, 18 December (11:49–11:57 UTC)

The owner flew North Field raid solo in the Swift on the Quest 3 after the phugoid damper (decision 19) went live. Run `78086ad6`, failed on losses to flak.

- **Full power pitches the nose up and holds it.** "Applying full power almost instantly pitches the nose up 20 degrees and locks it there. Fixes the phugoid, but not exactly what I want from a full power 'let's go fast to the objective' arcade-like feel." The model agrees: from level at 130 kt, full power hands-off gives a 9.5° nose-up attitude after 1 s, 17.5° after 3 s and 20° from 10 s, a 19° climb at 128–135 kt, in Direct and Assist alike. The cause is the auto-trim's speed hold (decision 18), which turns all excess thrust into climb; the damper only removed the oscillation around that climb. The Swift's level top speed is 253 kt, against its 130 kt cruise. The owner is reconsidering a fly-by-wire law.
- **Frame timing.** 34 reports, all at 72 Hz and Balanced (0.82), all with `?map=off`.

  | Setting | Reports | Slow frames | FPS | p95 frame (median) | Render submit p50 |
  | --- | --- | --- | --- | --- | --- |
  | Map off | 23 | 3.2% | 70.1 | 17 ms | 4.0 ms |
  | Map off, Fixed foveation | 11 | 4.3% | 69.6 | 21 ms | 4.0 ms |
  | Map on, 17–18 Dec Theater strike (different mission) | 135 | 5.1% | 69.1 | 21 ms | — |

  - Hiding the map helped at most a little, and the only map-on baseline is a different mission. Fixed foveation did not help, so peripheral fill rate is probably not the limit; its reports came later in the run, during the flak fight.
  - Slow frames varied from 3 to 48 per 10-second report within one setting, much more than between settings. What is in view or happening drives them, not the map.
  - `gpuRender` was null again. Without GPU time, these comparisons can't attribute cost.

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
18. **Fixed-wing handling, 17 December.** After flying the Swift in Direct, the owner chose auto-trim in both modes and roll rates by airframe. They also chose heavier roll for the Portside, Bomber and Bulwark, ailerons that soften near the stall, and an automatic rudder in both modes that yields to manual rudder. There is no thrust lapse, because the Swift should behave like a jet, and there is no trim-speed marker. The full-power phugoid was left open. [ADR 72](adr/72-fixed-wing-handling.md)
19. **Phugoid damper, 18 December.** After the playtest, the owner chose a hands-off damper for the full-power phugoid. They had first chosen less Swift thrust, but changed after seeing both options measured. [ADR 72](adr/72-fixed-wing-handling.md)
20. **Throttle-led trim and fly-by-wire Assist, 18 December.** The damper fixed the porpoise, but full power then held the Swift 20° nose-up. The owner wants full power to mean "let's go fast to the objective." They chose the recommendation: in Direct, the throttle leads the trim, so hands-off full power stays level and accelerates. In Assist, a flight-path hold keeps the climb or dive angle the stick leaves. Fixed-wing aircraft start in Direct, because the owner is considering removing Assist. The Swift keeps its 253 kt top speed. This replaces the auto-trim part of decision 18. [ADR 73](adr/73-throttle-led-trim-and-flight-path-hold.md)
21. **Measure before optimizing, 18 December.** The owner wants GPU data before frame-rate work. Headset reports now count draws, triangles, texture uploads and program links, and say why GPU timer samples are missing. A repeatable benchmark flight is deferred, because it needs the pilot to hold still or the flight to take over the view. The owner will install OVR Metrics Tool, but wants something better than USB to get data off the headset. [ADR 74](adr/74-headset-scene-counters.md)
22. **Fly-by-wire in Direct, 18 December.** Acceleration felt good, but levelling out, rolling out of a turn and power changes oscillated. The owner asked for an investigation, and for an option to turn on fly-by-wire controls in Direct. The damper's reference switched with the trim's steady-flight gate and made a pitch buzz; it now uses level-flight acceleration from thrust. A Comfort setting, *Direct fly-by-wire*, runs Assist's flight-path hold in Direct (protocol 33). [ADR 75](adr/75-direct-fly-by-wire-and-damper-reference.md)
23. **Pitch and stall recovery, 19 December.** The owner reversed the requirement to preserve conventional speed stability. Keep acceleration and deliberate stalls. Let an unsustainable climb round off without automatically resuming it when power returns. [ADR 76](adr/76-fixed-wing-pitch-and-stall-recovery.md) · [Implementation brief](flight-handling-investigation.md#implementation-brief)
24. **Progression and economy, 21 December.** The 10.9 interview settled the following:
    - **What credits buy.** Aircraft, pilot weapons, the gunner's handheld tools, and a few upgrades you can feel.
    - **Ownership.** Each upgrade belongs to the seat it improves, and a new gunner owns only the turret.
    - **Difficulty.** Relaxed and Hard go. Harder versions become separate Veteran missions.
    - **Pay.** Each reward pays once. A loss costs only the run. Each mission gets a few challenges.
    - **Prices.** They follow the owner's curve: 85–90% completion buys everything.
    - **Gate.** Hollow Coast opens after Island strike and Crew training.
    - **Aircraft.** The Suited badge goes, and each aircraft gets a job.
    - **Profiles.** Hosted profiles are erased when the new shop ships.
    - **Pilot weapons.** Upgrades are bought per aircraft. Rockets replace the Kestrel's bombs, with about 600 m reach. Every aircraft can buy Armor plate.

    [ADR 64](adr/64-progression-and-economy.md) · [Briefs](#1091-one-difficulty)
25. **The Islands should be the training, 21 December.** "The player should be comfortable with the game mechanics and what targets look [like] before moving on." The owner thinks some Islands missions need to be rethought. See [10.15](#1015-islands-as-training).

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

[ADR 64](adr/64-progression-and-economy.md) prices these items. Since [10.9.3](#1093-the-shop-and-the-gunners-kit), a new gunner owns only the turret and buys the rest. The aids come in [10.9.4](#1094-gunner-upgrades).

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

**Owner choice, 21 December.** [ADR 64](adr/64-progression-and-economy.md) records the answers (owner decisions 24 and 25):
- **What credits buy.** Aircraft, pilot weapons, the gunner's handheld tools, and a few upgrades you can feel, about two to four per aircraft or tool. Support items are not for sale: faster rearm, extra lives, AA on the map.
- **The seat owns it.** Pilot purchases apply when you fly. Gunner purchases apply when you hold the tool. A new gunner owns only the turret.
- **One difficulty.** Relaxed and Hard go.
- **Veteran missions.** These are the harder versions. Each opens after its Standard mission is completed and has its own tile, layout and enemies. They bring heavier AA, AA that outranges the guns, mobile and hidden AA, and more and tougher targets.
- **Pay.** Each reward pays once. A replay pays only for optional objectives skipped before. A loss costs only the run. Each mission gets a few challenges.
- **The price curve.**
  - All aircraft are affordable about 75% of the way through Standard.
  - By the Standard clear, a player owns all aircraft and weapons plus a few minor upgrades.
  - Veteran missions pay for the rest and all the upgrades.
  - 85–90% completion buys everything.
- **The gate.** Hollow Coast opened after Island strike and Crew training. Since [10.15](#1015-islands-as-training) it opens after the last Islands lesson.
- **Aircraft.** The Suited badge and the preselected aircraft go. Each aircraft gets a job, and the Bulwark becomes the all-rounder.
- **Profiles.** Hosted profiles are erased when the new shop ships.
- **The Phase 7 pacing question.** Every player in the room keeps earning the full pay, once per profile. So a solo pilot, two wingmen and a crew all reach their first purchase after about two missions. A crew whose players buy for different seats equips faster.

| Brief | Agent | After | Branch |
| --- | --- | --- | --- |
| [10.9.1 One difficulty](#1091-one-difficulty) | Codex | — | `p10/progression-difficulty` |
| [10.9.2 The Hollow Coast gate and aircraft choice](#1092-the-hollow-coast-gate-and-aircraft-choice) | Codex | 10.9.1 | `p10/progression-gate` |
| [10.9.3 The shop and the gunner's kit](#1093-the-shop-and-the-gunners-kit) | Claude | 10.9.2 | `p10/progression-shop` |
| [10.9.4 Gunner upgrades](#1094-gunner-upgrades) | Claude, creative | 10.9.3 | `p10/progression-gunner` |
| [10.9.5 Aircraft jobs and pilot upgrades](#1095-aircraft-jobs-and-pilot-upgrades) | Claude, creative | 10.9.3 | `p10/progression-aircraft` |
| [10.9.6 Challenges](#1096-challenges) | Claude, creative | 10.9.3 | `p10/progression-challenges` |
| [10.9.7 New enemies](#1097-new-enemies) | Codex | 10.9.1 | `p10/progression-enemies` |
| [10.9.8 Veteran missions](#1098-veteran-missions) | Claude, creative | 10.9.7, ideally 10.9.4 | `p10/progression-veteran` |

- **Ports.** Claude briefs use the 10.9 ports, 8479 and 8209. Codex briefs use 8486 and 8216, so one of each can run at once.
- **ADR.** Each brief adds its AI decisions to ADR 64. Give a brief its own ADR only when its decisions are large.
- **The price curve test.** From 10.9.3 on, `tests/economy.test.ts` checks the owner's price curve against the catalog. Every later brief that adds an item or changes pay must keep it passing.

### 10.9.1 One difficulty

**Agent.** Codex. **Owner decision.** Relaxed and Hard go, and the Difficulty picker with them. Standard keeps three lives.
- **Plan.** Remove `intensity` from `FlightPlan` and from `readPlan`, `normalize`, `withMission`, `fromMission` and `planProblem` in `src/shared/missions/plan.ts`.
- **Server.**
  - Every mission runs on today's Standard values:
    - `aaTuning.standard` in `src/shared/missions/theater/damage.ts`
    - `defenseTuning.standard` in `defense.ts`, which the scripted drones in `src/server/objectives/scripted.ts` also use
    - `outerArmor.standard` in `outer-island.ts`
  - Rename the `hard` AA row to `veteran` and keep it for 10.9.8.
  - Remove the other Relaxed and Hard rows and `aaIntensityHelp`.
- **Keep the catalog's `intensity` field.** It names a mission's rule (`aa`, `drones` or `armor`), and the room reads `'aa'` as a theater mission.
- **Client.** Remove the Difficulty control and `intensityLabels` from `lobby-menu.ts`, `lobby-text.ts`, `settings.ts` and `session.ts`.
- **Run stats.** New runs leave out `intensity`. The report still reads older runs that have it.
- **Tests, benches and scripts that set a difficulty:**
  - `tests/client.test.ts`, `catalog.test.ts`, `damage.test.ts`, `defense.test.ts`, `fly-next.test.ts` and `run-stats.test.ts`
  - `tests/rooms.ts` and `tests/browser.ts`
  - the theater and runtime benches
  - `scripts/quest-probe/replay.ts`
- **Protocol.** Increase `PROTOCOL_VERSION`.
- **Done when.**
  - Typecheck, the Node tests and the browser regression pass.
  - Desktop and IWER screenshots show the briefing without the picker.

**Done, 21 December,** on `main`, by Claude. Protocol 35. Every mission flies Standard: the AA keeps three lives, Outer Island armor halves each hit, and drones keep Standard fire. `StrikeRange` no longer takes a difficulty, and the defense snapshot no longer carries one. `readPlan` ignores a stray `intensity`. Choosing a mission now returns to the briefing, as other missions did. The benches fly Standard, so their AA figures are lower than the Hard runs in earlier ADRs. Typecheck, 322 Node tests and the browser regression pass. Screenshots: `one-difficulty-briefing-desktop`, `one-difficulty-mission-page-desktop`, `one-difficulty-briefing-vr` and `one-difficulty-vr-mission-page` in [phase-10-evidence](phase-10-evidence/).

### 10.9.2 The Hollow Coast gate and aircraft choice

**Agent.** Codex. **After** 10.9.1. **Owner decisions.** Hollow Coast opens after Island strike and Crew training. The Suited badge and the preselected aircraft go.
- **The gate.**
  - `MissionDefinition.after` takes one mission or a list, and `missionOpen` needs every mission in it.
  - Theater strike opens after `strike` and `crew`.
  - The Hollow Coast place card names both missions: "Complete Island strike and Crew training".
  - `placeBranches` in `src/shared/missions/places.ts` and `nextMission` in `plan.ts` handle a list.
- **Aircraft choice.**
  - Remove `suited`, `suggestedAircraft` and the **Suited** badge.
  - When the crew picks a mission, or **Fly next** launches one, the crew keeps its aircraft if they can fly it. Otherwise each seat gets the first aircraft its player owns that can fly it, in Hangar order.
  - When no owned aircraft can fly a mission, the lobby names what the mission needs, from `missionBlocker` ("needs a bomb mount"), instead of an aircraft.
- **The pacing test.** `tests/mission-pacing.test.ts` takes its aircraft from `suited[0]`. Give the test its own table of the aircraft each mission was timed in.
- **Done when.**
  - Client and catalog tests cover the two-mission gate and the aircraft choice.
  - The browser regression passes, with any step that relied on the preselected aircraft fixed.
  - Desktop and IWER screenshots show the Islands and Hollow Coast cards.

**Done, 21 December,** by Claude. No wire change, so the protocol stays at 35.
- **The gate.** `missionsBefore` in `catalog.ts` lists what opens a mission. Supply run also needs Crew training now. It opened from Low-level strike alone, which would have opened Hollow Coast early.
- **Aircraft.** `withMission` holds the aircraft rule for the briefing, for suggestions and for **Fly next**. Accepting a suggestion keeps the aircraft the host has now. A mission only a crewmate's aircraft can fly is no longer greyed out for the host.
- **Checks.** Typecheck, 325 Node tests and the browser regression pass.
- **Screenshots.** In [phase-10-evidence](phase-10-evidence/): `gate-places-locked`, `gate-islands`, `gate-places-open` and `gate-hollow-coast`, each `-desktop` and `-vr`, and `gate-aircraft-desktop`.

### 10.9.3 The shop and the gunner's kit

**Agent.** Claude. **After** 10.9.2. **Owner decisions.** The seat owns its purchases, a new gunner owns only the turret, prices follow the curve, and hosted profiles are erased when this ships.
- **The catalog.**
  - `unlocks` in `src/shared/progression.ts` becomes a catalog of items.
  - Each item has a kind (aircraft, pilot weapon, gunner tool or upgrade), a seat, a price and one line saying what it does.
  - The first items:
    - **Aircraft:** Bulwark, Swift, Kestrel, Portside Gunship and Lantern Bomber. The Trainer is free.
    - **Pilot weapon:** Bombs, which is today's Arcade payload.
    - **Gunner tools:** Designator, Seeker and Glide stick.
  - Upgrades join the catalog in 10.9.4 and 10.9.5, and Rockets join in 10.9.5, once they work. The shop never sells something that does nothing.
- **Ownership by seat.**
  - The room keeps each player's items, as it keeps `player.payload` today.
  - A gunner's handheld tools come from the gunner's own profile. The station's built-in guns come with the aircraft.
  - A clip with no owned tool draws nothing. A desktop key for an unowned tool does nothing.
  - The server refuses an aim message that carries an unowned tool's ray or stick.
  - A pilot's bombs follow the pilot, as they do now.
  - A crew still borrows aircraft from either player ([ADR 21](adr/21-crew-shared-unlocks.md)).
- **The Hangar page.**
  - Items are grouped as Aircraft, Pilot and Gunner, each with its price and line, and the page marks what the player owns.
  - Desktop and VR draw it from the one `LobbyMenu` model.
  - In the interview the owner wasn't sure what "Hangar" meant. The page's name or its home tile should make clear that this is where credits are spent.
- **The price curve test.** `tests/economy.test.ts` models what a crew earns by completing each mission once without chasing extras: the first clear, the objectives and two thirds of the kills, with no time bonuses or challenges. It checks four things:
  1. The cheapest item is affordable after the first two missions.
  2. All aircraft are affordable after the first 75% of Standard missions in tree order.
  3. All aircraft and weapons plus the three cheapest upgrades are affordable at the Standard clear.
  4. Once Veteran missions exist, everything costs 85–90% of all the credits the game pays.
- **Starting prices.** Tune them to the test.
  - Aircraft: Bulwark 250, Swift 400, Kestrel 500, Portside 600 and Lantern 650.
  - Weapons: Bombs 100, Designator 150, Seeker 200 and Glide stick 250.
  - Against today's missions they fit. The model earns 140 after two missions, 2,406 after 13 of 17, and 3,574 at the Standard clear. That covers 2,400 for the aircraft, and 3,550 for the aircraft, the weapons and three 150-credit upgrades.
  - The Bulwark stays the cheapest two-seater, so a crew starts flying together early.
- **Profiles.** Raise the profile schema version, which replaces the hosted profile tables when the Worker deploys (owner approved). Say so in the release note.
- **Files.**
  - Shared and server: `progression.ts`, `src/server/profiles.ts`, `room.ts` and `strike.ts`
  - Lobby: `lobby-menu.ts`, `lobby-text.ts`, `desktop-lobby.ts` and `immersive-menu.ts`
  - Tools: `hand-tool.ts` and the tool views
- **Protocol.** Increase `PROTOCOL_VERSION`.
- **Done when.**
  - Tests cover buying, ownership by seat, a gunner without a tool, a crew borrowing an aircraft, and the curve.
  - The browser regression buys a tool and uses it.
  - Desktop and IWER screenshots show the Hangar and an empty clip.

**Done, 21 December,** by Claude. Protocol 36, profile schema 3. Deploying the Worker erases the hosted profiles.
- **The catalog.** `items` in `progression.ts`, at the starting prices above. `toolItems` maps a gunner weapon to the item that supplies it.
- **Ownership.** `Room.gunnerHolds` decides on the server and `deriveSeat` in the client. If a gunner without the glide stick takes over a station with the glide bomb selected, the turret is selected.
- **The regression.** One first clear no longer buys an aircraft, so `npm run preview:test` starts each new local profile with 1,000 credits. Hosted profiles start with none.
- **Checks.** Typecheck, 334 Node tests, the Worker cases on Wrangler's local runtime and the four browser scenarios pass. The curve earns 140, 2,406 and 3,574 credits.
- **Screenshots.** In [phase-10-evidence](phase-10-evidence/): `shop-briefing-desktop`, `shop-hangar-desktop`, `shop-hangar-vr`, `shop-clips-designator` (Seeker and glide clips empty) and `shop-clips-none`.

### 10.9.4 Gunner upgrades

**Agent.** Claude, creative. **After** 10.9.3. **Owner decisions.** The [ADR 63](adr/63-gunner-tools.md) aids, bought by the gunner. Each must be felt.
- **Turret stabiliser.** The turret holds its aim on a point in the world while the pilot maneuvers. That answers the 6 December finding that the gunner could not hit while the pilot evaded.
- **Lead pipper.** A pip on the turret sight shows where to aim at the target under the ring, worked out from `aimForFlight` and the target's velocity.
- **Laser range.** The laser missile's reach goes from 600 m to about 1.2 km, beyond the AA's 700 m. The dot's colours and the range readout from 10.8.1 already show reach.
- **Long-range glide bomb.** The lock range (480 m) and the glide reach (1,200 m) grow, so the bomb can launch from outside AA range. `glideReach` and the glide cue already show the rule.
- **Where they apply.** Each upgrade works at any station where its owner holds the tool or turret it improves.
- **Catalog.** Add each upgrade with its price, and keep the curve test passing.
- **Done when.**
  - Tests cover each effect, and IWER screenshots show each one.
  - `IMPLEMENTATION_STATUS.md` gets a headset check for the stabiliser while the pilot evades.

**Done, 21 December,** by Claude. No protocol change.
- **The stabiliser.** `TurretHold` corrects the aim before the gunner's input each frame, and `CockpitInput.setAim` moves a held grip's reference with it. In IWER the ring stayed within 1.2 m of its point, 180 m away, through a weave of 22° of bank with 6° of pitch and 9° of heading.
- **The lead pip.** `leadPoint` solves where the round and the target meet. The Portside scope draws the pip too.
- **The two ranges.** `gunnerReach` gives each gunner's laser reach, lock range and glide reach. The server and the client's cues both read it.
- **Checks.** `tests/gunner-upgrades.test.ts` covers each effect, including that the pilot's copy does nothing for the gunner. The pip adds one draw call per eye.
- **Screenshots.** In [phase-10-evidence](phase-10-evidence/): `upgrade-stabiliser-level`, `upgrade-stabiliser-banked`, `upgrade-lead-pip`, `upgrade-long-glide` and `upgrade-laser-range`.

### 10.9.5 Aircraft jobs and pilot upgrades

**Agent.** Claude, creative. **After** 10.9.3. **Owner decisions.**
- Each aircraft gets a job, and the Bulwark becomes the all-rounder that is best at nothing.
- Pilot purchases follow the pilot.
- [ADR 64](adr/64-progression-and-economy.md) records the owner's 21 December review:
  - each pilot upgrade is bought for one aircraft
  - rockets replace the Kestrel's bombs, with about 600 m reach
  - every aircraft can buy Armor plate
  - no guided bomb aimed by the pilot

**Today's pilot weapons.** The Portside pilot has none. Every other pilot has a gun and four bombs. The Kestrel's own missions, Low-level strike and Supply run, load no bombs.

**The upgrades.** A pilot buys each one for one aircraft. It applies when that player flies that aircraft, whichever player supplied it. Handling upgrades are left out while the owner tunes handling (10.14).

| Aircraft | Job | Pilot upgrades |
| --- | --- | --- |
| Trainer | The learner. Free. | Armor plate |
| Swift | Fast solo striker | Ammo drum, Explosive rounds, Armor plate |
| Bulwark | All-rounder two-seater | Armor plate |
| Kestrel | Low and slow, with rockets in place of bombs | Ammo drum, Armor plate |
| Portside Gunship | Orbits a target while its gunner works | Engines, Armor plate |
| Lantern Bomber | Heavy bomber, the toughest | Bomb rack, Heavy bombs, Armor plate |

**Starting numbers.** Tune them after a headset playtest.
- Armor plate: 25% more health
- Ammo drum: 50% more rounds
- Bomb rack: two more bombs
- Heavy bombs: blast radius from 29 m to 40 m
- Explosive rounds: a 4 m burst on each round's impact
- Engines: 20% more thrust

**Rockets.** These are AI starting decisions unless marked.
- **The item.** A pilot weapon bought once, like Bombs. Only the Kestrel mounts it. A Kestrel pilot without Rockets has only the gun.
- **The mount.** Rockets take the Kestrel's bomb slot, so each mission's `bomb` loadout decides whether they load.
  - Decide whether Low-level strike and Supply run now load them, and keep `tests/mission-pacing.test.ts` passing.
- **Flight and damage.**
  - Unguided. They fire in pairs along the nose from pods on the stub wings.
  - A load is eight rockets, each doing about 40 damage with a 6 m blast. One pair kills an AA gun or an armored vehicle (28–48 health). A bunker (72) takes two pairs.
  - They are lost after about 600 m (owner decision).
- **Firing.** The pilot fires with the ADR 62 release control, the throttle-hand trigger, and the weapons plate counts the rockets. The desktop uses the bomb key.
- **The sight.** A rocket pipper on the pilot's sight shows where the pair will land, with the 10.4 green "on target" cue.
- **Code.**
  - Add a `rocket` weapon to `src/shared/weapons.ts`, with its flight on the server.
  - Add rockets to the run stats weapon list.
  - Add the pods to the Kestrel's scene asset.
  - Increase `PROTOCOL_VERSION` if the snapshot or messages change.

**Catalog.** Add each upgrade and Rockets with a price, and keep `tests/economy.test.ts` passing.

**Done when.**
- Tests cover each upgrade's effect, and the rockets' flight, damage, reach and loadout.
- The browser regression passes.
- IWER screenshots show the pods, a pair in flight and the pipper.
- Draw calls are reported before and after the pods.
- `IMPLEMENTATION_STATUS.md` lists headset checks for the rocket sight, Explosive rounds and Armor plate.

**Done, 21 December,** by Claude. Protocol 37: the aircraft snapshot carries `fit`, and strike events carry `blast`.
- **Fitting.** `fittedAircraft` in `src/shared/upgrades.ts` returns an aircraft's definition with a pilot's upgrades. The server flies it, and the client reads its gauges and cues from it.
- **Rockets.** The `rocket` weapon takes the Kestrel's `bomb` slot. `StrikeRange` flies a pair as unguided missiles, and `GunAim.rocket` casts the same flight for the pipper and the weapons plate.
- **Loadouts.** Low-level strike and Supply run load them. `tests/mission-pacing.test.ts` still passes.
- **Draw calls.** 82 before the pods and 83 after, from outside the Kestrel. A pair in flight adds eight across both eyes.
- **Server cost.** In `tests/strike.bench.ts` a step takes 0.0027 ms at the median and 0.0050 ms at the 95th percentile, against 0.0026 and 0.0049 before Phase 10.9.4. The largest snapshot is 4,912 bytes, as before: `fit` is sent only when a pilot has upgrades.
- **Checks.** `tests/pilot-upgrades.test.ts` covers each upgrade, rocket flight, damage, reach and loadout, and that the pipper is green only when a pair would hurt a target. Typecheck, 352 Node tests and the four browser scenarios pass.
- **Screenshots.** In [phase-10-evidence](phase-10-evidence/): `rockets-pods-outside`, `rockets-pipper-on-target`, `rockets-pipper-off-target`, `rockets-pair-in-flight`, `shop-pilot-desktop` and `shop-gunner-desktop`.

### 10.9.6 Challenges

**Agent.** Claude, creative. **After** 10.9.3. **Owner decision.** Two or three challenges per mission. Each pays once and shows on the mission tile and the debrief.
- **The bucket.** Add a `challenge` reward bucket to `src/shared/rewards.ts`, with an id, a label and a rule checked at completion against the run's stats (`src/shared/run-stats.ts`). Example rules:
  - no losses
  - no service
  - every bonus site
  - every target
  - a time to beat
- **Time bonuses.** Today's two time thresholds become challenges, so a tile has one list.
- **Choosing them.** Pick each mission's challenges to suit it. The Islands get simple ones that teach.
- **Display.** The tile shows how many challenges are done out of the total. The debrief lists each one with what it paid.
- **The curve.** Keep the curve test passing.
- **Done when.**
  - Reward and room tests cover each rule.
  - Desktop and IWER screenshots show the tile and the debrief.

**Done, 21 December,** by Claude. Protocol 38: the profile lists its challenges, and the earnings message lists those the run paid for.
- **Rules.** `ChallengeRule` in `src/shared/rewards.ts` has six kinds: a time, no losses, no service, bonus objectives, targets, and the health of what the crew defends. The room keeps the run's facts itself, because the run stats are recorded only where an archive exists.
- **The list.**

| Mission | Challenges |
| --- | --- |
| Training strike | Under 1:30, Under 0:45, No crash or reset |
| Island strike | Under 2:30, Under 1:30, No crash or reset |
| Low-level strike | Under 3:00, Under 1:50, No crash or reset |
| Outer Island strike | Under 3:00, Under 2:00, No crash or reset |
| Crew training | Under 2:30, Under 1:30, No crash or reset |
| Convoy escort | Every scout, Convoy above 75%, No crash or reset |
| Bombing sortie | Under 1:00, Every drone, Bomber above 70% |
| Theater strike | Millbridge yards too, No aircraft lost, Under 12:00 |
| North Field raid | Every target and gun, No aircraft lost, Under 12:00 |
| Valley run | Unseen, with every post, No stop to rearm, Under 11:00 |
| Close air support | Fort never below 80%, Both AA guns, No aircraft lost |
| Search | Every AA gun, No aircraft lost, Under 13:00 |
| Hollow Coast convoy escort | Convoy never below 75%, No aircraft lost, Under 14:00 |
| Convoy interdiction | Every AA gun, No aircraft lost, Under 12:30 |
| Intercept | Gull Field untouched, Every escort drone, Under 12:10 |
| Supply run | Every AA gun, No aircraft lost, Under 14:00 |

- **Display.** Tiles read "1:12 · 2/3 challenges". The debrief has a line for each challenge: what it paid, done in an earlier run, or what it is still worth. It shows in the desktop dialog, the cockpit panel and the lobby.
- **Checks.** `tests/challenges.test.ts` covers each rule, how the room tracks each fact, saving, and the texts. The socket test earns three over the network. Typecheck, 359 Node tests and the four browser scenarios pass, and the curve test is unchanged by challenges.
- **Screenshots.** In [phase-10-evidence](phase-10-evidence/): `challenges-tiles-desktop`, `challenges-coast-tiles-desktop`, `challenges-briefing-desktop`, `challenges-debrief-desktop`, `challenges-debrief-lobby`, `challenges-tiles-iwer`, `challenges-briefing-iwer` and `challenges-debrief-iwer`.

### 10.9.7 New enemies

**Agent.** Codex. **After** 10.9.1. **Owner decision.** Veteran missions are harder because of longer-range AA, mobile and hidden AA, and more and tougher targets.
- **Heavy flak site.**
  - An AA unit that fires from about 1.1 km. That is beyond both of today's answers: the gunner's 480 m turret and the 600 m laser missile.
  - Only the 10.9.4 standoff upgrades or a well-flown run beat it.
  - The map shows its own, larger range ring.
- **Mobile AA.** An AA vehicle that drives a road route between firing positions and stops to fire.
- **Hidden AA.** An AA gun with no marker or map ring until it first fires.
- **Tougher targets.** Armored trucks, and a hardened bunker that takes two glide bombs or laser missiles.
- **Building them.**
  - Add each as a theater unit kind in `src/shared/missions/theater/types.ts`, with its model, health and behaviour.
  - Reuse `AntiAir` and the convoy route code.
  - Show each one in the `runtime-practice` theater.
- **Done when.**
  - Unit tests cover range, movement, reveal and health.
  - The server benchmarks report step time and the worst snapshot size.
  - IWER screenshots show each model, and draw calls are reported.

**Done, 21 December** (protocol 39, with 10.9.8).

- **In the code.** The guns are `flakGuns` in `src/shared/missions/theater/damage.ts`. The presets that missions use, such as `heavyFlak` and `mobileFlak(route, stops)`, are in `places.ts`. A mobile gun has the new `mobile` behaviour.
- **To see them.** In `runtime-practice`, fly to the proving ground beside the runway. All five stand there.
- **Checks.** `tests/veteran.test.ts` covers range, movement, reveal and health.
- **Server cost.** `Room.step` takes 0.05 ms at the 95th percentile in `runtime-practice`, and the largest snapshot is 6.7 KB.
- **Draw calls.** 162–168 in the emulated headset, with every practice unit in view.
- **Screenshots.** In [phase-10-evidence](phase-10-evidence/): `enemies-*`.

### 10.9.8 Veteran missions

**Agent.** Claude, creative. **After** 10.9.7, and ideally 10.9.4 so the standoff upgrades exist. **Owner decisions.** Veteran missions are separate missions that open after the Standard clear, with changed layouts and new enemies. They pay for skipped items and all the upgrades. 85–90% completion buys everything.
- **Order.** Start with **Veteran Theater strike** and **Veteran North Field raid**, then the rest of Hollow Coast. The Islands get no Veteran missions.
- **Each mission.**
  - It has its own catalog entry, with `after` set to its Standard mission, its own theater data and script, and its own rewards and challenges.
  - It sits beside its Standard mission on the place page.
- **Starting rules** (AI decision):
  - the `veteran` AA row, which is today's Hard fire
  - three lives
  - at least one heavy flak site that needs an answer from outside its range
  - mobile or hidden AA
- **Length.** Time each mission with the playtest crew model in `tests/mission-pacing.test.ts`. The 10–15 minute target still applies.
- **Pay.** Set Veteran pay so the curve test's 85–90% check passes.
- **Done when.**
  - Mission and pacing tests pass.
  - The browser regression launches one Veteran mission.
  - IWER screenshots show the new sites.

**Done, 21 December** (protocol 39). All nine Hollow Coast missions have a Veteran version.

| Veteran mission | Crew model | What changes |
| --- | --- | --- |
| Theater strike | 10.6 min | Armored trucks in the Gorge, a hardened bunker and heavy flak on the Table |
| North Field raid | 10.1 min | Hardened fuel on the apron, heavy flak north of the runway |
| Valley run | 9.4 min | Armored relay, heavy flak on the mesa above the Slot, a gun hidden on the canyon floor |
| Close air support | 12.6 min | Armored trucks in every group, heavy flak behind Hook Gully |
| Search | 14.5 min | One vehicle in five is real, heavy flak north of the Needles |
| Coast escort | 13.4 min | Ambushes in another order with armored leads, guns along the road |
| Convoy interdiction | 11.6 min | Armored leads, faster columns, heavy flak by the covered bridge |
| Intercept | 12.3 min | Four tougher bombers to a wave, guns around Kite Pass |
| Supply run | 14.4 min | Another order of stops, heavy flak that reaches the Gorge bench |

- **Valley run** has the same 8.5-minute floor as its Standard mission in the pacing test.
- **Pay.** Everything in the shop costs 85.5% of all the credits in the game.
- **Checks.** 376 Node tests and the five browser scenarios pass. The new `veteran` scenario launches Veteran North Field raid.
- **Server cost.** With every group live at once, `Room.step` takes at most 0.03 ms at the 95th percentile, and the largest snapshot is 4.2 KB.
- **Draw calls.** 156–188 at the new sites in the emulated headset.
- **Screenshots.** In [phase-10-evidence](phase-10-evidence/): `veteran-*`.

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

## 10.14 Fixed-wing handling

**Follow-up open.** Use [the pitch and stall recovery brief](flight-handling-investigation.md#implementation-brief) and [ADR 76](adr/76-fixed-wing-pitch-and-stall-recovery.md). The owner reversed the speed-stability requirement. The remainder of this section records the original completed task, including its historical tests and protocol version.

**Why.** The owner flew the Swift in Direct. At high AoA, its rolls snapped: the nose slid sideways in the roll direction after the stick was centered. Its roll rate also tripled across its speed range. Assist's bank hold rolls the airplane hard through a loop with no input. Every fixed-wing airframe shares one aileron constant, and the heavies start and stop rolling faster than the Swift. Cruising fast needs constant forward stick, because the trim is fixed at the cruise angle of attack. ADR 72 has the causes and the prototype measurements.

**Load into context.** Line numbers are from `main` at commit `21f4b6b`.
- **Read these in full:**
  - `docs/adr/72-fixed-wing-handling.md`.
  - `src/shared/fixed-wing.ts` (200 lines). All of it is in play:
    - `trimFor` (line 23) caches trim values per `aerodynamics` object.
    - `spawnFixedWing` (47), `coefficients` (59) and `departureRelease` (70).
    - `applyMoments` (75–144):
      - the trim law (83–89)
      - the takeoff block (92–111), which stays
      - the Assist roll law (115–117)
      - the turn coordination (118–119), which goes
      - the moment sums (121–124)
      - the implicit rate integration (126–141)
    - `fixedWing` (147–200) computes alpha and beta (164–165) and the forces. It writes `state.aero` (190–195) before calling `applyMoments` (197).
  - `src/shared/flight-state.ts` (48 lines). `FixedWingTelemetry` (line 18) is copied into every snapshot, so add nothing to it. `FixedWingState` (26) gets the new field.
- **Read these parts:**
  - `src/shared/aircraft.ts`:
    - lines 107–124: `FixedWingDefinition['aerodynamics']`
    - 153–162: `trainer`
    - 166–246: `bulwark`, `fortress` (the Portside Gunship), `bomber` and `swift`
    
    The Bulwark spreads `...trainer`, so today it shares the Trainer's `aerodynamics` object; give it its own.
  - `src/shared/runway.ts`:
    - lines 27–64: `checkRunwayContact` and `clearAirData`. A touchdown zeroes `aero.sideslip`.
    - 85–140: `rollAlongRunway`. Lift-off creates `state.takeoff` at line 137.
  - `src/shared/flight-math.ts` (59 lines): `clamp`, `radians`, `rotateVector`, `orientationFromEuler`, `bankAngle` and `KNOTS_PER_MPS`.
  - `src/server/room.ts`:
    - lines 107–130: `aircraftSnapshot` spreads `state.aero` onto the wire (line 128).
    - 985–1021: the step. The autopilot, boundary recovery and Heading Hold substitute the command and force `state.assist` on.
    - 1079–1099: `lineUp` rebuilds `aero`.
  - `src/server/straight-level.ts` lines 39–53: the autopilot reads `trimFor().cruiseAngle` and `cruisePower`, so keep both fields.
  - `tests/flight.test.ts`: lines 1–27 (the fixture and `advance`) and the existing tests named under **Done when**.
  - `tests/flight.bench.ts`, run as in `docs/guides/development.md` line 11.
- **Skip client code.** The client draws server snapshots through `src/client/snapshot-playback.ts`, never imports `fixed-wing.ts` or `runway.ts`, and never steps the model.

**Conventions.** The old sideslip bug was a sign error, so check every new term against these:
- **Axes.** Body axes are +X right, +Y up and −Z forward. `angularVelocity` is `[pitch, yaw, roll]` about +X, +Y and +Z:
  - positive pitch raises the nose
  - positive yaw moves the nose **left**
  - positive roll raises the **right** wing, a left roll
- **Sideslip.** `beta = asin(dot(airDirection, right))` is positive when the relative wind comes from the right.
- **Bank.** The `bank` that `fixedWing` passes (`atan2(right[1], up[1])`) is positive for a left bank.
- **Commands.** `command.roll` +1 is right stick, `command.pitch` +1 is aft stick and `command.yaw` +1 is right rudder. Direct uses `rollSurface = -command.roll`.
- **Moment scaling.** Each moment is a coefficient times `q·S·chord / I_pitch`, `q·S·span / I_yaw` or `q·S·span / I_roll`. Rate damping is integrated implicitly with the nondimensional rate `rate · length / (2V)`.

**AI decisions.** A prototype measured these settings. Tune within the **Done when** limits, and record any change in ADR 72.
1. **Roll rate by airframe.** Add `maxRollRate` (radians per second) to `aerodynamics`: Swift 150°/s, Trainer 100°/s, Bulwark 85°/s, Portside 45°/s and Bomber 40°/s. In `applyMoments`, replace the shared aileron constant 0.095 with `aileron = maxRollRate · 0.40 · span / (2 · max(V, cruiseSpeed))`. The steady rate is `(aileron / 0.40) · 2V / span`, so it grows with airspeed up to `maxRollRate` at cruise speed and holds above it. Keep the roll damping coefficient at 0.40.
2. **Heavier roll.** `inertia` is `[pitch, yaw, roll]`. Set the Bulwark to `[1250, 3500, 2100]`, the Portside to `[3600, 30700, 25600]` and the Bomber to `[5700, 79200, 69700]`; leave the Trainer and Swift unchanged. The roll time constant at cruise is `I_roll / (0.1 · ρ · V_cruise · S · span²)`, which gives 0.22, 0.30 and 0.40 s. Yaw inertia stays about 1.05 × (roll + pitch), so the inertia-coupling terms stay physical. Mass and pitch inertia don't change.
3. **Ailerons soften near the stall.** `rollAuthority = authority · (1 − 0.4 · smoothstep((|α| − 0.84 · criticalAngle) / (0.16 · criticalAngle)))`. Aileron power falls to 60% between the stall warning and the critical angle, and the existing separation loss continues beyond it. Only the aileron moment uses `rollAuthority`; the elevator and rudder keep `authority`.
4. **Sideslip roll.** In the roll moment, replace `- 0.018 * beta` with `+ 0.06 * beta`, so wind from the right raises the right wing.
5. **Automatic rudder in both modes.**
   - In `fixedWing`, before line 191 overwrites it, compute `betaRate = (beta − state.aero.sideslip) / dt`, clamped to ±2 rad/s, and pass it to `applyMoments`.
   - `autoRudder = (1 − |command.yaw|) · clamp(−(36·β + 9.6·betaRate) / max(q·S·span / I_yaw, 1), −0.08, 0.08)`. That is a sideslip loop at 6 rad/s with 0.8 damping, fading out as the pilot adds manual rudder.
   - `yawMoment = −0.035·command.yaw·authority − 0.10·β + autoRudder`. Remove `coordinatedRate` and `coordination`. Don't model adverse yaw.
6. **Assist roll law.** Pass `up[1]`, the world height of the body up axis, to `applyMoments`.
   - `hold = smoothstep((up[1] − 0.25) / 0.3)` and `assistRate = min(maxRollRate, 90°/s)`.
   - `toBank = clamp(3 · (−command.roll · bankLimit − bank), −assistRate, assistRate)`.
   - `wanted = hold · toBank + (1 − hold) · (−command.roll · assistRate)`.
   - Invert the roll model: `rollSurface = clamp((8 · (wanted − rollRate) + rollDamping · rollRate) / max(rollAccel, 1e-6))`.
     - `rollAccel = q·S·span / I_roll · aileron · rollAuthority`
     - `rollDamping = q·S·span / I_roll · 0.40 · span / (2V)`
   
   Past about 65° nose-up, or inverted, the Assist stick commands roll rate. Assist holds bank again once the airplane is upright.
7. **Auto-trim in both modes.**
   - **State.** Add `trimSpeed: number` to `FixedWingState`, not to `aero`. `spawnFixedWing` sets it to `cruiseSpeed`. `rollAlongRunway` resets it to `cruiseSpeed` where lift-off creates `state.takeoff`, which covers runway spawns, touchdowns, service and line-up.
   - **Cache.** Extend the `trimFor` cache with `stallSpeed` (1 g at the critical angle) and `maxLevelSpeed` (level flight at full power), each computed once.
   - **Trim law.** Replace lines 85–88 with `powerFraction = clamp(power / levelPower(trimSpeed), 0, 1)` and `cruiseTrim = levelAlpha(trimSpeed) − radians(0.6) · (1 − powerFraction)`.
     - `levelAlpha(v) = (W / (q(v)·S) − zeroAngleLift) / liftSlope`
     - `levelPower(v) = q(v)·S·(parasiteDrag + inducedDrag·CL²) / maxThrust`, with `CL = W / (q(v)·S)`
     
     The takeoff block keeps using `cruiseTrim`. During takeoff `trimSpeed` is the cruise speed, so departures behave as before.
   - **Follower.** It runs in `fixedWing` before `applyMoments`, only while `state.takeoff` is undefined. Read the previous step's `state.aero.loadFactor` as `n` before line 192 overwrites it.
     - `agree` is true when `command.pitch < 0` and `speed > trimSpeed`, or when `command.pitch > 0` and `speed < trimSpeed`.
     - `gate = agree ? smoothstep(|command.pitch| / 0.04) · (1 − smoothstep((|n − 1| − 0.3) / 0.3)) · smoothstep((up[1] − 0.4) / 0.2) : 0`.
     - `trimSpeed += (speed − trimSpeed) · (1 − exp(−dt / 2.5)) · gate`.
     - At idle, `idle = 1 − smoothstep(power / 0.15)`. While `trimSpeed > glideSpeed`, apply `trimSpeed += (glideSpeed − trimSpeed) · (1 − exp(−dt / 8)) · idle`.
     - Clamp `trimSpeed` to `[1.3 · stallSpeed, maxLevelSpeed]`.
   - **Server commands.** The autopilot, recovery and Heading Hold feed the same follower. They fly near cruise speed, so leave that unless a test shows drift.
8. **Per-step cost.** Allocate nothing per step, because the server steps every aircraft at 30 Hz. `smoothstep(t)` clamps `t` to [0, 1] and returns `t²(3 − 2t)`.

**Out of scope.** The phugoid damper and thrust lapse (ADR 72, **Open**); a trim control or trim-speed marker; pitch response at speed; client prediction of the pilot's own aircraft; helicopters; aircraft mass and performance.

**Files.** `src/shared/fixed-wing.ts`, `flight-state.ts`, `aircraft.ts` and `runway.ts`; tests in `tests/flight.test.ts`; `docs/adr/72-fixed-wing-handling.md`; `IMPLEMENTATION_STATUS.md`.

**Test helpers.** Most checks start from level 1 g flight at a chosen speed. A positive `bank` is a left bank.

```ts
function level(archetype: Archetype, knots: number, assist: boolean, bank = 0): FixedWingState {
  const definition = aircraftDefinitions[archetype] as FixedWingDefinition;
  const c = definition.aerodynamics;
  const state = spawnFixedWing({ id: archetype, archetype, heading: 0, position: [0, 3000, 0] }, definition);
  const v = knots / KNOTS_PER_MPS, qS = 0.5 * 1.225 * v * v * c.wingArea;
  const cl = c.mass * GRAVITY / (qS * Math.cos(bank));
  state.velocity = [0, 0, -v];
  orientationFromEuler((cl - c.zeroAngleLift) / c.liftSlope * Math.cos(bank), 0, bank, state.orientation);
  state.power = state.throttle = Math.min(1, qS * (c.parasiteDrag + c.inducedDrag * cl * cl) / c.maxThrust);
  state.assist = assist;
  return state;
}
```

The auto-trim check uses a simple pilot. Start with the Swift level at 130 kt, then fly 30 s hands-off at full power. Set `h0` to the current height plus 60 m and fly 40 s like this, starting with `throttle = 1` and `integral = 0`:

```ts
const stick = clamp((clamp((h0 - y) * 0.25, -15, 15) - vy) * 0.035 - pitchRate * 0.25);
if (knots > 155 || throttle < 1) {
  integral = clamp(integral + (160 - knots) * 0.0006);
  throttle = clamp(0.45 + (160 - knots) * 0.03 + integral, 0, 1);
}
```

**Done when.**
- New tests in `tests/flight.test.ts` pass. The figures in brackets are today's model, then the prototype.
  - **Direct high-AoA roll (the reported snap).** Fly the Swift in Direct, level at 100 kt and full power. Hold 0.8 aft for 1.2 s, add full right aileron for 0.8 s, then center the aileron for 0.8 s with the pull held.
    - Sideslip stays under 3° [10.3°, 1.6°].
    - AoA stays within 2.5° of its value when the roll starts [it falls 5.4°, then 1.9°].
  - **Rates.** In Direct, full aileron from level 1 g:
    - the steady rate at cruise and at 1.5× cruise is within 5% of `maxRollRate` for every airframe
    - at 1.3× stall speed, it is within 15% of `maxRollRate · V / cruiseSpeed`
  - **Roll response.** At cruise, the time to 63% of the steady rate is:
    - at most 0.20 s for the Trainer [0.17]
    - at most 0.23 s for the Swift [0.20]
    - 0.24–0.30 s for the Bulwark [0.27]
    - 0.30–0.37 s for the Portside [0.33]
    - 0.39–0.47 s for the Bomber [0.43]
  - **Aileron fade.** Fly the Swift in Direct at 90 kt and full power. After 1.5 s of full aft stick (AoA at least 15°), the peak full-aileron roll over 1.2 s is at most 65% of a 1 g roll at that airspeed [prototype 59%].
  - **Sideslip roll sign.** Start level at 100 kt with the velocity turned 5° so that the wind comes from the right. Hold full right rudder, which takes out the automatic rudder, with no aileron. After one step the roll rate is positive (the right wing rises).
  - **Automatic rudder.**
    - Fly each airframe at cruise in Direct at full power, with full right aileron and 0.7 aft for 3 s: sideslip stays under 3° [prototype at most 2.1°].
    - In the Swift at 130 kt, a 0.5 s full-rudder pulse leaves no opposite sideslip beyond 1.5° after release [5.1°, none].
    - Full manual rudder for 2 s at 100 kt still reaches at least 15° of sideslip [22.6°, 22.6°].
  - **Assist.**
    - Swift at 160 kt and full power, 4 s of full aft stick with no roll input: peak roll rate under 5°/s [197, 0].
    - Swift at 130 kt and full power, full right and full aft stick for 6 s: no left roll faster than 25°/s after the first 0.5 s [148, 17].
    - Each airframe, full stick from wings level at cruise and at 1.5× cruise:
      - it reaches 90% of `bankLimit` with at most 2° of overshoot
      - the two capture times are within 15% of each other
      - it returns within 2° of level within 1.2 s of release
      
      [Prototype: Swift 0.63 s; Bomber 0.90–1.00 s; overshoot at most 0.9°.]
  - **Auto-trim, in Direct and in Assist.**
    - **Level-off.** With the pilot above, the mean absolute stick over the last 15 s is under 0.015 [0.056, 0.005]. Then 30 s hands-off at the final power stays within 8 kt of 160 kt and within 60 m of height [138 kt and 186 m; 156 kt and 31 m].
    - **Hard turn.** Swift at 130 kt and full power, full right and 0.7 aft for 6 s: `trimSpeed` moves less than 2 kt.
    - **Hands-off.** 30 s hands-off at full power leaves `trimSpeed` unchanged.
    - **Slow flight.** The Swift starts at 100 kt on 12% power and holds height with back stick down to 62 kt. `trimSpeed` never falls below 1.3× stall speed. When the stick is centered, speed rises within 3 s.
  - **Idle and spiral.**
    - Hands-off at idle from cruise, the Swift settles at 85–92 kt [prototype 88].
    - In Direct, with `trimSpeed` set to the flight speed, hands-off from 20° of bank at 80, 130 and 180 kt: the bank after 30 s is 5–25° [180 kt today diverges to 49° in 20 s; prototype 23°, 12° and 10°].
- **Existing tests.** They pass. The Direct 360° roll test may need its 4 s window widened to 5 s, because the Trainer now rolls at 100°/s; keep its other assertions. The takeoff, departure, glide, stall and landing tests pass unchanged.
- **Checks.** `npm run typecheck`, `npm test` and the browser regression pass. Report the `tests/flight.bench.ts` p50 and p95 before and after.
- **ADR 72.** The prototype column is replaced with measured values.
- **Headset check.** `IMPLEMENTATION_STATUS.md` gets one to fly:
  - In the Swift in Direct, hard rolls at high AoA in a turn: the nose doesn't slide after the stick is centered, and rolls at 100, 160 and 200 kt feel alike.
  - The roll feel of each airframe: the Bulwark is slower than the Trainer, and the Portside and Bomber are slow to start and stop.
  - From a full-power climb, push to level and accelerate to 160 kt. The stick should come back to center within about 15 s, and hands-off should hold speed. Chopping the power should drop the nose.
  - The ailerons soften at the stall warning.
  - Manual rudder still slips the aircraft.
  - For the open phugoid decision, fly the Swift at full throttle hands-off for a minute. Note whether the 33 s porpoise (90–160 kt, nose up to 35°) is noticeable.

**Deploy.** Only the server steps the model. The snapshot doesn't change, so `PROTOCOL_VERSION` stays 31. Release the client and the Worker together as usual, and deploy the Worker with Wrangler.

## 10.15 Islands as training

**Agent.** Claude. An interview, then mission design. **Owner decision.** 25. **After** 10.9.2, which sets the Hollow Coast gate.

**Why.** From the 10.9 interview: "I think some of the Island missions need to be rethought … The idea is that the Island should be the tutorial / Training, and right now I'm not sure it fits that mark. The player should be comfortable with the game mechanics and what targets look [like] before moving on."

**Live, 26 December.** The owner read a report, approved its redesign, and added a flak lesson. [ADR 90](adr/90-islands-training.md) records the design.

- Six lessons in order: First strike, Line up and kick, Time on target, First bombs, First flak, and Bomb, gun or rearm. Hollow Coast opens after the last.
- Convoy escort is longer, comes in three waves, and has its own enemy gun trucks.
- Crew training, Island strike, Bombing sortie and Endless defense are archived to practice games.
- Protocol 41.

**Left.** The [headset check](../IMPLEMENTATION_STATUS.md#phase-10-headset-playtest). The owner said more changes to the lessons may follow. Taking off from a runway, and how a gunner learns a tool they have just bought, are still not taught.

## 10.16 Gunner stations

**Agent.** Claude. **Design.** [ADR 85](adr/85-gunner-stations.md). **After** 10.8.

**Why.** The handheld tools feel like infantry gear, "a pistol shape and being attached to nothing". Fittings that belong to the aircraft replace them, heavy to arm and light to fire.

**Order.** The laser scope goes to a headset playtest before the next fitting starts, because all three share its haul and its catch.

### 10.16.1 Laser scope in the Bulwark

**Live.** Pull the yellow handle down, steer with a grip, fire with its trigger, let go and the beam stays. The owner flew it on 27 December: "excellent". Visible triggers, missile shapes, zoom keys and a push marker followed from [their notes](adr/85-gunner-stations.md#after-the-first-headset-flight).

### 10.16.2 Seeker

**Live, 29 December,** headset check open. Protocol 44. Two earlier versions were flown on 27 December. The Seeker's eye is the lid over its FIRE button on the yoke. The turret aims it, it holds its lock while the guns point elsewhere, and DROP LOCK lets go. [How it works](adr/85-gunner-stations.md#the-seekers-eye)

### 10.16.3 Glide bomb station

**Live, 29 December,** headset check open. Protocol 44. It replaces the console flown on 27 December. A headpiece and the box in the sill open together, which arms the bomb. Pulled to the face, the headpiece puts the gunner in the bomb. The bomb leaves straight ahead, with its range always in view. [How it works](adr/85-gunner-stations.md#the-glide-bomb-station)

**Live, 1 January,** headset check open. After a hit the gunner watches it from beside the target, and held sticks have no dead zone. [ADR 100](adr/100-watch-the-bomb-hit.md)

### 10.16.4 The other stations

**Live, 30 December,** headset check open. Protocol 45. The Kestrel's laser scope lies in the dash with the Seeker beside it. The Portside's gunner holds the window gun by its grips, hauls a handle to load the cannon, and hauls a screen out of a box for the laser. The handheld designator and Seeker are gone. [How it works](adr/85-gunner-stations.md#the-kestrels-dash)

## 10.17 Visual pass

**Why.** The owner wanted the game to look finished and to have a look of its own, with VTOL VR and Ultrawings as the bar for quality.

**Done, 26 December.** Three rounds of mockups, then the whole game in one branch: land, sea, sky, six aircraft with a cockpit each, crew figures, enemies, effects and both training islands. Decisions, budgets and the bake are in [ADR 87](adr/87-visual-pass.md).

**Left.** The [headset check](../IMPLEMENTATION_STATUS.md#phase-10-headset-playtest), and a frame-time measurement on a Quest 2.

## 10.18 Checkpoints

**Why.** Three lives could end a 20-minute game in its last minute, and dying was the fastest way to rearm. The rules and their reasons are in [ADR 96](adr/96-checkpoints.md).

**Live, 28 December.** Theater strike and North Field raid came first, then the other seven Hollow Coast missions, all with their Veteran versions. Supply run lost its time limit.

**Left.** The [headset check](../IMPLEMENTATION_STATUS.md#phase-10-headset-playtest).

## 10.19 Close air support in rounds

**Agent.** Claude. **Depends on** 10.18. **Owner decisions.** In [ADR 97](adr/97-fort-rounds.md), with the recorded flights behind them.

**Live, 29 December.** Four separate waves that wait for the crew, a fort that is repaired after each one, an alarm, a banner for every wave, and a waypoint that follows the leading truck. Both versions.

**Also live, 29 December.** The Hollow Coast **Convoy escort** sends its four ambushes one at a time. Each beaten one repairs the convoy and saves a checkpoint, with the same alarm and waypoint. Both versions. [ADR 97](adr/97-fort-rounds.md#convoy-escort)

**Left.** The [headset check](../IMPLEMENTATION_STATUS.md#phase-10-headset-playtest).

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
| 10.14 | `p10/handling` | 8484 | 8214 |
| 10.15 | `p10/islands-training` | 8485 | 8215 |
| 10.16 | `p10/gunner-stations` | 8487 | 8217–8219 |
| 10.17 | `visual/pass` | 8443 | 8195 |
| 10.18 | `p10/checkpoints` | 8488 | 8218 |
| 10.9 Codex briefs | `p10/progression-<name>` | 8486 | 8216 |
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

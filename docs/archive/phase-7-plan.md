# Phase 7 proposal — Missions, progression and replayability

> Archived Phase 7 proposal. See the [missions guide](../guides/missions.md) for the shipped progression flow and the [roadmap](../ROADMAP.md#earlier-playtest-follow-ups) for remaining follow-ups.

**Phase 7 design.** Phase 7 turns the existing sorties into a cooperative arcade roguelite. A sortie is short enough to retry, and what each player earns gives them more choices the next time they fly. Two friends can change missions, aircraft and roles while the same room invite still works. The owner decisions below update the progression and access rules in the original [Phase 7 brief](PLAN.md#phase-7--mission-framework-progression-and-replayability).

## Status

Delivery step 1 is complete. Two profiles earn and keep credits from the starter sortie, buy unlocks, and recover a profile in another browser. Step 2 now has separate catalogs and a briefing, flight, and debrief in the same room. A guest can suggest a mission the host confirms and offer their own aircraft. Either player can fly anything a crewmate has unlocked for that sortie. [Progression ADR](../adr/11-personal-sortie-progression.md) · [Briefing ADR](../adr/18-briefing-room-lifecycle.md) · [Shared unlocks ADR](../adr/21-crew-shared-unlocks.md)

Step 4 adds the Swift, Outer Island strike, an unscored Arc repeater drill, and Arcade unlocks for the Kestrel, Portside Gunship and Lantern Bomber. Physical-headset timing and pacing remain playtest gates. [Outer Island ADR](../adr/20-outer-island-expansion.md)

Sorties and missions are now one list. Missions open by completing the one before on a tree, credits buy only aircraft and weapons, and rewards are paid once per profile in buckets. Owner decision 7 is settled: no mission requires a gunner station, and on the defense missions a wingman flies behind the lead to cover it. [Mission tree ADR](../adr/31-mission-tree.md)

## Owner decisions

1. **Save progression per player.** Destroyed targets and completed objectives earn credits. Completing the mission grants a separate bonus. Each player spends their balance on the branch they prefer and carries their remaining credits and unlocks across rooms and play sessions.
2. **Open the hangar gradually.** Start with simple aircraft, weapons and missions. Let rewards open faster or more complex aircraft, additional weapons and more involved missions. Expand the environments with larger maps and introduce distinct unarmored, armored and bunker/structure targets.
3. **Let players bring their unlocks to a crew.** Either player can suggest a mission, including one the host has yet to unlock. Each player chooses their own eligible aircraft or a seat aboard a shared aircraft that either crewmate has unlocked. The host confirms the mission and the players ready up individually.

4. **Keep aircraft, weapons, seats, maps and missions as separate systems.** Plan for more of each: larger maps beyond the introductory island, larger aircraft with more seats and seat types, and more weapons. Almost any aircraft should be able to fly almost any mission, with few exceptions.
5. **Choose Arcade or Sandbox when creating a game, and steer players toward Arcade.** Sandbox practice stays available for this testing phase but bypasses progression and will likely be removed as the game matures. *Superseded by [ADR 23](../adr/23-briefing-hub.md): players no longer see Sandbox.*
6. **Start step 2 with the room lifecycle and host choice.** The host chooses the mission and aircraft in a briefing, players take seats and ready up, and a debrief returns the crew to the briefing in the same room.
7. **Let solo players fly every mission in their favorite aircraft.** A solo player can fly every mission in an aircraft they can fly alone, even a single-seater. Some aircraft are designed for a crew of two and do not need to be fully playable by one person.

## Two flights that should feel different

**A first evening.** Two new players choose between trainer practice and a short island sortie. Each takes a trainer with one familiar fixed gun. Clearing a pair of marked robots teaches flying and aiming. The debrief shows the rewards for those targets, the objective and the completion bonus, then previews the next unlock. If they clear only the first target, both keep the points earned while flying together. The next sortie begins with fresh aircraft.

**A friend brings a gunship.** A new host invites a returning player who owns Convoy escort and the Portside Gunship. The guest suggests the mission and offers the aircraft. The host sees **Convoy escort · Shared by your crewmate**, accepts it, and chooses **Pilot**. The guest chooses **Side gunner**. Both ready up, and only then does the convoy start moving. In the debrief the host sees their personal earnings, their next unlock, and that the gunship is available again while its owner plays with them. On a later solo visit their own hangar opens with the progress they earned.

Once an eligible shared aircraft is available, solo **Assisted Crew** follows the existing seat-hopping rules. A player can fly the approach and hand off straight-and-level flight to take the gunner seat. The human pilot handles mission turns, gates and delivery. The Portside Gunship’s existing pilot-selected Route Assist remains a separate control. [Assisted Crew decision](../adr/08-assisted-crew.md) · [Gunship decision](../adr/03-flying-fortress.md)

## Build on the current game

| Experience | Carry into Phase 7 | Present to the crew |
| --- | --- | --- |
| Strike Squadron | Two independent trainers, four shared ground targets, existing team score | Each pilot can choose a different target. Both see the remaining count. |
| Attack Crew | Bulwark and Kestrel helicopter variants, with independent pilot and gunner controls | Choose the airframe before taking seats. The briefing explains each station’s contribution. |
| Portside Gunship | Moving convoy, side station and shared escort outcome | Pilot sees convoy progress. Gunner sees the friendly marker and approaching scouts. |
| Lantern Bomber | Checkpoint, payload, exit, defensive waves and hull loss | Pilot sees the next gate. Gunner sees the wave and hull. Endless defense stays available as a score challenge. |
| Flight practice and range | Existing practice layouts, replenishing range targets and immediate retry | A new profile can always practice with the starter trainer. Open practice for additional aircraft, weapons and roles as they become available personally or through a crewmate. |

The plan in the briefing defines the seats and aircraft for each attempt. The strike system resolves target damage, convoy outcomes, bomber waves and per-run score. The host is the first connected player still in the room, and reconnecting grants a fresh player ID. Local Node and the hosted Cloudflare Worker use the same room implementation. Before tuning Phase 7, use a hosted headset sortie to check input, connectivity and frame timing. [Room](../../src/server/room.ts) · [Strike system](../../src/server/strike.ts) · [Mission catalog](../../src/shared/missions/catalog.ts) · [Room hosting decision](../adr/10-cloudflare-room-server.md)

## Proposed progression for the first playtests

Use one spendable balance, **credits**, with visible purchase prices. The first playtest pays 60 credits for a completed Training strike and offers three 40-credit choices: the Arcade payload weapon, the Bulwark and its crew sortie, or the four-target Second Shift mission. The remaining balance carries over to the next purchase. Prices and the content order are playtest values. A veteran’s invitation can introduce advanced content earlier at the beginner’s discretion.

| Step | What the player learns | Content to test |
| --- | --- | --- |
| First flight | Fly, aim and identify one objective | Starter island, trainer, fixed gun, unarmored practice robots and a single target group. Show one upcoming unlock. |
| First unlocks | Coordinate with a partner or use a second weapon | Introduce the Bulwark and its gunner seat early. Unlock a second target group and a simple arcade payload in separate steps so the crew learns one thing per sortie. |
| More speed and space | Manage a faster approach and choose between objectives | Add one faster fictional single-seater and a second, larger map with separated landmarks. Introduce armored robots with a distinct silhouette, shield indicator and different arcade hit response. Trial a fictional stun pulse that briefly pauses a moving robot. |
| Specialist sorties | Share responsibilities across several objectives | Introduce the Kestrel, Portside Gunship and Lantern Bomber through their respective missions. Add a marked fictional bunker/structure objective with visible stages. Teach a new weapon, moving escort or defensive wave individually before combining them. |

Give each mission a map ID, playable bounds, spawns, compatible aircraft/loadouts and objective locations. Keep the first island compact. On the second map, place objectives so a faster aircraft has room to maneuver and crews spend little time flying toward an empty horizon. Load the selected map and reuse scenery at distance. Test both map switching and frame timing before adding a third map. Use fictional target classes and readable game effects. Weapon families, the full roster and exact damage values are a separate design discussion.

## Personal rewards and saves

- **Proposed co-op split.** Each participating pilot or gunner gets the full value of a crew accomplishment in their own profile. Either station can make the final hit. A late joiner earns from taking a seat forward. A spectator earns nothing while watching. Switching seats or reconnecting as the same player cannot collect an event twice.
- **Worked example.** At illustrative values, two targets worth 10 each, a cleared objective worth 20, and a completion bonus of 20 give each participating player **60 points**. Losing the sortie after one target still saves **10** each. Show these three lines in the debrief alongside each player’s own total and next unlock. New runs have fresh reward opportunities. For free practice, propose one-time lesson rewards and label repeat range drills as unscored. In endless defense, eligible targets and wave objectives can pay out as they happen.
- **Player identity.** Propose a server-issued anonymous profile remembered by the browser, with an optional private recovery code for moving between a headset and PC. A shared headset should allow choosing between local profiles. Keep the recovery credential out of invite links, snapshots and diagnostics. Use the profile ID for progression and the existing connection ID for current seat ownership. A room invite by itself grants access to the room only.
- **Durable awards.** Give each sortie attempt a globally unique ID. When the server confirms a rewarded target, objective or completion, write its unique event ID, each eligible profile’s point change and any newly earned unlocks together. Replayed inputs, delayed hits, retries and reconnects must yield one durable award per player and event. A legitimate new wave or respawn in a scored mission gets its own target identity. Record at reward events, outside the flight tick’s critical path. Show an award as saved after the write succeeds. If saving is unavailable, communicate it, retry idempotently while the room is alive and offer unscored practice before starting another scored sortie.
- **Storage proposal.** Use the existing SQLite-backed Cloudflare Durable Object for hosted profiles and a local SQLite file for Node. Both run the same award rules. Keep profile data across room expiry, deployments and service restarts. Verify schema migration, recovery, save size and provider-enforced $0 limits for storage, compute, logs and backups before hosted rollout. Cloudflare documents that Free-tier operations fail when a limit is exceeded. [Room hosting decision](../adr/10-cloudflare-room-server.md) · [Hosting constraint](../../AGENTS.md#hosting-and-billing-constraint) · [Cloudflare Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)

## How a crew chooses a mission and equipment

| Choice | What both players see | Rule the server enforces |
| --- | --- | --- |
| Mission | **Available to you**, **Shared by your crewmate**, and a compact **Next unlock** preview | Either player can suggest an available mission. The host can confirm one unlocked by either participating player. |
| Separate aircraft | **Fly my aircraft** lists each player’s own compatible aircraft and weapons | Each player chooses their own loadout. Two pilots can fly different compatible aircraft on the same mission. If a player lacks a compatible aircraft, explain why and offer an eligible shared seat or another mission. |
| Shared aircraft | One aircraft card identifies who is offering it and has separate **Pilot** and **Gunner** buttons with occupancy | Either owner can offer the aircraft and either player can take either open role. For the first playtest, let the owner equip compatible weapons they have unlocked and let either assigned operator use them during the sortie. |
| Ready and replay | One summary shows the mission, map, aircraft, both seat choices and who is ready | Check access and seat compatibility again at launch. A change of mission, aircraft or loadout clears readiness. Joining a friend grants access for that sortie. Permanent unlocks come from the player’s own progress. |

If the only player supplying a required unlock leaves **before launch**, keep valid choices and explain which mission or aircraft needs replacing. If they leave **in flight**, honor the launched configuration until the sortie ends and apply the existing vacant-seat behavior. Recheck availability for the next launch, including Retry. Host handoff changes who confirms the selection. Each profile keeps its own earnings.

## Delivery order and playtest gates

### 1. Prove that a starter sortie earns lasting progress

Start with the existing strike encounter on the island, two independent profiles, the starter trainer and one small unlock. Connect destruction and objective events to the award rules. Separate the attempt’s temporary score and equipment from each profile’s saved progress. Build the debrief early enough to show where points came from on both a win and a loss. Keep the existing control sensitivity, flight feel and aim assistance available from the first flight.

**Playtest gate.** Two fresh profiles see only starter choices. Both earn the expected target, objective and completion rewards in one successful flight. Repeat with a failure. Refresh either browser, change rooms, restart the local service and recover one profile in a new browser. Verify exact totals, separate profiles and the first unlock. Repeat against Wrangler’s local storage and test a write failure and a duplicate final hit.

### 2. Prove that a guest can bring the next mission

Use the typed catalog shared by lobby and server for mission maps, objectives, compatible aircraft and loadouts, seats, and outcomes. Keep mission compatibility separate from unlock ownership. Extend the host’s briefing so each player can nominate an aircraft for an independent slot or offer a shared aircraft. Apply the same access checks to mission changes and Retry.

Move the room through **Briefing → Flying → Debrief** while keeping its invite, connections and increasing tick. Scope seat claims, resets, inputs and delayed events to the current attempt. Clear old targets, projectiles, held inputs and aircraft views between attempts, including when the next mission reuses an aircraft ID. Give each player a personal lobby action and the host a separate action to end an active sortie for everyone.

**Playtest gate.** Run the guest-owned gunship example with profiles at different unlock levels. Reverse host and guest, try both seats, then switch to separate aircraft with different eligible loadouts on the same invite. Test two requests for the same seat, the guest leaving before and after launch, and a refresh during debrief. Verify that each player’s next solo visit shows exactly what they earned. [Room protocol](../../src/shared/protocol.ts) · [Client transitions](../../src/client/game.ts)

### 3. Make the choices usable from a headset

Build mission suggestions and equipment offers into the desktop and headset briefings. **Back to lobby** on the lap tablet releases a seat while keeping the headset session active. Retain the explicit **Exit VR** action. Keep each mission card short and show who is sharing equipment next to the available seat.

Teach one newly available action at a time with short, skippable prompts based on the actual input bindings. For example, the first Bulwark gunner lesson introduces the powered yoke and trigger. Introduce designation when its weapon becomes available. Reading help releases that player’s active inputs so their partner can keep flying. Retain the existing fade for seat changes and a stable reference for the seated player.

The Bulwark's first Arcade gunner lesson is implemented for desktop and headset controls. A gunner can skip it or reopen it from the flight panel or cockpit. [Lesson ADR](../adr/19-tandem-gunner-lesson.md)

**Playtest gate.** A new player can launch the starter sortie, see why they earned points, and join a veteran’s shared aircraft without coaching. Ask them which aircraft they could fly alone tomorrow. Repeat with host and guest roles reversed on desktop and in an active immersive session.

### 4. Expand the maps, aircraft and missions in playable steps

Bring each existing flagship and both Attack Crew airframes through the new briefing and debrief. Build the second map, faster single-seater and additional target classes as the first expansion, with one finite mission that exercises them together. Introduce new weapons through compatible mounts and a short practice encounter apiece. Keep launch requirements attainable with equipment available at the mission’s unlock tier. A solo player can fly every mission in an aircraft they can fly alone, including a single-seater. Crewed aircraft are built for two players and do not have to be fully playable alone; Assisted Crew is optional help for them.

Carry forward the bomber’s Relaxed, Standard and Hard settings. Add difficulty choices per mission where their effects can be explained in one line. Each new sortie restores aircraft condition and reloads the crew. Keep the current pilot recovery controls and route full-sortie retries through a new attempt. Test whether players want dedicated landing or servicing challenges after measuring how long they spend between objectives.

**Playtest gate.** Two players can move between islands and replay all four flagship experiences as their profiles unlock them. Exercise solo Assisted Crew, a lost convoy, a bomber retry and an endless wave. Verify distinct target silhouettes, readable objectives and stable frame timing during a faster pass over the larger map. Compare baseline flight handling and original mission outcomes with the [existing mode tests](../../IMPLEMENTATION_STATUS.md).

## Verification and release

| Evidence | What counts |
| --- | --- |
| Local rules and transport | Start with `npm run --if-present typecheck`, then `npm test` and `npm run build`. Extend the existing room, mode and WebSocket tests for profile recovery, partial rewards, duplicate awards, host changes, seat contention, unlock sharing and stale inputs. Run the same lifecycle on local Node and Wrangler’s local Worker. |
| Independent clients | Run `npm run test:browser` against the local test server using two Chromium processes. Use a new host and a veteran guest. Cover guest-owned mission selection, two-pilot → pilot/gunner → role reversal → replay, a late join and a reconnect. Compare each client’s debrief to its stored profile. Stop local test servers afterward. |
| Immersive interaction | Exercise an active XR (immersive) session with IWER, IWSDK’s browser-based headset emulator, alongside an independent desktop player. Use controller input to select a mission, ready up, open help, change seats and replay. Check session continuity and held-input release. [IWSDK testing guide](https://iwsdk.dev/guides/02-testing-experience.html) |
| Performance and pacing | Compare before and after on the same build settings and route. Record server tick cost, snapshot bytes, and headset p95 frame interval and slow-frame count in busy waves. Send catalog text once with the client and keep high-rate snapshots compact. On headset, time debrief-to-next-launch, note missed cues and ask each player where they were waiting on their partner. Use those observations to tune difficulty, aim help and tutorial length. [Existing benchmark](../../tests/strike.bench.ts) · [Headset timing guide](../guides/headset-playtest.md#headset-timing-logs) |
| Public handoff after implementation | Roll protocol changes out to the Worker and Pages between playtests. Support the client already loaded during the rollout or give it a clear reload path. Verify Workers Free limits, deploy the backend with Wrangler, commit and push game changes to main, verify Pages, check API health, then repeat the two-client room switch on the public site and confirm a profile survives a backend restart or release. Record results and remaining hardware checks in the implementation status and capture approved architecture decisions in the next numbered ADR. [Deployment guide](../guides/deployment.md#publish-to-flightryanbeattynet) |

**Manual hardware sign-off requires a Quest 2 and a Quest 3.** At the public game URL, run a two-headset mission change and a mixed headset/desktop replay with roles reversed. Check seated reach, legibility through the lenses, comfort during transitions, controller sleep/resume and whether a new player can use the tutorial unaided. Compare the busiest sortie against stable 72 Hz on Quest 2 (13.9 ms per frame) and check 90 Hz on Quest 3 when supported. Recheck the hosted API from the headset’s network before attributing a connection failure to the new menus. [Public game](https://flight.ryanbeatty.net/) · [API health](https://flight-api.ryanbeatty.net/healthz)

## Details still open for playtesting

- **Co-op reward tuning.** Start with full credit for both participating stations and a separate completion bonus. Compare time to first unlock for a solo pilot, two independent pilots and a gunner flying with an experienced friend. Adjust values after those sessions.
- **Content order and shared loadouts.** Trial the Bulwark as the first crew unlock and one faster single-seater on the larger map. Review weapon families, whether a gunner can bring their own unlocked weapon to a friend’s aircraft, and which advanced experience earns its place next.

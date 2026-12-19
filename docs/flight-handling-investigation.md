# What should the Swift do when I let go?

Implementation brief and research · 19 December 2026 · Baseline `3a3b29b` · Approved in [ADR 76](adr/76-fixed-wing-pitch-and-stall-recovery.md) · [Implemented in ADR 77](adr/77-progressive-pitch-support.md)

**Owner decision.** The owner reversed the requirement to preserve conventional speed stability. Keep the Direct roll and the fly-by-wire pitch that already feel good in ordinary flight. When a climb runs out of energy, let it round off. When the pilot adds power, accelerate along the path the airplane is flying now. Require a fresh pull to steepen it again. Give the pilot enough authority to stall, and make easing off reliably reduce the demand on the wing.

## Implementation results

[ADR 77](adr/77-progressive-pitch-support.md) records the tuning choices. These are 30 Hz simulation measurements using the scripts described below and [flight regressions](../tests/flight.test.ts). Headset feel remains open. The rest of the investigation describes the original release and experiments.

### Released Swift climb

The rows use the same spawn throttle and a 25% pull for two seconds. The minimums and peak rate cover 5–16 s with no pulse. The three paths at 20 s use no pulse, then 2.4% and 2.6% aft pulses at 15 s. Power goes to full at 16 s.

| Controller | Lowest load | Lowest speed | Peak nose-down rate | Paths at 20 s | Spread |
| --- | ---: | ---: | ---: | --- | ---: |
| Original | 0.44 g | 86.3 kt | 7.0°/s | 18.98°, 18.98°, −0.28° | 19.26° |
| Only lower the remembered climb | 0.44 g | 86.3 kt | 7.0°/s | 2.62°, 2.60°, −0.28° | 2.90° |
| ADR 77 | 0.83 g | 77.9 kt | 1.6°/s | 2.26°, 2.31°, 2.31° | 0.05° |

The gentler transition spends about 8 kt more. With no pulse the Swift was climbing at 2.29° and doing 78.0 kt at power application. Four seconds later it was doing 99.4 kt. A fresh two-second 25% pull at 20 s brought the path back to 15.2° by 25 s. The level sprint still reached 179 kt in ten seconds.

### Intentional stall

The [saved state](../tests/flight.test.ts) is the original Swift immediately after 55 s at idle and 4 s at 75% aft in Direct fly-by-wire. The last row repeats the entire maneuver from spawn with ADR 77 active. All recoveries use centered stick and idle. Loss is relative to height at release. The comparison point is the first return to 78–90 kt with a 4–8° descent and normal stall indication.

| Controller | Release speed / path | Second stall | Steepest descent | Loss at 12 s | Loss at comparison point | Speed / descent there |
| --- | --- | --- | ---: | ---: | ---: | --- |
| Original | 54.8 kt / +19.0° | 2.77 s | 22.5° | 70.8 m | 106.3 m at 17.1 s | 79.8 kt / 8.0° |
| ADR 77, saved state | 54.8 kt / +19.0° | None | 22.0° | 74.5 m | 98.0 m at 16.0 s | 78.0 kt / 7.9° |
| ADR 77, from spawn | 52.0 kt / +25.3° | None | 29.6° | 86.3 m | 91.7 m at 12.9 s | 78.7 kt / 8.0° |

From the same stall, the new controller lost 3.7 m more at 12 s and about 8 m less by comparable glide. From spawn, the same held pull produced a steeper climb and a deeper recovery descent. Allow height for this check. A brief aft correction during recovery must leave the automatic descent out of the held target. A deliberate push can still set a descending pass.

In a separate check, the Swift, Trainer and Bomber each flew 55 s at idle, then held full aft until the first stall and centered at idle for 20 s. In plain Direct, Direct fly-by-wire and Assist, all nine runs warned before crossing critical angle and returned to normal without a second stall.

### Direct and departure

Plain Direct at 0, 1, 2, 3, 4 and 5% aft gave 0.01°, 0.38°, 0.81°, 1.33°, 1.98° and 2.83° paths after ten seconds at full throttle. The original sweep reached 31.7°. The scripted Trainer pilot now uses more stick per degree of sight error to track range targets with the stronger damping around center.

At North Field, the original plain Direct nose dropped from 12.2° to 7.5° in the half-second after release. With the blend, plain Direct released by speed at about 65 m and went from 3.15° to 2.52°. Direct fly-by-wire released by speed at 78 m and went from 7.92° to 7.96°. Assist released by height at 100 m and went from 13.85° to 13.49°. Check whether the earlier leveling in plain Direct leaves enough climb for the pilot.

In the power-off Trainer approach fixture, all three modes touched down normally at 64.1–64.3 kt with 10% aft below 5 m. In a separate go-around from the same approach, full power and 25% aft below 10 m took the Trainer back through 25 m in all three modes. Minimum height was 6.8–7.3 m.

## Implementation brief

**Original brief.** The owner approved the direction after reviewing the investigation. No further interview is needed to revisit speed stability. The flight model can still have natural restoring moments and damping. A return to a particular airspeed is no longer a success criterion. Keep the existing Direct default, fly-by-wire opt-in, Assist, automatic trim without a manual control, Swift performance, roll and rudder. The owner hasn't selected final gains or approved a change of modes.

### Where to work

Start with [the project instructions](../AGENTS.md), [architecture](ARCHITECTURE.md) and [ADR 76](adr/76-fixed-wing-pitch-and-stall-recovery.md). Use the four reproductions below as the baseline. The older Phase 10.14 brief describes an earlier model. The original chat and temporary experiments are unnecessary.

1. **Reproduce before tuning.** Add deterministic cases in [flight.test.ts](../tests/flight.test.ts) using the existing fixtures, `spawnFixedWing`, `neutralFlight`, `fixedWing` and `STEP`. Sample at 30 Hz with the exact spawn throttle until the specified power change. Direct fly-by-wire means `state.assist = false` and `command.flyByWire = true` on every tick, including neutral input. Use `stepFlight` and the North Field fixture for the departure. Save the baseline stall state before changing the controller so both recoveries start identically.
2. **Fix the remembered climb.** Start in `holdPath` and `applyMoments` in [fixed-wing.ts](../src/shared/fixed-wing.ts). When automatic support runs out, let the stored climb fall with the achievable path. Unwind accumulated trim correction so it cannot pull the airplane back up later. Preserve a pilot-commanded dive. Avoid capturing an automatic recovery descent as a new dive. Check target capture across stick center, level flight and mode changes.
3. **Soften low-speed intervention.** Keep assistance continuous as the pilot takes up pressure. Bound how much the automation asks of the wing as lift margin shrinks. Keep the pilot's ability to pull or push. Best glide can remain a useful idle reference. Crossing it alone should never demand an abrupt push. Compare against the memory-only change before tuning further. The [second experiment](#two-experiments-worth-keeping-separate) has a known recovery penalty.
4. **Address plain Direct and departure independently.** Inspect `followTrim`, the hands-off damper and `departureRelease`. Smooth the change in assistance under small pitch inputs and the transition out of takeoff. Preserve rotation, flare and touchdown behavior. Keep the shared path controller out of server autopilots that already command pitch. Leave the aerodynamic coefficients alone for the first comparison so the results isolate the controller.

### How to judge the change

These are suggested engineering checks. The owner approved the behavior, and the implementation agent can choose and document tolerances from the measured runs.

| Check | Evidence to record |
| --- | --- |
| Released climb and power restoration | Compare no pulse, 2.4% and 2.6% at 20 s. All should accelerate without resuming the old 16.8° climb. Record the spread in flight paths at 20 s. Over 5–16 s, compare minimum load and speed and peak automatic nose-down rate. Soften the unload without introducing more oscillation. |
| Intentional stall and recovery | Verify warning, a genuine critical-angle crossing, effective unloading and no second stall after release. Compare height lost at 12 s and at comparable recovered speed and descent angle. Also repeat the whole maneuver with each controller active from spawn. |
| Plain Direct and runway departure | Repeat the 0–5% sweep and North Field departure. Look for a smooth change in response as the input increases and no sudden pitch reversal as takeoff assistance ends. Test release by height and by speed. |
| Ordinary gameplay | Retain the level sprint, idle glide, shallow pass, banked turn and roll-out, accelerated stall, coordination, autopilot exclusions and the [ADR 75](adr/75-direct-fly-by-wire-and-damper-reference.md) oscillation fixes. Check Direct, Direct fly-by-wire and Assist. Include a Trainer and a heavy alongside the Swift. |

Where a test enforces an obsolete mechanism, replace that assertion with a check for the approved behavior. Keep unrelated regressions intact. Follow the project verification and release instructions, including typecheck before tests, Node tests and the two-browser regression. Document the final controller and before/after measurements, update the [headset checks](../IMPLEMENTATION_STATUS.md#phase-10-headset-playtest) and distinguish measured results from feel still awaiting the owner. Treat new controller state as internal unless the wire format actually needs to change.

## What the pilot asked for

The strongest evidence comes from the owner's descriptions *after flying*. The proposed mechanisms changed more often than the preferences did.

| Evidence | What seems worth preserving | What was provisional |
| --- | --- | --- |
| 6 December playtest with Claude and [ADR 57](adr/57-takeoff-and-ground-roll.md) | Landing felt believable. The abrupt liftoff broke the illusion. A believable transition matters even in an arcade game. | The particular rotation and departure assistance. |
| 17 December design exchange and [ADR 72](adr/72-fixed-wing-handling.md) | No constant forward pressure at speed, automatic nose lowering, distinct airframes, softer ailerons near stall, automatic coordination with manual rudder authority. The Swift should feel jet-like. | Claude translated liking the nose drop into retaining speed stability. The owner accepted automatic following trim. This did not specify how long to hold a climb. |
| 18 December playtests and [ADR 73](adr/73-throttle-led-trim-and-flight-path-hold.md) | The 33-second porpoise distracted from flying. Damping it exposed the sustained 19° climb. From level, full power should mean “let's go fast to the objective.” Keep the performance. | Trying throttle-led trim in Direct and path hold in Assist. The exact low-speed limit and 4° level capture were implementation choices. |
| [ADR 75](adr/75-direct-fly-by-wire-and-damper-reference.md) and the latest feedback | Acceleration is good. The pilot wants Direct roll with most of the path-hold feel. The slow transition, stall and climb still feel wrong. | Direct fly-by-wire was requested as an option to try. Neither removing Assist nor choosing the final default was approved. |

The [game design](DESIGN.md) also calls for a new player to contribute within minutes. A gunner benefits from a stable pass. An experienced pilot wants to feel the difference between pulling harder, flying slower and running out of lift. Both can use a predictable response to small corrections.

## Where the tradeoff actually lives

In a steady wings-level climb, excess power can buy speed or height. A speed-stable airplane tends to put added power into climb at its trimmed speed. A controller holding flight path can reduce angle of attack as speed builds and leave the extra power for acceleration. Either can use the same thrust, gravity, lift and drag. They make different promises about a centered stick.

There are three distinct reasons for the nose to come down. The aircraft can seek its trimmed speed after a disturbance. A controller can deliberately unload to preserve speed. A stalled wing can lose lift while the airplane's pitching moments determine how the nose moves. Liking the last behavior doesn't commit the owner to the first two.

**The physical compromise is real.** In straight flight here, pitch attitude is flight-path angle plus angle of attack. As speed falls, holding the same path typically requires more angle of attack, so the sight rises. Hold the sight instead and the path will sag. Hold both with insufficient lift and the game would have to invent force. I would let the path sag first, with a small natural change in sight picture. A deliberately held pull should still let the pilot spend speed and exceed critical angle of attack.

## What the current controls do

These are 30 Hz scripted runs of the [fixed-wing step](../src/shared/fixed-wing.ts). They show mechanisms that could explain the report. I didn't have a recording of the reported inputs. Commands below are normalized simulation inputs after any device mapping. Pitch and path are measured from orientation and velocity. Load is the game's aerodynamic load factor. Except for the runway check, runs begin at 3,000 m, in Direct with wings level, at the Swift's 130 kt cruise and 30.8% power. All bypass network timing and headset controls.

### 1. A convincing false stall

With Direct fly-by-wire enabled, pull 25% aft for 2 seconds, center, then select full power at 16 seconds. The hold captures a 16.8° climb. As speed falls, the nose drops from 20.3° at 7 seconds to 7.0° at 11 seconds. At the lightest point the Swift is at **89 kt, 0.44 g and about 1° angle of attack**. Angle of attack stays below 5.6° through the entire first 16 seconds. Warning begins at 12.8° and stall at 15.2°.

The [path controller](https://github.com/rdgbeatty/vr-flying-game/blob/3a3b29b1754112608949c0713e54476421e6edc6/src/shared/fixed-wing.ts#L147-L168) reduces its permitted climb from 45° at 114 kt to level at 84.5 kt, then demands descent below that. For this particular 16.8° climb the restriction first bites at about 95.5 kt. Best glide is a [range optimum](https://www.faa.gov/sites/faa.gov/files/regulations_policies/handbooks_manuals/aviation/airplane_handbook/04_afh_ch3.pdf#page=22). The Swift's nominal 1 g stall speed is 55.7 kt, and [critical angle of attack governs stall](https://www.faa.gov/sites/faa.gov/files/2022-01/Angle%20of%20Attack%20Awareness.pdf#page=2). The automatic push can feel more dramatic than the wing reaching its limit.

Moving the stick clears the stored target once pitch command exceeds about 2.5% in magnitude. **The speed restriction still acts on the current path under a held pull.** The pilot adds a pitching moment on top of this changing trim. That explains how a pilot can feel resistance followed by a sudden change in authority without a literal switch to manual flight at a particular speed.

### 2. Nearly identical corrections can leave different instructions behind

The original climb survives in memory even when the airplane is climbing at just 2.7°. At 15 seconds in the same run, add a 0.1-second aft pulse, then center again. At 16 seconds select full power as before.

| Pulse | What the controller remembers | Flight path at 20 s | Speed at 20 s |
| --- | --- | ---: | ---: |
| None | Original climb | +19.0° | 95 kt |
| 2.4% | Original climb | +19.0° | 95 kt |
| 2.6% | Newly captured level, inside the 4° band | −0.3° | 112 kt |

This is a sensitivity test. It doesn't establish that a particular controller will send those exact values. It explains why a tiny *aft* correction could lead to a much *lower* nose later.

### 3. Plain Direct has a separate sensitivity near center

Start level, fly-by-wire off, select full power and hold the indicated input for 10 seconds. Flight paths at 0%, 2%, 3%, 4% and 5% aft were **0°, 2.4°, 9.6°, 24.4° and 31.7°**. Some increasing pitch is expected with sustained back pressure. The surprising part is how rapidly the assistance changes. [Throttle-led trim](https://github.com/rdgbeatty/vr-flying-game/blob/3a3b29b1754112608949c0713e54476421e6edc6/src/shared/fixed-wing.ts#L284-L299) fades out over the first 4% of command and the [damper](https://github.com/rdgbeatty/vr-flying-game/blob/3a3b29b1754112608949c0713e54476421e6edc6/src/shared/fixed-wing.ts#L214-L227) over the first 5%.

At 4% aft, disabling only held-stick trim following left the 24.4° climb unchanged. Keeping throttle-led trim active instead gave 10.3°. Keeping the damper fully active instead gave 4.0°. These were separate diagnostic changes. A permanently active damper could fight intentional maneuvers. This run implicates the loss of assistance near center more than the act of following trim.

### 4. Climb-out has its own pitch change

At North Field on Hollow Coast, start from rest at the south end, full power, 50% aft to 5 m above the field, 10% to 40 m, then center. With no further pitch input the nose rose from 9.5° to 12.4° as speed built. **Both Direct options did this.** The [departure logic](https://github.com/rdgbeatty/vr-flying-game/blob/3a3b29b1754112608949c0713e54476421e6edc6/src/shared/fixed-wing.ts#L189-L227) still had trim speed at 130 kt and both normal pitch controllers were inactive.

At about 92 m and 142 kt the departure ended. Half a second later the nose in plain Direct had fallen to 7.5°. Fly-by-wire captured the 11.3° climb and stayed near 12° nose-up. If the reported pitch-up happens on departure, changing the normal trim follower alone would miss it. Test matching the incoming controller's initial trim to the current pitch moment and blending its authority in as the departure limits fade. Preserve the existing rotation and runway distances.

## What other games choose

| Example | Design choice | Lesson for Flight Sandbox |
| --- | --- | --- |
| [War Thunder](https://warthunder.com/en/news/4366-wiki-article-how-the-instructor-works-en) | The Instructor translates different devices' commands into aircraft controls. Some jets also have [specific angle-of-attack and load limits in damper mode](https://warthunder.com/en/game/changelog/current/1536). | Define what the pilot is asking for before tuning the airframe. The owner already likes automatic rudder that yields to manual input. |
| [Microsoft Flight Simulator 2024](https://docs.flightsimulator.com/msfs2024/flighting/programming-apis/simvars/aircraft-simvars/aircraft-autopilot-and-assistant-variables/) | Its SDK exposes auto-trim and anti-stall separately. Its [aircraft testing guide](https://docs.flightsimulator.com/msfs2024/flighting/samples-tutorials/tutorials/tuning-the-flight-model/testing-the-aircraft/) includes a controlled slow deceleration to stall. | Removing trim workload needn't remove stalls. Test the wing and then test how assistance changes the experience. |
| [Tiny Combat Arena developer](https://steamcommunity.com/app/1347550/discussions/0/3829789648152823538/) | The developer traced the game model to a [prototype](https://why485.itch.io/vector-flight) using simplified lifting surfaces and authored rotational response while retaining forces and landing behavior. | Preserve what the player can feel and use. There is little reason to replace the whole simulation when passes and landings already work. |
| [DCS F-16, Chuck's Guide](https://assets.chucksguides.com/aircraft/dcs/f-16cm/b7d7a3b5719ee620c1967688064faf1e/666.page.html) | The simulated control system schedules limits with angle of attack and changes pitch response with configuration. | A realistic aircraft can have substantial augmentation. A hard angle limiter would give up the deliberate stalls the owner appears to value. |
| [VTOL VR release notes](https://steamcommunity.com/app/667970/announcements/) | Version 1.13.3f1 revised the g-limiter to reduce high-speed oscillation. | Test the controller at transitions as well as at steady cruise. Similar symptoms can arise above the aerodynamic model. |
| [IL-2 developer diary 145](https://forum.il2sturmovik.com/topic/168-developer-diary/page/4/?comment=450431&do=findComment) | The Fw 190 A-3 revision used wing twist to make separation start near the root and soften the stall. | Stall character is an airframe choice. A progressive mush can be credible. A mandatory snap or wing drop on every aircraft would obscure that distinction. |

## Two experiments worth keeping separate

I varied the controller in memory with unchanged aerodynamics. The first experiment only reduced the remembered climb to the current permitted angle whenever limited. The second replaced the low-speed path demand with a ceiling on how much nose-up trim the automation could contribute. The pilot's pitch moment remained available. While capped, the remembered positive climb followed the actual path downward as far as level. An automatic descent never became a new dive command in this experiment.

| Same 25% pull and power change, no pulse | Peak nose-down rate, 5–16 s | Lowest load, 5–16 s | Lowest speed, 5–16 s | Path at 20 s |
| --- | ---: | ---: | ---: | ---: |
| Current | 7.0°/s | 0.44 g | 86 kt | +19.0° |
| Only forget the lost climb | 7.0°/s | 0.44 g | 86 kt | +2.6° |
| Limit automatic trim and forget the lost climb | 1.6°/s | 0.82 g | 79 kt | +1.7° |

All three reached 179 kt after 10 seconds in a separate full-power run from level. The second experiment spent more speed to round off the climb. For reproduction, the trim ceiling in radians was glide angle of attack plus 0.18 times estimated acceleration along the path in g, bounded to 0.25–1.35 times glide angle of attack. The estimate used thrust minus level-flight drag at the greater of current and glide speed, divided by weight, minus the sine of the flight-path angle. This was a deliberately simple test of the idea. Those numbers are exploratory.

**The second experiment is not ready to ship.** In the current model, go idle at cruise for 55 seconds, then pull 75% for 4 seconds. Copy that exact state at release into both models, still at idle. At 54.8 kt and 16.9° angle of attack the Swift is genuinely stalled. The current model cleared the stall, then stalled again by 3 seconds. The second experiment avoided the second stall but reached a 30° descent versus 22° and lost 130 m versus 71 m over 12 seconds. It also ended faster, 97 versus 73 kt. Compare recovery to a common speed *and* descent angle before claiming an improvement.

## Playtest and later experiments

1. **Isolate memory first.** Compare today's Direct fly-by-wire with a version that relinquishes a lost climb. Keep the rest identical. Check both sides of the small-input threshold and the 4° level capture. Verify that adding power never restores an abandoned climb.
2. **Then soften intervention.** Limit automatic back pressure progressively as lift margin shrinks, considering bank, load, angle of attack and speed trend. Let the pilot keep pulling through warning. Preserve a prompt push to unload. Compare the same approach, flare, climbing turn and real stall from matched starting states. Reject a gentler nose motion if it routinely costs a runway or causes a second stall.
3. **Evaluate the wing separately.** The [lift curve](https://github.com/rdgbeatty/vr-flying-game/blob/3a3b29b1754112608949c0713e54476421e6edc6/src/shared/fixed-wing.ts#L123-L132) flattens at critical angle and blends toward separated flow over 19°. At 2° beyond critical the Swift has lost only about 2% of peak lift coefficient. Try rising buffet audio or controller feedback approaching critical angle alongside the existing aileron fade. If a real stall still feels vague, test a modest airframe-specific pitching moment as separation grows. Avoid a scripted pitch kick or camera shake.
4. **Protect ordinary gameplay.** Compare a level sprint, a shallow descending pass, roll-out with a gunner, go-around and accelerated stall. Include a Trainer and a heavy. Ask which version needed less correction, whether the pilot could predict the next two seconds, and which let them judge when to ease off. Log commanded pitch, actual path, stored and limited targets, angle of attack, speed, load, pitch rate and height. Score the pass and recovery as well as the smoothness.

If the owner prefers a gradual natural drift even with ample speed, compare a third behavior that damps pitch rate and approximately balances lift without storing a path. Expect more correction in a bank or on a long pass. Keep roll assistance, the Direct default and the Swift's thrust separate from this choice. A permanent mode change would need an owner decision.

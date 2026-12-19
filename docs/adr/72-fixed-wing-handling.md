# ADR 72 — Fixed-wing roll, automatic rudder and auto-trim

**Superseded in part.** [ADR 73](73-throttle-led-trim-and-flight-path-hold.md) replaced the auto-trim and phugoid damper below. In [ADR 76](76-fixed-wing-pitch-and-stall-recovery.md) the owner reversed the requirement to keep conventional speed stability. Automatic trim, roll, rudder and aileron fade stand.

**Owner decision.** On 17 December 2026 the owner, a GA pilot, flight instructor and RC pilot, flew the Swift in Direct and reported that its roll was inconsistent and "almost seems more like a snap or stall" at high angles of attack. They also reported that holding forward stick to cruise fast is poor gameplay. The owner chose:
- **Trim.** Trim follows the pilot automatically in both modes, with no manual trim control. The airplane keeps its speed stability, so the nose still drops by itself.
- **Roll rates by airframe.** "Aircraft should feel different": Swift 150°/s, Trainer 100°/s, Bulwark slower than the Trainer, Portside 45°/s and Bomber 40°/s.
- **Heavier roll** for the Portside and the Bomber. "The bulwark should be heavier than the trainer as well."
- **Ailerons soften as the stall approaches.**
- **Automatic rudder.** Adverse yaw is "automatically corrected in both Direct and Assist … all aircraft have automatic rudder autopilot-like yaw dampers. Manual rudder control still works."
- **No thrust lapse.** "The Swift should behave more like a jet."
- **No trim-speed marker.** Pitch sensitivity at high speed waits for a playtest.

[Brief 10.14](../phase-10-plan.md#1014-fixed-wing-handling)

**AI decision.** Measurements of [`fixed-wing.ts`](../../src/shared/fixed-wing.ts) found the causes:
- **The snap.** In Direct at high AoA, the airplane rolls about its body axis, so angle of attack becomes sideslip toward the roll. Weathercock stability then yaws the nose the same way at up to 37°/s, peaking after the stick is centered. That is a snap roll's signature.
- **Sideslip roll sign.** The sideslip roll term (`-0.018 * beta`) had the wrong sign and lowered the upwind wing.
- **Shared aileron constant.** Every airframe shared one aileron constant (pb/2V ≈ 0.24), so the Swift rolled at 111°/s at 65 kt and 331°/s at 200 kt.
- **Heavy roll inertia.** The heavies' roll radius of gyration was 7–8% of span, so they started and stopped rolling faster than the Swift.
- **Assist bank hold.** It used the Euler bank angle, which is singular near vertical. Through a loop with no roll input, it rolled the Swift at 197°/s. In a climbing turn, it rolled at 148°/s against full stick.
- **Fixed trim.** The trim held the cruise angle of attack at every power above 31%, so level flight at 160 kt needed constant forward stick.

The fixes:
- **Roll rate.** Full-aileron roll rate grows with airspeed up to `maxRollRate` at the airframe's cruise speed, and holds above it.
- **Sideslip roll.** The term becomes `+0.06 * beta`.
- **Automatic rudder.** A sideslip-nulling yaw damper works in both modes and yields in proportion to manual rudder. It replaces Assist's turn-coordination term. Adverse yaw is not modelled, because the damper would always cancel it.
- **Assist.** Assist holds bank only while the airplane is upright and not steep, and commands roll rate otherwise. It inverts the roll model, so bank capture takes the same time at every airspeed.
- **Heavier roll.** Roll and yaw inertia rise so that the roll time constant at cruise is 0.22 s for the Bulwark, 0.30 s for the Portside and 0.40 s for the Bomber. "Heavier" is read as roll response. Mass, pitch inertia and performance stay as they are.
- **Aileron fade.** Aileron power falls to 60% between the stall warning and the critical angle.
- **Auto-trim.** A trim speed follows the airspeed while the pilot holds the stick toward it, near 1 g and upright, with a 2.5 s time constant. Its floor is 1.3 times stall speed and its ceiling is the full-power level speed. At idle it drifts to best-glide speed. The trim speed stays inside the server's flight state, so the snapshot stays on protocol 31.

**Phugoid.** At full power, the Swift's phugoid was unstable. With constant thrust, a climbing phugoid loses its damping once thrust exceeds about three times drag, and the Swift reaches 3.25 times at cruise. Hands-off, it cycled every 33 s between 91 and 159 kt without decaying.

**Owner decision, 18 December 2026.** After a playtest the owner found the porpoise "definitely noticeable and distracting from gameplay." They first chose less Swift thrust, then chose a hands-off damper after seeing both measured:
- **Less thrust.** At 3600 N, 23% less, the first swing narrowed to 109–149 kt. It took about 2 minutes to settle within ±8 kt, climb fell from 21 to 14 m/s, and top level speed fell from 253 to 220 kt.
- **Damper.** It held 126–135 kt from the start, with no change to climb or top speed.

**AI decision.** With the stick centered, the trim angle rises by 0.5 rad per g of along-path acceleration, clamped to ±4°, in both modes and on every fixed-wing airframe. The damper fades out over the first 0.05 of pitch stick. It acts only while the airplane is upright, so a roll through inverted is unchanged. It fades in with power from 30% to 70%, because the phugoid loses its damping only at high power and the idle response should stay as it was. During a departure it phases in with the takeoff release. Hands-off at full power and at 60% power, every airframe now holds its speed within a few knots in both modes.

**Implementation.** The shipped model follows the prototype with two changes:
- **Exact level trim.** The level angle of attack and power for the trim speed include the lift share of body-axis thrust, so a spawn at cruise still holds its speed and height exactly.
- **Idle trim.** The idle curve keeps its blend toward the glide angle as airspeed falls below the trim speed, now measured from the trim speed instead of the cruise speed. Without it, a power-off approach at 65 kt flew into the runway, because the trim speed drifts to best glide over about 8 s.

The table compares the model before 10.14 with the shipped model. [Tests](../../tests/flight.test.ts)

| Check | Before | Shipped |
| --- | --- | --- |
| Direct Swift roll at 100 kt with a 0.8 pull: peak sideslip, AoA change | 10.3°, 5.4° | 1.6°, 1.8° |
| Assist Swift loop from 160 kt, no roll input: peak roll | 197°/s | 0°/s |
| Assist Swift climbing turn, full right and full aft: left roll | 148°/s | 17°/s |
| Direct full aileron at cruise and 1.5× cruise: Swift, Trainer, Bulwark, Portside, Bomber | Swift 215–331°/s | 151, 100, 84, 44, 39°/s at both |
| Direct full aileron at 1.3× stall speed, against `maxRollRate · V / cruiseSpeed` | — | Swift 88 (84), Trainer 73 (69), Bomber 30 (30)°/s |
| Time to 63% of roll rate at cruise: Trainer, Swift, Bulwark, Portside, Bomber | 0.17, 0.20, 0.17, 0.10, 0.10 s | 0.17, 0.20, 0.27, 0.33, 0.43 s |
| Direct Swift at 90 kt after 1.5 s full aft (AoA 15.5°): roll against a 1 g roll | — | 48% |
| Rolling turn at cruise, full aileron and 0.7 aft for 3 s: peak sideslip | — | 2.1° or less |
| Swift 0.5 s rudder pulse at 130 kt: opposite sideslip after release | 5.1° | 0.2° |
| Full rudder for 2 s at 100 kt: sideslip | 22.6° | 22.5° |
| Assist bank capture to 90% of the limit, at cruise and 1.5× cruise | — | Swift and Trainer 0.63 s at both; Bulwark 0.70, 0.63 s; Portside 0.90, 0.80 s; Bomber 1.00, 0.90 s; overshoot at most 0.9° |
| Direct Swift hands-off from 20° of bank at 80, 130, 180 kt, after 30 s | 180 kt diverges to 49° in 20 s | 22.7°, 12.1°, 10.2° |
| Swift level-off to 160 kt: mean stick over the last 15 s; then 30 s hands-off | −0.056; 138 kt, +186 m | 0.006; 156 kt, +31 m (Direct) and 156 kt, +26 m (Assist) |
| Idle glide, Swift and Trainer | 89 kt 7.7:1, 67 kt 9.5:1 | 88 kt 10.5:1, 68 kt 9.0:1 |
| Swift hands-off at full power for 120 s: speed range, mean climb | 91–159 kt, not decaying | 126–136 kt, 21.3 m/s (with the damper) |
| Server step, two fixed-wing aircraft ([bench](../../tests/flight.bench.ts)): p50, p95 | 0.0019, 0.0038 ms | 0.0022, 0.0047 ms (with the damper) |

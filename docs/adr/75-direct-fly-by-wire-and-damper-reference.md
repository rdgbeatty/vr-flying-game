# ADR 75 — Fly-by-wire in Direct, and a steady phugoid damper reference

**Superseded in part.** [ADR 95](95-hold-the-nose-and-stick-expo.md) makes fly-by-wire the way Direct works and removes the setting.

**Follow-up approved.** [ADR 76](76-fixed-wing-pitch-and-stall-recovery.md) records the owner's decision on pitch and stall recovery. The [implementation brief](../flight-handling-investigation.md#implementation-brief) starts with this option.

**Owner decision, 18 December 2026.** After flying [ADR 73](73-throttle-led-trim-and-flight-path-hold.md), the owner said "Go Fast" and acceleration feel good. They reported "weird oscillations when levelling out, stopping a turn, or making a power change." They asked for an investigation, and for an option to turn on fly-by-wire controls in Direct, since Assist already has them. They are considering removing Assist.

**AI decision: what oscillated.** A scripted Swift in Direct reproduced the oscillations ([measurements](#measurements)). The damper's reference was the trim speed's rate of change, which the trim's steady-flight gate switches on and off with load factor. The damper's command depended on that rate, so it swung by the full level-flight acceleration and swung load factor with it. Load factor then flipped the gate again: a limit cycle of about 3 Hz. It showed only while the trim and the airspeed disagreed, as after a power change or a fast level-off. The damper's ±4° limit was sized at cruise speed, but at 250 kt the same angle gives almost four times the load factor.

**AI decision: fixes** (in [`fixed-wing.ts`](../../src/shared/fixed-wing.ts)):
- **Damper reference.** The damper now counts as wanted the acceleration that the current thrust would give in level flight at the current speed. It has no gate, so it changes smoothly. It ignores that term at idle near best-glide speed, where the trim settles into a glide.
- **Damper limit.** The limit shrinks with dynamic pressure above cruise speed, so it never asks for more load factor than at cruise.
- **Fly-by-wire in Direct.** A new comfort setting for fixed-wing pilots, *Direct fly-by-wire*, is off by default. Flight commands carry `flyByWire: true` when it is on (protocol 33). In Direct, the server then runs Assist's flight-path hold: a centered stick keeps the climb or dive angle, or level flight within 4° of level, and holds height in a bank. Bank is not held, and roll stays Direct. Like the other comfort settings, it resets when the page reloads.

## Measurements

Swift, Direct, hands-off after the maneuver. Measurements count pitch-rate reversals and the peak pitch rate.

| Maneuver | Before | After | Fly-by-wire |
| --- | --- | --- | --- |
| Full power while slowing from a power cut | 76 reversals, 22°/s | 2, 0.9°/s | 0, 0.3°/s |
| Level-off at full power | 23, 15°/s | 3, 14°/s (while the stick moves) | 4, 15°/s |
| Roll-out from a 35° level turn at full power | 60, 25°/s, 118 m height swing | 1, 2.4°/s, 11 m | 3, 0.4°/s, 1 m |
| Same roll-out at cruise power | 1, 1.7°/s, 1 m | unchanged | 3, 1.9°/s, 0.3 m |

The Trainer and the Bomber had milder versions of the same cycle (up to 3.4°/s and 7.7°/s). Both now settle within 1–3 reversals.

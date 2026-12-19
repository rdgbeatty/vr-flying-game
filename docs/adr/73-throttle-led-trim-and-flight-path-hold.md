# ADR 73 — Throttle-led trim, Assist flight-path hold, Direct by default

**Follow-up approved.** [ADR 76](76-fixed-wing-pitch-and-stall-recovery.md) revises the low-speed handling goal. The best-glide intervention and 4° level capture below describe the original implementation.

**Owner decision, 18 December 2026.** After flying the Swift with the [ADR 72](72-fixed-wing-handling.md) damper, the owner reported that full power "almost instantly pitches the nose up 20 degrees and locks it there", which is not the arcade "full power, let's go fast to the objective" feel they want. The cause was the speed-holding auto-trim: hands-off, all spare thrust became climb. Of the options offered (throttle-led trim, a fly-by-wire flight-path hold, a pitch-attitude hold, an arcade speed governor), the owner chose the recommendation: the flight-path hold in Assist and the throttle-led trim in Direct. Fixed-wing aircraft start in Direct, because the owner is considering removing Assist. The Swift keeps its 253 kt top speed. This replaces the auto-trim and damper parts of ADR 72's decisions; roll, rudder and the rest of ADR 72 stand.

**AI decision.** In [`fixed-wing.ts`](../../src/shared/fixed-wing.ts):
- **Throttle-led trim (both modes, hands-off).** The trim speed moves toward the level-flight speed of the current power, which comes from a table built with the trim. It moves no faster than that power would change the airspeed in level flight at the trim speed, with a 2 s time constant near its goal. Full power accelerates level to the top speed, less power slows level, and idle slows level and then glides. ADR 72's idle drift to best-glide speed is gone. The stick-held trim follow stays.
- **Damper.** The damper now acts on the along-path acceleration that the trim does not ask for. While the trim leads the airspeed, its own rate counts as wanted; while it catches up, nothing does. This keeps the phugoid damped at every power, so ADR 72's 30–70% power fade-in is gone. The damper is off during the takeoff, which has its own climb law, and under the flight-path hold.
- **Assist flight-path hold.** While the pilot moves the stick, the hold follows the flight path; at release it keeps that path, or level flight if it was within 4° of level. The angle of attack comes from the lift that holds the path through the bank, less thrust's share, with a slow integral (at most 3°) for what the model leaves out, such as pitch damping in a turn. The hold aims for no more than 45°. Below best-glide speed it lowers the nose instead of slowing further, and well past top speed it levels. It fades out when the airplane is steep or far from upright, and stays off during the takeoff.
- **Autopilots.** The server's Heading Hold, Route Assist, lost-input recovery and Assisted Crew fly Assist without the path hold, because they command pitch themselves (`state.autopilot`).
- **Direct by default.** `spawnFixedWing` starts in Direct, and the pilot's Assist choice survives a reset. Direct does not rotate hands-off on the runway, so a takeoff needs a pull. Helicopters keep Assist on.
- **No protocol change.** `pathHold`, `pathHoldTrim` and `autopilot` stay in the server's flight state.

**Measurements.** Hands-off from level cruise unless stated. Swift at 130 kt cruise, 31% power.

| Check | Before (ADR 72) | After |
| --- | --- | --- |
| Swift, full power, Direct and Assist | 9.5° nose-up after 1 s, 20° from 10 s; 19° climb at 128–135 kt | Level within 2 m; 179 kt at 10 s, 212 kt at 20 s, 250 kt at 60 s |
| Swift, full power to 31% at 250 kt, Direct | — | Flight path −0.9° to 0°, 70 m lost in 60 s while slowing to 148 kt |
| Swift, idle from cruise | Nose drops; glides at 88 kt | Slows within 1.2° of level, then glides at 88 kt (Direct) or 81 kt (Assist) |
| Swift, 2 s pull at cruise power, then hands-off, Direct | — | Settles within 10 kt by 30 s, no porpoise |
| Swift, Assist, 30° climb held at full power | — | Holds 29.5° to about 110 kt, then gives way to a 21° climb at 98 kt |
| Swift, Assist, hands-off 36° banked turn, 30 s | — | Height within 1 m |
| Top level speed at full power: Swift, Trainer and Bulwark, Portside, Bomber | Not reached hands-off | 253, 142, 136, 147 kt |
| Server step, two fixed-wing aircraft ([bench](../../tests/flight.bench.ts)): p50, p95 | 0.0022, 0.0047 ms | 0.0023, 0.0027 ms |

**Verification.** Typecheck, 305 Node tests (new in [`flight.test.ts`](../../tests/flight.test.ts): level full power in both modes, power cut, pull-up settling, Assist path capture and level snap, banked-turn height, best-glide floor, autopilot exclusion; in [`room.test.ts`](../../tests/room.test.ts): Direct start and reset) and the two-browser regression. Tests that flew a hands-off takeoff, or relied on Assist levelling the wings, now switch Assist on.

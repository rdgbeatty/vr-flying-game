# ADR 57 — Takeoff and ground roll

**Owner decision.** Fix the abrupt lift-off and long runway rolls reported in the Bulwark playtest. Keep the landing flare and contact limits. [Progression interview](41-progression-interview.md) · [Phase 10.2](../phase-10-plan.md#102-takeoff-and-ground-roll)

**AI decision.** Derive rotation speed for each airframe from its mission mass and wing, then rotate at 4°/s with a neutral stick in ASSIST and up to 5°/s with back pressure. Release the gear constraint when wing lift exceeds weight and carry the rolling pose, velocity and pitch rate into the airborne step. Blend ASSIST climb trim in over 1.5 s. After lift-off, ASSIST steers the flight path toward a 12° climb and flattens that target as speed falls toward lift-off speed, so a hands-off climb cannot bleed toward a stall. The takeoff limits on pitch rate and back pressure, and the climb trim, hand back to normal flight between 30 m and 100 m above the field, or once a low departure passes cruise speed. At idle, wheel braking ramps to 0.5 g over 1.5 s after touchdown. A ground roll that reaches the pavement's end or side below 8 m/s stops there. A faster overrun still counts as a crash. Runway timing and rotation pitch stay internal to the flight model, so the snapshot stays on protocol 22. [Headset check](../../IMPLEMENTATION_STATUS.md#phase-10-headset-playtest)

Measured on Ridge Strip at 30 Hz with the catalog mission masses. Takeoff runs started from rest 2 m inside the threshold at full throttle and used ASSIST. The second takeoff column holds full back stick. Distances use the first tick reaching the height or speed shown. The stopping runs started at each aircraft's glide approach speed and measured from touchdown at idle.

| Airframe | Lift-off, neutral (m) | 15 m, neutral (m) | 15 m, full back stick (m) | Stop at idle (m) |
| --- | ---: | ---: | ---: | ---: |
| Trainer | 137 → 163 | 325 → 328 | 538 → 274 | 205 → 118 |
| Swift | 116 → 162 | 314 → 344 | 230 → 275 | 301 → 176 |
| Bulwark | 137 → 163 | 325 → 328 | 538 → 274 | 205 → 118 |
| Portside Gunship | 147 → 167 | 339 → 346 | 384 → 294 | 213 → 123 |
| Lantern Bomber | 202 → 214 | 397 → 407 | 487 → 345 | 244 → 141 |

Before the change, the Portside Gunship reached 15 m with full back stick and then stalled into the terrain before reaching 30 m. After the change, every run reached 30 m with a pitch rate below 6°/s and a vertical-speed change below 3 m/s in each quarter second.

The first version of this change held 1.12 g of lift until 100 m. Hands-off, the Trainer and Bulwark then pitched to 27°, slowed to 23 m/s and sank 32 m. Departing Ridge Strip's south threshold, they flew into the rising ground beyond it. Below 100 m, the takeoff limits also never ended at full throttle, which cut a full pull to about a sixth of its normal pitch response. The release review replaced that climb trim with the flight-path climb and the cruise-speed release, at a cost of 3–30 m more runway to reach 15 m. With the replacement, every hands-off ASSIST climb-out holds below 19° and sinks less than 1 m before reaching 100 m.

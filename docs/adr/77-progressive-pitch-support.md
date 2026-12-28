# ADR 77 — Progressive pitch support

**Superseded in part.** [ADR 95](95-hold-the-nose-and-stick-expo.md) removes plain Direct and the level capture, and holds the nose attitude on release.

**Owner decision.** [ADR 76](76-fixed-wing-pitch-and-stall-recovery.md) sets the handling goals. Keep Direct as the default, fly-by-wire optional, Assist available and the airframes unchanged.

**AI decision.** [The shared controller](../../src/shared/fixed-wing.ts) limits automatic trim using actual acceleration along the flight path. A falling climb lowers its target and clears the accumulated correction when support runs out. Gaining speed restores support faster than losing speed removes it, reducing the height cost of the first experiment with a trim ceiling. Below the 1 g stall speed the ceiling falls further. Near critical angle the controller offsets some pitch damping as the nose falls to prevent a second stall. Pilot elevator input remains independent. Level capture blends from 3° to 5°. Plain Direct fades throttle-led trim and damping together over 15% stick travel. Normal pitch control blends in as takeoff restrictions fade. No protocol change. See [measurements and tradeoffs](../flight-handling-investigation.md#implementation-results) and [headset checks](../../IMPLEMENTATION_STATUS.md#phase-10-headset-playtest).

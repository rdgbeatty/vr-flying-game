# ADR 100 — Watch the bomb hit, and no dead zone on a held stick

**Owner decision, 1 January 2027.** After a glide bomb hits, its gunner sees the explosion destroy the target, or sees it miss, instead of going straight back to the cockpit and wondering. The camera may watch from outside or replay the last second or so. The stick's dead zone must be zero or nearly zero, because it makes tiny corrections onto a target impossible.

**AI decision: the replay.** The view goes black for 100 ms and opens 50 m beside the target. The bomb's last second plays again from there, then the hit is watched for 2.8 s after a kill or 2 s after a miss. A kill gets a large fireball, burning pieces and black smoke. A miss gets a smaller burst and earth, with a target within 48 m kept in view. [Kill](../phase-10-evidence/bomb-hit-kill.jpg) · [Miss](../phase-10-evidence/bomb-hit-miss.jpg)
- **The suspense stays.** The room has settled the hit by then. Until the bomb hits in the replay, [`strike-replay.ts`](../../src/client/strike-replay.ts) keeps the damage, sounds and banner out of the gunner's view. A pilot sees the explosion about a second before the gunner does. Nothing changes on the wire.
- **Comfort.** The place is still and its horizon level, and the target is in front of wherever the gunner's head points. It is chosen for a clear line to the target, from the side if possible.
- **On the screen.** A gunner who flies the bomb by the station's screen sees the replay there, and the guns keep working. With the station put away there is no replay. Desktop players see it in full.
- **No replay** for a bomb lost at the end of its range, because it hits nothing.

**AI decision: the sticks.** The pilot's stick and the glide bomb's stick have no dead zone when held. Thumbsticks and gamepads keep theirs, because they rest off center. The mouse keeps 1% for the bomb. The turret's yoke and the laser scope are unchanged.
- **Nose hold.** [ADR 95](95-hold-the-nose-and-stick-expo.md)'s hold needed a stick at exactly 0, which the dead zone used to supply. Without it, a hand 1% forward of center after a pull dropped the nose by 1.8° to 2.8° in half a second. Within 6% of center the hold now keeps the nose and turns it slowly the way the stick leans. The same case moves it 0.1° to 0.3°, and 1% of stick is about 0.4° a second either way.
- **Resting hands.** Heading Hold and the helicopter's hover end at 17% and 19% of the stick instead of 8% and 10%, which is the same hand movement as before.
- **Deploying.** The nose hold and the limits run on the server, so deploy it before the page. The protocol stays at 46.

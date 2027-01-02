# ADR 103 — A thrown toy flies, and comes home

**Owner decision, 1 January 2027.** With A or X the toy Kestrel fires rockets and the toy Portside its cannon, in place of the bomb from [ADR 102](102-touch-to-swap.md). Throwing a toy should be satisfying: it was the second thing the owner tried, and the toy went straight back to its stand.

**AI decision: a throw is a flight.** A toy let go by a hand moving faster than 1.3 m/s keeps that speed, up to 6 m/s. Its nose comes round to the way it goes, and a twist of the wrist rolls it. After 0.75 seconds it banks round and flies back to its stand, in through the hangar doors if it went out of them, and round the player's head. It can be caught on the way, with twice the usual reach.

- **It can crash.** Thrown into the desk, the map, the floor or a wall, it goes up in a small fireball and pops back onto its stand. Once it has turned for home it cannot crash, so a good throw always comes back.
- **It plans nothing.** A throw is play, like the guns. Over a mission or the till it takes 2.2 m/s, so that someone in a hurry still puts the toy down there.
- **The fastest moment counts.** The speed is the highest in the last tenth of a second, because a hand slows as it opens.
- **All six fly alike,** the Kestrel too. Nothing else on the desk can be thrown, and the friend does not see it.

**AI decision: the weapons.** Rockets leave in a pair, one from each pod, and run straight along the nose. The cannon fires one heavy shell out of the left side. Both burst where they strike. The Lantern keeps its bomb.

What it can hit, and its way home, changed in [ADR 105](105-what-is-drawn-is-solid.md).

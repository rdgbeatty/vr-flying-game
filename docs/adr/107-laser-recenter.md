# ADR 107 — RECENTER brings the laser beam ahead

**What was wrong.** The laser scope's beam holds a spot on the ground. Once the aircraft had passed that spot, the beam pointed behind or below and was hard to get back. In level flight at 1× it took 6 to 9 seconds of full push, and at 4× it did not come back within 15, because the aircraft kept moving the spot away. Folding the scope and hauling it out again was the only reset, and nothing said so.

**Owner decisions, 2 January 2027,** from three rounds of mock-ups and a playtest:
- **Forward, not the guns.** RECENTER points the beam along the aircraft's nose. An earlier plan brought it to the gun sight. "The laser mechanism should feel different. Binding it to the guns makes it confusing which handles you should be aiming with." The beam also starts there each time the scope comes out. Before, it started at the gun sight.
- **It stays forward** and turns with the aircraft until a hand takes a grip.
- **The round key.** The dial is the button and carries its own word, RECENTER. In an earlier round the word stood beside the dial, and the owner pressed the word. GUNS was rejected as a label because it names a thing rather than saying what happens.
- **The dial replaces the little brass telescope** over the Bulwark's scope. A red dot shows which way the beam points, on an aircraft seen from above.

[Lost](../phase-10-evidence/recenter-lost.jpg) · [Recentered](../phase-10-evidence/recenter-ahead.jpg) · [Kestrel](../phase-10-evidence/recenter-kestrel.jpg) · [In the dash](../phase-10-evidence/recenter-kestrel-dash.jpg) · [Portside](../phase-10-evidence/recenter-portside.jpg)

**AI decisions.**
- **Forward is 10° below the nose.** Level, the beam would show the horizon and strike nothing. At 10° the dot is about 430 m ahead from 75 m up.
- **A press swings the beam there in 0.3 seconds** and goes back to 1×. A hand already on a grip has the beam again as soon as it arrives.
- **The key lights while the beam is lost:** at its limit, or more than 10° behind straight down. Nothing recenters by itself.
- **LASER and the missiles are flat on dark,** so that only the key looks like one.
- **Stick on left** puts the key at the other end of the plate, still on the free hand's side.
- **The Kestrel's dash** has a round corner for the key, and the gunner's map moved 4 cm outboard and up so that its RANGE button stays in view. The brackets of the yellow handle moved behind the plate, where they no longer cover LASER.
- **The Portside's key** lies in the box that its screen comes out of.
- **On desktop** the mouse aims the beam, so there is no key for it.

[`scope-aim.ts`](../../src/client/scope-aim.ts) keeps the beam ahead, [`recenter-key.ts`](../../src/scene-assets/recenter-key.ts) builds the key and [`beam-dial.ts`](../../src/client/beam-dial.ts) moves its dot. [`scope-recenter.test.ts`](../../tests/scope-recenter.test.ts) covers the beam, the key and the fit in the dash. The [gesture suites](../guides/gestures.md) steer the beam behind each aircraft and press the key. It is 38 cm from the shoulder in the Bulwark, 40 in the Kestrel and 56 in the Portside. How it reads and feels needs [a headset](../../IMPLEMENTATION_STATUS.md#phase-10-headset-playtest).

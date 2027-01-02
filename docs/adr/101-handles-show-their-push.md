# ADR 101 — The laser scope's handles show their own push

**Owner decision, 1 January 2027.** The circle on the laser scope's glass, which showed how far a hand had pushed, goes. The handles show it themselves against something that doesn't move: pulled down they angle down, and pushed to a side the rubber bends while its top and bottom stay. The owner chose this "bow" from three designs, and then a crossbar as the fixed reference from six, because a plain bar "just kinda hangs there". Steering doesn't change.

**AI decision.** All three scopes get the same handles, from [`scope-handles.ts`](../../src/scene-assets/scope-handles.ts), moved by [`scope-grips.ts`](../../src/client/scope-grips.ts). [Neutral](../phase-10-evidence/scope-handles-neutral.jpg) · [Down](../phase-10-evidence/scope-handles-down.jpg) · [Left](../phase-10-evidence/scope-handles-left.jpg) · [Down and left](../phase-10-evidence/scope-handles-down-left.jpg)
- **They show the steering, not the hand.** At neutral the beam is still. The first centimetre of a push, which steers nothing, moves nothing.
- **Both move together,** because a fist hides most of the handle it holds.
- **A full push** of 7.5 cm tilts the arms 29° and bends the rubber 2.4 cm, which was as far as the trigger beside it left room for. The trigger is on top since [ADR 106](106-triggers-stand-up.md). The drawn glove stays on the handle, as before.
- **The grips stand 1.4 cm farther out** on the round scopes, and 2.8 cm on the Portside's screen, to clear the triggers.
- **The crossbar** has a cream stripe along it for neutral. Its ends slide in behind the scope while it is put away, or they would not fit the Kestrel's well. On the Portside it runs along the screen's back, so the LASER plate there moved up.

[`tests/scope-grips.test.ts`](../../tests/scope-grips.test.ts) checks the movement, and that everything fits the well and stays inside the Bulwark's glass. The gesture suites push a grip and watch the other handle. How it reads from the corner of an eye, and the frame rate, need [a headset](../../IMPLEMENTATION_STATUS.md#phase-10-headset-playtest).

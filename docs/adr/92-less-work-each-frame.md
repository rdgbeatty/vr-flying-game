# ADR 92 — Less work each frame

**Owner decision.** On 27 December 2026 the owner approved three fixes for [what still made frames late](../quest-evidence/late-frames.md), to go live once they passed the tests.

**1. No pictures for text.** The warning panel and the waypoint label use the painted letters of [ADR 91](91-painted-letters.md). The shared letters also carry a painted border, for text that stands over the world with nothing behind it. A sprite draws those with `outlinedText`.

**2. The horizon turns in the shader.** Its sky, earth and ladder are painted once. The dial's shader turns and slides them behind a still face with a hole in it. The map is the only picture still sent regularly in flight. It paints in one frame and goes to the graphics chip in a later one, when nothing else was sent. Send any other picture in flight with `sendPicture` ([`pictures.ts`](../../src/client/pictures.ts)), so the map knows to wait.

**3. Hidden and still objects are left alone.** three.js recalculated about 1,750 objects every frame, because the scene's root rebuilt its own matrix and that forces everything below it. [`placeOnlyShown`](../../src/client/scene-walk.ts) holds the root still and skips hidden objects until they show. The scenery and the tree cells are held still too. `CoastWoods.update` compares squared distances, so it no longer creates garbage.

**What this asks of new code.**
- A hidden object's `matrixWorld` is out of date. Read positions with `getWorldPosition`, or call `updateWorldMatrix(true, false)` first. All the existing code did already.
- Scenery that moves must not be under a group passed to `holdStill`.

**Checked.** Pictures of the cockpits, the gunner's seat and the aircraft from outside match the version before, apart from the edges of the redrawn letters and dial.

**Not measured on a headset yet.** The aim is a battle near 72 fps and shorter, rarer memory cleanups. The long cleanup about 90 seconds in may remain, because it clears what loading left behind.

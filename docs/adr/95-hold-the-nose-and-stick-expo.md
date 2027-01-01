# ADR 95 — Hold the nose where the stick leaves it, one Direct mode, and stick expo

**Changed.** [ADR 100](100-watch-the-bomb-hit.md) removes the held stick's dead zone and holds the nose for a hand near center too.

**Owner decision, 27 December 2026.** After flying the Bulwark, the owner reported outsized movements from tiny stick inputs near center, and a nose that went back to level when the stick was centered in a 20° full-power climb. Both came from plain Direct, which was still the default. The owner made fly-by-wire the way Direct works and removed the plain option: "It's worse in all ways." This replaces the optional setting in [ADR 75](75-direct-fly-by-wire-and-damper-reference.md) and [ADR 77](77-progressive-pitch-support.md). They also asked that the nose stay "in the exact attitude that the stick is released in", because it always snapped down a few degrees, and for expo as an option to try. Assist stays, with its bank hold.

**AI decision: the snap.** It came from the flight model. The headset's playback of 20 Hz snapshots never rewinds a pose. In a pull the nose is above the flight path by more than steady flight needs, and the old hold kept the *path*, so the nose dropped onto it. In [`fixed-wing.ts`](../../src/shared/fixed-wing.ts):
- **Nose first.** The hold now captures the path on which the present nose attitude would be steady. The nose stays still and the path rises to meet it. Extra pitch damping stops the nose on release, apart from the pitch rate a turn needs.
- **Afterwards.** A climb that loses speed keeps its nose attitude and lets the path sag, until ADR 77's support limit rounds it off. That limit now waits until the airplane is near 1.6 to 2 times stall speed. With speed building, the path stays and the nose lowers slowly.
- **Level.** The 3–5° level capture is gone, because it moved the nose. A path within 1–2° of level eases onto level over a few seconds.
- **Small inputs.** A small steady input now gives a small steady pitch rate. Before, it stuck near level and then broke away.
- **Expo.** *Stick expo* in the comfort settings is Off, 30%, 50% or 70%, for pitch and roll on every pilot's stick, helicopters included. It is off by default and the browser remembers it. Full stick is unchanged. The drawn stick follows the hand.
- **No protocol change.** The server ignores the old `flyByWire` field, so an older page keeps working. Deploy the server before the page.

| Nose movement back from where the stick was released, full power | Before (fly-by-wire) | After |
| --- | --- | --- |
| Swift, 25% pull to 20° | 3.9° | 0.2° |
| Swift, 60% pull to 20° | 9.5° | 0.4° |
| Bulwark, 25% pull to 20° | 3.5° | 0.1° |
| Bulwark, 60% pull to 20° | 9.4° | 0.3° |
| Bulwark, 10% pull to 4° | 4.1° | 0.3° |

"Before" is the fly-by-wire option, over five seconds. Plain Direct returned the nose to level. The wings-level climb holds until the Bulwark runs short of speed, about 10 to 20 s from 20° nose-up. In a 50° bank a hard pull still leaves a gradual sag, because the airplane cannot sustain it. Stall recovery matches ADR 77. [Tests](../../tests/flight.test.ts)

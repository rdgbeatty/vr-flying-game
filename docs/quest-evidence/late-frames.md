# What makes frames late

26 December 2026 · Quest 3 at 72 Hz · Game revision 4b81d8a · Pilot's seat, over Millbridge and in the recorded attack on the Table bunkers

[Window measurements](late-frames.csv), from `npm run quest:probe -- --aircraft helicopter,bulwark --trace`. Each window covers 11 seconds and each mode ran twice. "Headset misses" is the headset's own Stale count for the window.

| | Level | Battle | Battle while rolling and climbing | Battle, no pictures sent |
| --- | --- | --- | --- | --- |
| Kestrel, frames a second | 71.6–72 | 71.6–71.7 | 70.7–71.2 | 70.9, 72 |
| Bulwark, frames a second | 71.8–72 | 71.5–71.6 | 70.3–70.5 | 70.8, 72 |
| Kestrel, graphics time | 6.1 ms | 4.7 ms | 5.1 ms | 4.7 ms |
| Bulwark, graphics time | 6.7 ms | 6.3 ms | 6.8 ms | 6.3 ms |
| Headset misses, both aircraft | 8–14 | 26–38 | 34–50 | 1–2 |

The lower figure in the last column is one long stall in the first pass of each aircraft. Memory cleanup, below, explains it. A frame may take 13.9 ms, so graphics time is not the limit.

These are the figures before [ADR 92](../adr/92-less-work-each-frame.md), which acts on them. The warning panel, the waypoint label and the horizon no longer send pictures, and hidden objects are no longer recalculated.

## Pictures painted and sent during flight

The map, the artificial horizon, the waypoint label and the warning panel are canvases. Each change repaints one and sends the whole picture to the graphics chip.

| Sent in the frame, steady battle | Frames over 20 ms |
| --- | --- |
| Nothing | 42 of 15,439 (0.3%) |
| One picture | 33 of 1,644 (2%) |
| Two or more | 10 of 70 (14%) |
| The warning panel, alone or with another | 25 of 27 (93%) |

- **The warning panel** (FLAK LEFT, HIT CONFIRMED and the flight mode) nearly always costs a frame. The recorded battle repeats exactly, so the same moments can be compared. With the panel held, none of those 12 moments on the Kestrel had a frame over 20 ms, and every pass that sent it did. On the Bulwark 4 of 12 still did, so something else also falls there. The panel changes about three times in each 15-second pass.
- **The horizon** is sent 13 times a second while rolling, which is when pictures most often coincide. Two in one frame made 21% of those frames late.
- **The waypoint label** is sent about five times a second and the map about five.
- **Sounds** made no measurable difference.

## Memory cleanup

A browser trace of the Kestrel tied the long stalls to JavaScript memory cleanup.

| Seconds into measuring | Cleanup | Frame |
| --- | --- | --- |
| 88.8 | 148 ms, from 136 MB to 66 MB | 164 ms |
| 101.7 | 21 ms | 36 ms |
| 131.1 | 34 ms, from 76 MB to 66 MB | 51 ms |

The long one came at 88.2 and 88.3 seconds in the two runs without the trace, and about 87 seconds into the Lantern's the night before. It is the "rare stall" of [the earlier report](release.md#rare-stalls), which landed at 84 to 86 seconds. *Likely* it clears what loading left behind, because V8 forces a cleanup about 100 seconds after the last full one. Shorter stalls of 36 to 66 ms followed about every 30 seconds. The trace covered the first two, and the rest are assumed to be the same.

The game creates about 20 MB of throwaway objects a second in every mode, or 280 KB a frame. The headset's test tools and the probe make about 8% of it.

| Where | Share |
| --- | --- |
| Recalculating positions through the scene (`updateMatrixWorld`) | 34% |
| Other three.js drawing work | 35% |
| The game's own code, half of it in `CoastWoods.update` | 16% |
| IWSDK | 7% |

The scene holds about 1,750 objects. About 260 are showing and 745 rebuild their position every frame, so most of that work is for objects that are hidden or never move. The walk takes 1.5 ms of the 6.6 ms of script in a frame. `CoastWoods.update` is described as allocation-free but creates 1.6 MB a second.

## Not established

- The gunners' seats, a Quest 2 and 90 Hz.
- How often the long cleanup lands during play. It depends on when loading ends.
- The first second of battle had frames of 45 to 125 ms while shaders were prepared. The probe drops the battle in without warning, so a real mission may prepare them earlier.

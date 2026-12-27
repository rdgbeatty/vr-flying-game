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

**The published game doesn't have these stalls.** The probe runs a development copy, and they come from that. [The published build's cleanups](#the-published-build) take 6 to 16 ms. The rest of this section describes the probe.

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

## After the fixes

27 December 2026 · Quest 3 at 72 Hz · Game revision 320f1d1 against 70155c5 · [Window measurements](less-work.csv)

Both versions ran the same morning in a dark room, with the headset tracking rotation only. The old version was measured again there because the runs above had full tracking.

| Headset misses in 11 seconds, every pass | Kestrel before | Kestrel after | Bulwark before | Bulwark after |
| --- | --- | --- | --- | --- |
| Level | 7–9 | 0–4 | 5–8 | 0–1 |
| Battle | 24–36 | 3–6 | 20–34 | 3–4 |
| Battle, no map sent | 3–4 | 3–5 | 6–15 | 4–14 |
| Battle while rolling and climbing | 15–30 | 4–15 | 43–59 | 0–7 |

- **Steady battle:** 27 of 3,436 frames took over 20 ms before, and 2 of 3,454 after. No frame now sends two pictures.
- **Graphics time** is unchanged, within 0.15 ms in level flight and steady battle.
- **Throwaway objects** fell from 20.5 to 12.9 MB a second on the Kestrel. Recalculating positions fell from 1.5 to 0.6 ms a frame. The "before" figure is from the night before.
- **Memory cleanup is no better.** The long freeze lasted 159 ms on the Kestrel, 85 seconds in, and 173 ms on the Bulwark, 95 seconds in. The old Bulwark's lasted 188 ms at 90 seconds. The old Kestrel had none over 84 ms in that run. Shorter ones of 30 to 48 ms still came every 13 to 38 seconds. So making fewer objects doesn't delay them.

The raw reports of the old version's two runs were deleted by mistake. The CSV comes from their logs. Reports of the new version: `quest-probe-1798376309089.json` and `quest-probe-1798376560068.json`.

## The published build

27 December 2026 · Quest 3 at 72 Hz · Game revision db22ad5, built for release · Practice flight over Hollow Coast, in the dark, rotation-only tracking

| | Development copy, Kestrel | Published, Kestrel | Published, Bulwark |
| --- | --- | --- | --- |
| Time recorded in VR | 72 s | 115 s | 150 s |
| In use after a cleanup | 66 MB | 34 MB | 35 MB |
| Cleanups, longest first | 148, 34, 21 ms | 12, 10, 7, 6 ms | 16, 14, 9 ms |

The Bulwark's longest cleared 74 MB, more than the 70 MB in the probe's 148 ms one. So the amount left over from loading isn't what makes a cleanup slow. Dressing the aircraft in `dress.ts` creates about half of everything made while loading, and there is no need to change it for this.

Most frames of the first four seconds in VR took 25 to 65 ms. That is the terrain being built behind the **Loading Hollow Coast** room, which takes most of each frame on purpose. The Kestrel then had one frame of 236 ms, at about the moment the room goes away. After that, two frames on the Kestrel and seven on the Bulwark took over 25 ms, the longest 85 ms, most of them in the next ten seconds.

## Not established

- The gunners' seats, a Quest 2 and 90 Hz.
- Why the development copy's cleanup takes so long. It holds twice as much in memory. Two thirds of its 148 ms went on finding what was still in use, in about 20 repeated passes.
- The published build in the recorded battle. Its two flights were a practice raid with nobody at the controls.
- The first second of battle had frames of 45 to 125 ms while shaders were prepared. The probe drops the battle in without warning, so a real mission may prepare them earlier.

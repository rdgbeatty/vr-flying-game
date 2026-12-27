# Quest 3 release test — numeric instruments and rapid turns

The production Bulwark cockpit shares a 576 × 176 texture across airspeed, altitude and heading. Normal and large digits are painted once. The moving map requests frequent reads at its original size and refresh interval. The tests kept fixed foveation off, used a stationary Quest 3 and rotated the rendered view. [Test method](../guides/quest-probe.md#production-readouts-refresh-rates-and-stalls) · [Window data](release-matrix.csv)

![Quest 3 callback rates and long intervals](release-matrix.png)

## How the changes held up

At 72 Hz Balanced, moving airspeed and altitude gave 72.0 FPS in both windows. The two windows contained zero intervals over 20 ms, down from 194 in the [previous canvas experiment](follow-up.md). Searching with both gauges moving gave 72.0 and 71.8 FPS, with two intervals over 20 ms versus 94 previously. These comparisons span separate sessions and include the map change. Each pair covers 22 seconds.

Full resolution increased layer pixels by 49%. At 72 Hz the steady control rose from about 3.75 to 4.43 ms of application GPU time. Full remained close to Balanced in callback rate. At 90 Hz Full the combat replay averaged 82.4 FPS ahead and 85.7 FPS searching. It missed the requested 90 FPS more often than free flight. Keep the current defaults. Full at 72 Hz is a reasonable quality option to playtest. These short fixed-order runs measure neither extended heat buildup nor subjective comfort.

## Rare stalls

**Update, 27 December 2026.** The longest of these are *likely* [memory cleanup in the probe's development copy](late-frames.md#memory-cleanup). The published build didn't show them.

The four launches recorded 896 GPU readings, 224 per launch, with no power limiting or cleanup errors. The settled comparison retains 601 runtime readings across 60 windows. Fifty-seven windows had a median GPU clock of 456 MHz and three had 492 MHz. Callback rates count actual frames divided by elapsed time. Each long interval counts once even if several refreshes passed. The short-gap threshold scales with refresh to allow comparison. The older fixed 20 ms count remains in the CSV.

| Profile | Settled case | Worst interval | Before game update | Game update | Through render end |
|---|---|---:|---:|---:|---:|
| 72 Hz Balanced | Combat quick look | 154.4 ms | 149.6 | 1.1 | 3.7 |
| 90 Hz Balanced | Moving gauges ahead | 87.2 ms | 82.7 | 0.3 | 4.2 |
| 90 Hz Full | Combat ahead | 163.8 ms | 157.2 | 1.5 | 5.1 |
| 72 Hz Full | Combat quick look | 127.7 ms | 122.6 | 1.2 | 3.9 |

These were the four intervals of at least 50 ms in settled windows. Both 72 Hz quick-look stalls landed in the ninth second of the first quick-look phase. They did not recur on the reverse passes. Two stalls occurred facing ahead. More than 94% of each interval elapsed before the game update started. This narrows the timing but doesn't establish the root cause.

The excluded transition periods also matter. Every first switch to combat had a 52–70 ms interval, and the 90 Hz Balanced launch recorded 212.7 ms during the first three seconds of a combat search. The probe inserts the mission and changes the view on a fixed schedule. A new mission may require one-time renderer work. Those costs should be distinguished from settled flight.

Raw local matrix report under `.iwsdk/diagnostics/` — `quest-probe-1797817984592.json`.

## Isolating the combat hitches

A fifth physical launch repeated the Table quick look at 72 Hz Balanced. The headset delivered 224 runtime readings, of which 150 fell inside settled windows. The layer was 1377 × 1443 at a median 456 MHz with no power limit or cleanup errors. [Diagnostic observations](plate-diagnostics.csv) · Raw report `.iwsdk/diagnostics/quest-probe-1797819120545.json`

| Combat quick look | FPS, both passes | Intervals over 20 ms | Weapon uploads | Waypoint uploads |
|---|---|---:|---:|---:|
| Normal | 69.9, 70.4 | 47 | 68 | 65 |
| Hold ammunition display | 71.7, 71.2 | 13 | 0 | 61 |
| Hold waypoint label | 70.3, 71.0 | 36 | 61 | 0 |
| Hold both | 72.0, 71.4 | 4 | 0 | 0 |
| Frequent reads on weapons | 68.4, 69.5 | 64 | 65 | 59 |
| Frequent reads on both | 70.2, 69.9 | 47 | 67 | 64 |

The test continued painting the canvases. Only their texture transfers were suppressed in the hold variants. The weapon display accounted for most of the repeatable reduction. The map's frequent-read hint didn't deliver the same gain here. Both combat displays remain live in production. A future test could separate stable labels from changing digits, starting with ammunition.

One 151.5 ms interval in the weapons frequent-read trial coincided with a 139.1 ms interval between independent 10 ms timer callbacks. The browser reported no long task in that second or either neighboring second. The slowest replay injection in that second was 0.7 ms. Of the interval, 147.1 ms preceded game update, 0.8 ms was inside it and 3.6 ms followed. This evidence is consistent with a scheduling or runtime pause and doesn't identify a specific process or mechanism. A second long interval measured 50.9 ms on the normal quick look. A longer browser and system trace synchronized to the same clock is the next step for rare stalls. The repeated schedule matters because three long pauses landed 84–86 seconds into their launches. That trace was made on 26 December, and [the cause is memory cleanup](late-frames.md#memory-cleanup).

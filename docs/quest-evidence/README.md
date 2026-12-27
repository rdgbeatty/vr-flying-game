# Hollow Coast on Quest 3

20 December 2026 · Game revision 34f401b · Local USB [flight tests](../guides/quest-probe.md#hollow-coast-flight-tests) with diagnostic changes only.

[Window measurements](hollow-coast.csv) · [GPU and stale counts](hollow-coast.png)

The Bulwark faced Millbridge in free flight. The view stayed fixed to keep the same terrain and cockpit coverage while the tests altered one input or rendering path. Full-scene controls include the moving map at 4.7–4.9 uploads per second and stationary instruments. Moving instruments use ±27.5° roll and ±30 m altitude oscillations without moving the camera. The map and gauges use their normal in-game code. This workload omits actual travel, combat, network activity and other pilots.

## How to read the comparisons

A and B are opposite orders of the main experiment. C tests detail and gauge movement. D separates gauge and map costs. Each launch has three full-scene controls. GPU savings are the launch's median of its three control medians minus the variant median, averaged across repetitions. A positive number means a lower application GPU time. Each settled window covers 11 seconds of browser callbacks and ten or eleven runtime readings. The chart uses the mean of window averages for Stale. The CSV stores sums per window and the number of runtime lines. The browser callback rate and the headset's Stale counter measure different things. Avoid turning their sum into a dropped-frame percentage.

Hiding a group measures the net change including what it uncovered. Costs overlap and should not be added. The near and distant groups are based on grid spacing, which varies with distance and relief. Ocean, trees and buildings are separate. Compare the 64 m grid to estimate savings while keeping ground coverage. The texture comparisons isolate shading on today's geometry. They cannot recover the total effect of older commits on loading time, memory or other views.

## Results

All launches completed in visible immersive sessions at 72 Hz with a 1377 × 1443 layer, median 456 MHz and no reported power limits or cleanup errors. The four launches delivered 179, 179, 164 and 164 GPU readings respectively. After transition exclusions, 461 matched readings remained across 46 windows. Full-scene window medians ranged from 3.72 to 3.77 ms. Differences around 0.05 ms are small compared with this spread. These are repeated observations in one scene, without a formal significance test.

![Callback rate by cockpit workload](cockpit-fps.png)

**Altitude is the first optimization target.** Only the instruments received the synthetic motion. Altitude alone produced 66.9 and 66.2 callback FPS. Bank alone produced 71.9 and 72.0 FPS despite roughly 13 horizon uploads per second. Combined motion gave 64.5 and 65.4 FPS with the live map and 64.9 and 66.1 with it frozen. GPU medians remained within 0.09 ms of the corresponding controls. The next test should separate needle motion, number painting and uploading the 224 × 88 numeric readout. The airspeed dial uses the same readout code.

**Map uploads affect pacing.** Full scenes recorded 121 Stale counts in 120 runtime readings. Freezing the map yielded one in 40, hiding it zero in 20 and continuing to redraw without uploading zero in 20. The live screen costs about 0.06 ms to remove. Check the texture transfer path before reducing chart detail.

![Application GPU time and stale counts](hollow-coast.png)

**Terrain geometry offers the largest GPU savings.** Removing all nearby tiles saved 0.94 ms versus 0.06 ms for distant tiles. A 64 m near grid saved 0.38 ms and 37,120 triangles while retaining coverage. Check terrain shape and collision agreement before considering such a change. Foveation saved 0.22 ms with a confirmed layer setting of 1. The neutral detail sample saved 0.04 ms, and the simpler single-mask shader saved 0.045 and 0.105 ms. Neither suggests a large texture regression here. Hiding all woods saved 0.04 ms. Hiding the cockpit saved 0.42 ms, including 0.14 ms measured separately for the instrument group.

## Local reports

Under `.iwsdk/diagnostics/` the raw reports are `quest-probe-1797794776956.json` (A/B), `quest-probe-1797795274789.json` (C) and `quest-probe-1797795559589.json` (D). A/B predate automatic window summaries and C predates the Stale column. All CSV rows were calculated from the recorded heartbeats and runtime metrics with the same settled windows.

[Follow-up measurements on head movement, combat, displays and terrain](follow-up.md)

[Production readouts at 72 and 90 Hz and combat stall diagnostics](release.md)

[What makes frames late: pictures sent in flight and memory cleanup](late-frames.md)

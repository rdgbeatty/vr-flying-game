# Quest 3 follow-up experiments

20 December 2026 · Game revision 34f401b · Bulwark pilot on Hollow Coast · [Test procedure](../guides/quest-probe.md#motion-and-display-tests) · [Settled windows](follow-up.csv)

## What the pilot sees during a search

The headset stayed on the desk. The probe rotated the player rig around the seated eye and measured the rendered left eye after each frame. Actual views reached 99° for the one-sided look and ±96° for the repeated search. One-sided looks repeated every two seconds. The side-to-side sweep took 2.4 seconds per cycle. All variants used the same head-down starting angle.

![Frame delivery and GPU cost during turns](turns.png)

On the Table attack, a ground point at the bunker site exited and re-entered the left eye projection nine times per 11-second search window. It was inside the projected view for 475 of 1,554 eye frames across the two windows. That measures opportunities to see the site. It cannot establish line of sight through cockpit geometry, target identification, aim or how quickly a human finds it again.

| Combat view | Callback FPS, both passes | Render intervals above 20 ms | Worst interval by pass | Median GPU time, averaged |
|---|---|---:|---|---:|
| Facing forward | 68.9, 68.1 | 93 / 1,507 | 29.9, 43 ms | 3.72 ms |
| Quick look | 70.1, 70.3 | 43 / 1,546 | 77.7, 27.8 ms | 3.32 ms |
| Repeated search | 70.7, 70.6 | 29 / 1,554 | 35.6, 31.8 ms | 3.07 ms |
| Search with map frozen | 70.8, 71.3 | 22 / 1,563 | 45.1, 28.9 ms | 3.09 ms |
| Search with maximum foveation | 70.7, 70.8 | 28 / 1,557 | 38.3, 27.7 ms | 3.01 ms |

On the combat search, all 29 gaps occurred among the 1,169 intervals above 90°/s. The quick look had 13 gaps among 436 fast intervals and 30 among 1,110 slower ones. The stationary Millbridge search had none in 1,584 intervals. Scanning the Slot canyon produced one 117.4 ms interval on the first pass and a maximum of 17.3 ms on the second. The first canyon scan also ran at a different median GPU clock. These rare stalls deserve a longer trace with frame-level attribution. The samples don't identify their cause.

The camera angle changes the workload. In combat the map went from 4.78 uploads per second ahead to 3.00 during searches. Draw counts fell from 112 to about 93. A high average FPS during a search can coexist with a hitch while looking back toward the target.

### What combat adds

The probe played a server-generated approach at 20 snapshots per second. Each settled window covered about 506 m of the same flight and included both pilot gunfire and incoming anti-aircraft fire in the source data. The forward control retained targets, changing health, instruments and motion, suppressing the combat event list and flak. Restoring those effects added about 0.10 ms GPU time. The controls averaged 68.6 FPS versus 68.5 FPS with effects. This comparison does not isolate all simulation or network costs.

## Terrain and cockpit geometry

![Route comparisons and cockpit batching](terrain.png)

| Route | Current near refinement | Reduced refinement | 64 m near grid |
|---|---:|---:|---:|
| Low wooded valley | 3.590 ms | 3.420 ms | 3.225 ms |
| Slot canyon | 3.515 ms | 3.445 ms | 3.173 ms |

The medium thresholds reduced draw distance for the highest detail from 550/900 m to 250/550 m, before the existing relief and hysteresis adjustments. Savings varied by route. Coarse terrain saved 35,328 triangles in the valley and about 39,177 in the canyon. FPS stayed close to 72. The high valley pass already used less GPU time than the low one. Preserve fine detail at low altitude pending visual and collision checks. The high versus low comparison changes the view as well as terrain detail.

Removing the trees on the same valley route saved 0.05 ms. Batching six static instrument parts into two meshes saved four calls with identical triangle counts, and GPU time changed by less than 0.01 ms. Hiding the dashboard including instruments saved about 0.13 ms. The static merge has low priority.

## Number displays and map transfers

![Display comparisons](numbers.png)

The individual altitude and airspeed sweeps both reproduced the pacing issue. Altitude fell to 66.5 and 65.2 FPS. Airspeed fell to 66.1 and 66.4. Driving only the altitude needle yielded 72.0 and 71.6. Updating the number canvas without uploading it yielded 72.0 in both passes. Repeatedly uploading the unchanged canvas yielded 70.9 and 69.2. Painting and uploading the changed canvas together had a larger effect than either isolated path. This is consistent with synchronization or transfer overhead. The probe does not expose driver internals.

The altitude atlas gave 71.2 and 71.0 FPS with 150 and 147 numeric changes and zero new readout texture uploads. The experiment uses three fixed digit slots. It does not cover all digit counts, large text or a visual legibility check.

### Both readouts changing together

Altitude oscillated around 230 m by ±30 m. Airspeed varied around 63 m/s by ±10 m/s at a different frequency. The map remained live. Each row combines two 11-second windows in opposite test orders.

| Display and view | FPS by pass | Gaps over 20 ms | Stale per runtime reading | Numeric texture uploads |
|---|---|---:|---:|---:|
| Current, forward | 64.2, 65.8 | 194 / 1,431 | 10.10 | 557 |
| Atlas, forward | 72.0, 72.0 | 0 / 1,585 | 1.00 | 0 |
| Current, searching | 67.9, 69.1 | 94 / 1,507 | 7.30 | 288 |
| Atlas, searching | 72.0, 72.0 | 0 / 1,584 | 0.35 | 0 |

The altitude value changed 149 times per window in all four variants. The two search variants each recorded 18 exits and 18 entries. All 94 current-display gaps occurred during the fast part of the sweep. Moving the head alone over Millbridge did not reproduce them. This is the strongest reason to prioritize the numeric displays. The prototype has not been tested in the separate combat replay.

### Map at full resolution

The final map controls averaged 0.93 Stale per reading. Uploading one frame later gave 0.55. The frequent-read canvas hint gave 0.30 with 72 FPS and 4.82 uploads per second at 512 × 512. GPU time was effectively unchanged. This hint requests a different canvas usage pattern. The browser decides the backing store. The separate display suite measured 0.98 normally, 0.85 at 256 × 256 and 0.50 at 2 Hz. Test the hint over a longer flight before reducing quality or refresh rate.

## Evidence and limitations

All seven launches completed with clean shutdown, 72 Hz refresh, a 1377 × 1443 layer, median 456 MHz and no reported power limiting. Across 23 min 45 s of trial time there were 1,418 runtime GPU readings. Of the 95 settled windows, 94 supplied 940 readings at 456 MHz. The first canyon search supplied eight matched readings at 492 MHz. That window remains in timing and FPS results but is excluded from GPU chart comparisons. Typical controls repeated closely, but two passes cannot characterize infrequent stalls.

The charts show arithmetic means across windows. GPU dots represent the window median at its median clock. Each callback window excludes the transition and three seconds of settling. A 20 ms gap is longer than one 13.89 ms refresh period. The runtime Stale count measures a different part of the pipeline. Neither is a direct measurement of motion-to-photon latency. The flight paths, instrument inputs and camera turns are scripted. No physical head rotation, human reacquisition or visual evaluation was performed.

Reports under `.iwsdk/diagnostics/`, in CSV launch order, are listed below.

- `quest-probe-1797805193892.json` · displays, launches 1–2 · 164 GPU samples each.
- `quest-probe-1797805640405.json` · motion, combat, scenery and terrain, launches 3–6 · 224, 194, 224 and 224 samples.
- `quest-probe-1797806688032.json` · combined, launch 7 · 224 samples.

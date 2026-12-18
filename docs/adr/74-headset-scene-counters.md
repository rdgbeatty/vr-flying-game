# ADR 74 — Scene counters and GPU timer status in headset reports

**Owner decision, 18 December 2026.** Without GPU numbers, frame-rate work is "early optimization and guesswork." The owner asked for what the client can count on its own (option 5 of the options offered) in the headset timing reports. They will install Meta's OVR Metrics Tool, but want a better route than USB for getting its data off the headset. A repeatable benchmark flight is deferred: it would need the pilot to hold still or the flight to take over the view. [Playtest findings](../phase-10-plan.md#second-session-18-december-11491157-utc)

**AI decision.** Each 10-second report's `work` gains two things (protocol 32, [`frame-work-timing.ts`](../../src/client/frame-work-timing.ts)):
- **`scene`.** Draw calls and triangles per frame (p50, p95 and peak), summed over every render pass in the frame, including render-target cameras. Also the texture uploads and copies, and the shader program links, in the window. The client counts uploads and links by wrapping those WebGL calls on the context. A program link compiles shaders, so links mid-flight point at first-use hitches. Draws per frame matter more than the main-thread render time suggests, because Chromium replays WebGL calls in its GPU process, which our timers don't see.
- **`gpuTimer`.** Why `gpuRender` is empty: `unsupported` (no `EXT_disjoint_timer_query_webgl2`), `disjoint` (every sample discarded), `pending` (no result yet) or `ok`. In about 400 reports Quest Browser has never returned a GPU sample, and this says which case it is.

The server's log line adds draws, uploads, links and the timer status.

**GPU time on Quest, researched for the owner.**
- **OVR Metrics Tool** shows App GPU Time and GPU utilization in its headset overlay. In January 2025 a Meta employee wrote that its CSV recording is "currently not supported for Browser (including webXR)" ([forum](https://communityforums.atmeta.com/discussions/WebXRDevelopment/ovr-metrics-tool-no-csv-recordings-for-webxr-application/1271550)). Meta's tool page, updated November 2026, doesn't say whether that changed. So the overlay may be the only OVR Metrics output for our page. That needs a headset check.
- **`ovrgpuprofiler`** ships with the headset runtime and runs in an `adb shell`, so its output arrives on the computer as text, with no file to move ([Meta: WebXR performance tools](https://developers.meta.com/horizon/documentation/web/webxr-perf-tools/), [ovrgpuprofiler](https://developers.meta.com/horizon/documentation/native/android/ts-ovrgpuprofiler/)).
  - `-r` prints chosen GPU counters each second, such as GPU busy and the share of time spent shading vertices and fragments.
  - `-t` traces render stages per surface and per bin. `-e` turns on detailed mode, which needs Quest Browser restarted and costs roughly 10% of GPU time.
  - Over wireless adb (`adb tcpip`, or ADB over Wi-Fi in Meta Quest Developer Hub), a script on the computer can stream these counters while the owner flies. A timestamp on each line lets them be joined to our reports by time. Meta's pages don't mention wireless adb, so this needs a first trial.
- **Per-component cost** would come from removing components one at a time, with these counters measuring each change. The deferred benchmark flight would make those runs comparable.

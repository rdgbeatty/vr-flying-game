# ADR 45 — Browser frame work timing

**Owner decision.** Collect CPU-side and GPU timing automatically during normal Quest Browser play, without USB debugging or an installed headset tool.

**AI decision.** Extend the existing ten-second headset report with optional frame-work summaries. Use the browser clock for the game's update and main-scene render submission. Sample GPU execution for the main scene once every eight frames using a reusable WebGL timer query, read it asynchronously, and report missing data when no valid results are available. The optional report fields keep existing game connections compatible. [Headset timing logs](../guides/headset-playtest.md#headset-timing-logs)

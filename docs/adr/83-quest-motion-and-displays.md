# ADR 83 — Measuring cockpit displays and changes of view

**Owner decision.** Investigate the five follow-ups from the initial pilot-view tests and include quick turns, losing a ground target and searching for it with rapid head movements.

**AI decision.** Extend the [disposable Quest probe](../guides/quest-probe.md#motion-and-display-tests) with repeated comparisons on the same device. Use the rendered eye transform to verify the camera sweep and count ground-point crossings. Replay a server-generated combat approach under different viewing conditions. Keep the physical headset stationary, isolate instrument inputs, and measure the display prototypes only inside the test app. These measurements cannot assess human recognition, tracking latency or visual comfort.

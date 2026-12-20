# ADR 81 — Local Quest feasibility probe

**Owner decision, 20 December 2026.** Build a small experiment to see whether an AI can send new tests and collect GPU results autonomously after the owner starts a session. Keep the personal headset usable for recreation afterward.

**AI decision.** Run a disposable IWSDK copy on loopback, target one USB-authorized Quest and launch the game lobby three times with a light, heavy and then light shader. Use visible immersive frame counts and unique workload IDs to check continuity and relaunch, and compare those windows with the headset's application GPU time when available. The probe is separate from ordinary play telemetry ([ADR 74](74-headset-scene-counters.md)). It changes no persistent headset settings and the owner controls proximity sensing. [Setup, interpretation and cleanup](../guides/quest-probe.md)

**Verified on Quest 3, 20 December 2026.** After the owner granted VR access, the headset rendered continuously for two minutes and automatically entered VR on both subsequent launches. Application GPU time rose from 1.77 to 4.56 ms and returned to 1.77 ms. A fresh IWSDK session at the same address also entered VR automatically. [Measurements and limits](../guides/quest-probe.md#quest-3-results)

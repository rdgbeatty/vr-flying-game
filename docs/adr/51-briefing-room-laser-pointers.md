# ADR 51 — Briefing room laser pointers

**Owner decision.** Use laser-pointer selection for controller interactions outside flight, including the briefing room.

**AI decision.** Enable controller rays on the VR lobby’s canvas panel and feed their intersections into the existing tile, Back and page hit tests. Aim with the headset’s target-ray pose and require a fresh trigger press after the lobby opens or tracking returns. The lobby also accepts tracked fingertips and thumbstick navigation. The cockpit panels retain their own touch controls. [IWSDK input guide](https://iwsdk.dev/concepts/xr-input/)

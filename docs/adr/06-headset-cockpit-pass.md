# ADR 06 — Improve seated headset play

**Owner decision.** Texture the water, give seated players a way back to the lobby, make gun controls reachable, and give gunner stations their own views and instruments. Improve immersive frame pacing and discuss hand tracking before changing how players fly or fire.

**AI decision.** Put the exit control on a lap tablet and use the existing seat release command. Give the Lantern bomber an open ball-turret-inspired station and use the existing **Flying Fortress** mission for the port-facing gunship with a zoomable sensor display driven by game targets. Keep the scope on a small texture and buffer aircraft poses against server ticks so late packets do not rewind the view. Default to a lower immersive render scale and show frame timing on the tablet to help compare settings on real hardware. [Cockpit and performance checks](../guides/headset-playtest.md#headset-cockpit-and-performance-checks)

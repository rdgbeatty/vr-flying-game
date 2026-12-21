# ADR 84 — Static cockpit digits and the moving map canvas

**Owner decision.** Ship the numeric readout and map improvements, then investigate long frame intervals during fast head turns at the normal and higher refresh rate and resolution.

**AI decision.** Share a texture of digits and degree signs across airspeed, altitude and heading. Change only shader uniforms as readings change, retaining one mesh per face, both text sizes and heading padding. Request frequent reads when creating the map canvas, keeping its size, refresh interval and visibility checks. Keep the existing Balanced/72 Hz defaults. The [earlier comparisons](../quest-evidence/follow-up.md) motivated the changes. Use the [Quest probe](../guides/quest-probe.md) to verify camera motion and actual layer settings on each launch.

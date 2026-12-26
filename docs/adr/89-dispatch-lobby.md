# ADR 89 — Dispatch lobby

**Owner decision.** Implement the approved hangar desk in the game incrementally. Give the relief map and aircraft the front of the desk, with flight slips and readiness on opposite sides. Move a model to a mission and show the chosen aircraft through the windows.

**AI decision.** Reuse the existing room messages, permissions and briefing. A choice made before hosting stays local until the first host snapshot. A drop sends one plan or a guest suggestion. The existing lobby remains available for accessibility, detailed briefings, progression, settings and mid-flight joins. The desk occupies a separate space in the same world and only appears outside flight.

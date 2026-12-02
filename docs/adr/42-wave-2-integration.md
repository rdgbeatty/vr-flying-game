# ADR 42 — Phase 9 wave 2 integration

**Owner decision.** Merge service, damage, theater and map on `p9/merge2` in that order and keep protocol 18. Use the same friendly service points for repair and respawn. Keep both practice missions and use Hollow Coast's rectangular play area. [Phase 9 plan](../archive/phase-9-plan.md#integration-and-handoff)

**AI decision.** Health uses the same ten-second refill schedule as ammunition. Theater respawns select the nearest friendly runway for a fixed-wing approach or the nearest friendly pad for a hover. A map with no matching friendly point uses the mission spawn. Hollow Coast's scenery and cockpit map read the service-point catalog. One range constant drives both the 700 m placement of AA rings and the server's gun range. Tree clearance accounts for the crown and leaves a gap around solids and paved surfaces. [Integration history](../archive/phase-9-status-2026-11-30.md#wave-2-runs-done)

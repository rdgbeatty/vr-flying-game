# ADR 18 — Keep the crew together between missions

**Replaced in part.** A player alone is in no room, and plans before there is one ([ADR 103](103-rooms-are-for-two.md)).

**Owner decision.** Start a game in Arcade or Sandbox, with Arcade as the main progression path. The host chooses the mission and aircraft. Players select seats and ready up individually, and the crew can return to the briefing and launch again on the same invite. [Phase 7 plan](../archive/phase-7-plan.md)

**AI decision.** Use one authoritative flight plan for both lobbies and version 8 of the room protocol. A plan change clears readiness and preserves seats that still exist. Launch creates fresh aircraft and mission state. Aircraft generation numbers advance across launches so delayed flight input cannot control a new aircraft in the same slot. The listed-game directory tracks mission and phase changes. This first pass checks the host’s Arcade unlocks. [Headset playtest](../guides/headset-playtest.md#play-on-quest-2-or-quest-3-over-wi-fi)

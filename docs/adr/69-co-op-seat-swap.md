# ADR 69 — Confirm co-op seat swaps

**Owner decision.** Either player sharing an aircraft can use the tablet to ask for a seat swap. The requester sees a waiting state and the other player can accept.

**AI decision.** The room server publishes one outstanding request and exchanges the two occupants together after the named crewmate accepts that request. Boarding the new pilot first keeps the aircraft under human control. Leaving either seat, returning to briefing, or starting a new run clears the request. The existing seat handoff handles the viewpoint transition, and moving into an empty seat remains a single action. [Assisted Crew handoff](08-assisted-crew.md)

# ADR 11 — Spend personal credits on sortie unlocks

**Owner decision.** Save progression per player. Reward destroyed targets and finished objectives, add a mission-completion bonus and let players spend currency on their preferred branch. A crewmate with a shared aircraft can make it available to their partner for the sortie. [Phase 7 plan](../archive/phase-7-plan.md)

**AI decision.** Start with a two-target training strike and three purchases using existing island assets. Keep ordinary sandbox rooms available for practice. The same SQLite tables and transactions are used by local Node and by the existing Workers Free Durable Object. Store only a hash of the private profile recovery code. Commit reward receipts and balance changes together, and send wallet and debrief updates privately. [Playtest instructions](../guides/missions.md#arcade-progression-playtest) · [Workers Free storage limits](https://developers.cloudflare.com/durable-objects/platform/pricing/)

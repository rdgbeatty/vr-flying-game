# ADR 03 — Escort a moving convoy from the Flying Fortress

**Owner decision.** Implement Phase 4. The gunship shares one aircraft between a pilot and a side-facing gunner and protects a moving friendly convoy. [Phase 4 contract](../archive/PLAN.md#phase-4--flying-fortress-side-facing-gunship)

**AI decision.** Reuse the fixed-wing model, crew controls, strike targets and room snapshots. The server advances convoy and scout routes and decides mission outcomes. A port-facing station has a repeat-fire turret and a slower burst cannon. Route Assist follows the authored circuit with manual override. [Play and test](../guides/missions.md#portside-gunship)

# ADR 04 — Fly a payload sortie through drone waves

**Owner decision.** Implement Phase 5 Bomber Defense using the existing cooperative game. Give the pilot a navigation and payload objective and the gunner a defensive turret. [Phase 5 contract](../archive/PLAN.md#phase-5--bomber-defense-defensive-turrets-and-aerial-enemies)

**AI decision.** Use a single rear turret and a checkpoint, delivery, and exit route. The existing room and strike systems own the bomber's health, fictional drone waves, game projectiles, and retry. The host chooses enemy intensity at room creation. An endless mode reuses the waves and replenishes gunner ammunition while carrying hull damage forward. [Play and test](../guides/missions.md#bomber-defense)

# ADR 02 — Share one aircraft between pilot and gunner

**Owner decision.** Implement the Phase 3 Attack Crew milestone. Give the pilot independent flight and forward gun controls and give the gunner an independent turret and target designation. [Phase 3 contract](../archive/PLAN.md#phase-3--attack-crew-shared-aircraft-and-guided-game-weapons)

**AI decision.** Run Crew training in the tandem trainer using the existing room, island, and strike scoring. The server authorizes actions by seat and resolves guided game shots against a fixed target identity after a short delay. Pilot departure parks the aircraft and clears armed actions. Heading Hold uses the existing flight assistance. [Controls and test procedure](../guides/missions.md#attack-crew)

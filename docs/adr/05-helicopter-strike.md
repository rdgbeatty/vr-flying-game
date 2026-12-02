# ADR 05 — Share an attack helicopter on a low-speed strike

**Owner decision.** Implement Phase 6 using the existing cooperative room system. Give the helicopter a pilot with tactile flight and fixed guns, and a gunner with independent aim and guided game weapons. [Phase 6 contract](../archive/PLAN.md#phase-6--helicopter-handling-and-attack-helicopter-experience)

**AI decision.** Keep Flight practice and add Helicopter strike to the same aircraft layout. Limit horizontal speed in any direction and use one Hold control to cycle through position and altitude assistance. Cyclic input releases position hold and collective movement releases altitude hold. The strike reuses the server's target, damage, scoring, and reset paths. [Launch and controls](../guides/missions.md#helicopter-strike)

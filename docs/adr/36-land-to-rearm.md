# ADR 36 — Land to rearm

**Owner decision.** Land to rearm and repair (6). Set the helicopter's cruise speed to about 35 m/s on every map and defer a full handling pass (19). [Phase 9 plan](../phase-9-plan.md#owner-decisions)

**AI decision.** Starter Island and Outer Island each list their runway and a marked helipad as friendly service points. The Kestrel can land on suitable terrain with a slope under about 10°, a gentle descent and level attitude. On a runway, low throttle brakes a fixed-wing aircraft, rudder steers it at taxi speed, and takeoff power rotates it. Grounded aircraft below 3 m/s at a friendly point refill the mission loadout over 10 seconds, show progress on the HUD and crew screen, and keep the rounds loaded before departure. Task 9.4 adds health restoration inside `repairAndRearmAircraft` in the wave 2 merge. Task 9.6 can use the same service-point data for Gull Field, Ridge Strip, Pad Seven and Watch Hill. [Hollow Coast regions](../phase-9-theater.md#regions)

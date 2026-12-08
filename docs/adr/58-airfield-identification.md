# ADR 58 — Airfield identification in the cockpit

**Owner decision.** After the crew landed at North Field expecting to rearm, the owner asked for a cockpit warning at enemy fields. [Phase 10 owner decision 9](../phase-10-plan.md#owner-decisions)

**AI decision.** The moving map uses green REARM marks for friendly runways and pads, and red ENEMY marks with a white X on enemy runways. The pilot's annunciator warns below cruise speed within 2 km of the field's footprint and 300 m above its elevation. Once the aircraft touches down inside that footprint, the warning moves to the pilot's head-up alert and appears on both crew screens. The Hollow Coast briefings name the friendly runways and forward helicopter pads. All cues derive from existing service-point data and aircraft snapshots. [Physical-headset check](../../IMPLEMENTATION_STATUS.md#phase-10-headset-playtest)

# ADR 13 — Use a powered nose station with a stable seat

**Owner decision.** Replace the tandem’s pointer with a visible, articulated gun station and angled game projectiles. Use the supplied WWII-inspired design as the baseline, keep the Portside Gunship’s proven controls and preserve the room’s pilot and gunner ownership. [Design brief](../archive/WW2_NOSE_GUNNER_DESIGN.md)

**AI decision.** Use separate scene assets for the outer assembly, seated interior and yoke. Reuse the normalized aim commands, authoritative projectiles and buffered remote pose updates. Attach the local barrels to the same game mount offset while the seat and upper glazing frame remain stable. Keep the tandem’s established flight model and progression unlock. [Implementation evidence](../archive/ww2-nose-gunner-implementation.md)

# ADR 44 — Briefing, immersive input and strike entry points

**AI decision.** Concentrate briefing plan, suggestion, and aircraft commands in `Room.handleBriefingPlan`. Keep the existing connection routing and the room's membership, phase, profile, and command permission checks in their existing order. [Architecture](../ARCHITECTURE.md#where-to-change-things) · [Progression tests](../../tests/progression.test.ts)

**AI decision.** Use `readyAfterMenu()` for the cockpit's release and re-arm rule, with controller sampling and hand state owned by `CockpitInput`. Give strike effects, warnings, and sounds a single entry point, `StrikeView.receiveEvents()`, with pooled meshes, event order, and the replay cursor owned by the view. [Client tests](../../tests/client.test.ts) · [Strike view](../../src/client/strike-view.ts)

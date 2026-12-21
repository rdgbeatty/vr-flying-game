# ADR 82 — Measuring pilot-view GPU costs

**Owner decision.** Extend the successful USB experiment to measure foveation, both ranges of Hollow Coast terrain, the moving map, surface textures, cockpit instruments and any other likely costs on the physical headset.

**AI decision.** Use a fixed Bulwark free-flight snapshot in the disposable [Quest probe](../guides/quest-probe.md#hollow-coast-flight-tests). Change one feature per window, reverse the order, repeat full-scene controls and match runtime GPU readings to settled frames. Drive map redraws at the existing rate and exercise moving instruments separately. Distinguish hiding geometry from practical changes that keep the ground covered. Keep test hooks out of shipped game code.

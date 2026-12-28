# ADR 24 — Auto-lock for guided weapons

**Changed.** Nothing uses the turret's auto-lock now. The Seeker locks along its own ray ([ADR 63](63-gunner-tools.md)), and the glide bomb needs no lock ([ADR 85](85-gunner-stations.md#the-glide-bomb-console)).

**Owner decision.** “With a guided weapon selected, the target nearest the sight is locked automatically, with a lock box and a tone. The trigger launches. A/X cycles weapons.” [Phase 8 plan](../archive/phase-8-plan.md#82-auto-lock-replaces-mark)

**AI decision.** The room acquires the live target closest to the aim ray by angle within 8° and holds it within 12°. The existing 10–480 m sight-depth window still applies. Both crew members see the snapshot's designation as a world lock box. The gunner also gets a sight cue, a scope box where equipped, and a tone on lock changes. Guided launches validate the held lock against the latest aim before spending ammo or starting cooldown. The selected weapon and **No lock** appear on the readout. G on desktop and button 1 on a standard gamepad mirror A/X. Protocol version 13 removes the `mark` action. The emulated Quest 3 run confirmed A-button selection, a trigger pull preserving all three Pulse rounds without a lock, and a locked launch spending one round. [Locked sight and target](../gunner-evidence/auto-lock-locked.jpg) · [No lock readout](../gunner-evidence/auto-lock-unlocked.jpg)

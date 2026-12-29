# ADR 96 — Checkpoints instead of lives

**Owner decision, 27 December 2026.** Lives were "both too forgiving and too punishing at the same time": a loss refilled the bombs and ammunition, and the third could end a 20-minute game. In that evening's two Theater strikes, dying rearmed the crew in 1:52, while landing to rearm took 5:13. A loss now returns the crew to the last checkpoint, and no number of losses ends the mission.
- **Checkpoints** are the mission start, each finished objective, and each full rearm. Arriving at a site is not one: "The consequence of dying at an objective should be to refly from the previous objective."
- **Everything goes back together** when the crew shares an aircraft: targets, health, rounds and the mission's own clock. Nothing is topped up, because "landing to rearm or pressing forward should be a consideration by the crew."
- **With a wingman flying, only the lost aircraft goes back,** with the rounds it had left. The wingman's work and the targets already hit stand.
- **Total time and "No aircraft lost" still count.** The clock never goes back and every loss is recorded.
- **Veteran has the same rules:** "The challenge of veteran is more enemies, not more repetition."
- **Theater strike and North Field raid come first,** with their Veteran versions. The other Hollow Coast missions keep the three lives of [ADR 64](64-progression-and-economy.md) until the owner has flown these. When a defence mission follows, it saves only once every attacker is destroyed, and losing the fort or the convoy goes back to a checkpoint too.
- **Supply run has no time limit.** This removes the 18 minutes in [ADR 40](40-theater-missions-convoys.md). When it gets checkpoints, each delivery is one.

**AI decisions.**
- **The pose is never saved.** Three of the four objectives finished that evening were finished 11–20 m above the ground, under five seconds from impact. [`checkpointSpawn`](../../src/server/checkpoint.ts) builds the restart from the site instead: level, facing the nearest objective left, no closer to it than the site was, outside every live gun's reach, and 20 seconds clear of the ground with hands off. After a rearm the crew is already flying, just past the end of the runway or over the pad. [Tests](../../tests/checkpoints.test.ts) fly every restart in every aircraft.
- **With a wingman, health returns to what it was at the lost aircraft's checkpoint.** A rearm is a checkpoint only for the aircraft that rearmed; an objective is one for both.
- **Bombs that finish an objective after the crew goes down still count,** and that objective is their checkpoint.
- **A mission script starts again** rather than being rewound, because a running script cannot be copied. A mission's script must pick up from what is already achieved before the mission can set `checkpoints` in the [catalog](../../src/shared/missions/catalog.ts).
- **The crew is told.** The site and rearm banners say *Checkpoint*, and the loss notice says where the crew is going back to.
- **No protocol change.** The snapshot gains one optional field, which an older page ignores.

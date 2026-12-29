# ADR 96 — Checkpoints instead of lives

**Owner decision, 27 and 28 December 2026.** Lives were "both too forgiving and too punishing at the same time": a loss refilled the bombs and ammunition, and the third could end a 20-minute game. In that evening's two Theater strikes, dying rearmed the crew in 1:52, while landing to rearm took 5:13. On all nine Hollow Coast missions and their Veteran versions, a loss now returns the crew to the last checkpoint, and no number of losses ends the mission. This replaces the lives in [ADR 64](64-progression-and-economy.md).
- **Checkpoints** are the mission start, each finished objective, and each full rearm. Arriving at a site is not one: "The consequence of dying at an objective should be to refly from the previous objective."
- **Everything goes back together** when the crew shares an aircraft: targets, health, rounds and the mission's own clock. Nothing is topped up, because "landing to rearm or pressing forward should be a consideration by the crew."
- **With a wingman flying, only the lost aircraft goes back,** with the rounds it had left. The wingman's work and the targets already hit stand.
- **Losing the mission sends everyone back too:** the fort, the convoy or Gull Field falling, or the targets getting away in Valley run, Search and Interdiction. They return to the start or the last finished objective, and no aircraft is counted as lost.
- **A defence mission saves for a beaten wave only once every attacker is destroyed.** [ADR 97](97-fort-rounds.md) then rebuilt Close air support so that each wave ends before the next begins.
- **Total time and "No aircraft lost" still count.** The clock never goes back and every loss is recorded.
- **Veteran has the same rules:** "The challenge of veteran is more enemies, not more repetition."
- **Supply run has no time limit.** This removes the 18 minutes in [ADR 40](40-theater-missions-convoys.md).

| Mission | Saves a checkpoint, besides each full rearm |
| --- | --- |
| Theater strike, North Field raid | Each cleared site |
| Search | Each cleared area |
| Supply run | Each delivery |
| Intercept | The end of each wave |
| Close air support | Each beaten wave |
| Convoy escort | Every attacker destroyed |
| Interdiction | The first column stopped |
| Valley run | The Slot flown unseen, then the relay destroyed |

**AI decisions.**
- **A weak convoy or field is saved as it is,** and so was the fort until [ADR 97](97-fort-rounds.md) repaired it between waves. Skipping those saves was considered, and the owner was hesitant. Measured with nobody shooting, the last wave takes 4:04 to finish a fort at 10% and 5:33 at full health, and the last ambush 2:02 and 2:47 for the convoy. That is harder but winnable, and a wave that sometimes saves nothing would be hard to predict.
- **Losing the mission never returns the crew to a rearm.** A rearm can finish at any moment. Fort Lowen at 12% with a wave firing fell 11 seconds later, and the crew would lose it again every time. A crash after that rearm still goes back to the rearm.
- **The pose is never saved.** Three of the four objectives finished on the 27th were finished 11–20 m above the ground, under five seconds from impact. [`checkpointSpawn`](../../src/server/checkpoint.ts) builds the restart from the place instead: level, outside every live gun's reach, and 20 seconds clear of the ground with hands off. After a rearm the crew is already flying, just past the end of the runway or over the pad.
- **With a wingman, health returns to what it was at the lost aircraft's checkpoint.** A rearm is a checkpoint only for the aircraft that rearmed; the others are for both.
- **Bombs that finish an objective after the crew goes down still count,** and that objective is their checkpoint.
- **A mission script starts again and is told where it was.** A running script cannot be copied, and a rearm can save at any moment, so each script keeps its progress in `api.remember`. The missions keep their step-by-step scripts. [Tests](../../tests/checkpoints.test.ts) send every mission back every 19 seconds and require it to play out exactly as if it never had, and they fly every restart in every aircraft.
- **In Valley run, an aircraft can be seen only once it has been near the Slot.** Otherwise a wingman flying back from the start would give the crew away.
- **The crew is told.** The server announces each checkpoint for the banner, and the notice says what was lost and where the crew is going back to.
- **No protocol change.** The snapshot gains optional fields, which an older page ignores.
- **Theater runtime practice keeps three lives,** because its script does not remember.

# ADR 90 — The Islands as training

**Owner decision, 25 and 26 December.** After the first one, the Islands missions were "virtually the same" and lost the point of training. The owner read a [report](https://claude.ai/artifact/8dVGa4CeG258GAoGKqb8if) (private), approved its redesign, and added a flak lesson of their own.

- **Six lessons, flown in order,** each adding one skill:

| Lesson | What it teaches | Targets |
| --- | --- | --- |
| 1 · First strike | Point and shoot | Six trucks in a line, one hit each |
| 2 · Line up and kick | Line up early, then swing the nose with the rudder | Eight trucks in a loose cluster |
| 3 · Time on target | Hold your aim | Five trucks and three armored ones |
| 4 · First bombs | Buy Bombs, then splat a whole group | Three tight groups of six |
| 5 · First flak | Hit and turn away under fire | Two groups of three, under one flak gun |
| 6 · Bomb, gun or rearm | Choose when the bombs run out | Seven tight groups of five, for four bombs |

- **Hollow Coast opens after lesson 6.** This replaces the gate in [ADR 64](64-progression-and-economy.md), and Crew training retires.
- **Flak comes before the convoy, and stays simple:** "a few unarmored trucks defended by flak".
- **Convoy escort is longer, and its attackers no longer look like the convoy.** The two sides used to be the same blue truck.
- **Bombing sortie and Endless defense are archived.** Bombing sortie may come back; Endless defense is "shelved possibly forever".
- **Low-level strike is for the Kestrel only.** It and Outer Island strike are side missions that open after lesson 3.

**AI decision.** Everything below. The layouts are in [`lessons.ts`](../../src/shared/missions/lessons.ts), and changing one is a data edit.

- **One flak gun, not two.** The owner was torn. With one, turning away is always right. With two, turning from one can lead into the other, which is a second skill. A simulated Trainer that flew straight lost 1.8 aircraft a run, and one that weaved lost 0.5. Doubling the fire took those to 4.1 and 1.9. The gun is optional, and pays a challenge.
- **Training flak is weak, and losses never end the lesson.** It fires every 3 seconds for 8 damage. Standard flak fires every 1.5 seconds for 24.
- **Lessons 1–3 never run out of gun rounds.** In simulation lesson 3 emptied the Trainer's 80 rounds in seven runs out of eight, before anything had taught rearming. Lesson 6 teaches it.
- **Tips sit on the glare shield.** Each fits 32 characters, names the control the pilot is using, and changes with what they are doing. This keeps ADR 63's rule against help cards. The gun sight still counts the targets left.
- **Bombs are bought once, before lesson 4.** A pilot who can afford them must buy them to launch. One who can't flies with a borrowed load, so nobody gets stuck. Lessons 1–3 pay at least 200 credits without a challenge, and Bombs cost 100.
- **"Land to rearm" marks the runway** once the bombs are gone. A full load takes ten seconds.
- **Nobody loses a mission.** A profile that had opened Hollow Coast, or an Islands side mission, the old way keeps it. `formerly` in the catalog holds the old rule.
- **Archived missions stay in practice games** (`?practice`), unscored, because the combat tests fly them. Training strike is deleted; First strike replaces it.
- **The price curve holds.** The shop costs 85.6% of all the credits in the game, inside ADR 64's 85–90%.

## Convoy escort

The convoy drives 1.3 km from the south-west, round the north end of the runway, to the hangars. That takes 2 minutes 47 seconds; it used to take 26. Three waves of olive and red gun trucks cut it off, and a waypoint marks each one as it sets out.

| Simulated crew | Convoy at the end |
| --- | --- |
| Nobody shoots | Lost |
| Trainer, average pilot | Saved in 7 of 8 runs, with 8–50% health |
| Trainer, one wave ignored | Lost in 1 to 3 of 8 runs, depending on the wave |
| Portside on Route Assist, gunner firing in bursts | Saved, with over 90% |

Route Assist now flies laps timed to the waves, with the convoy and its attackers to the left, where the Portside's gunner faces. It adds power if it sinks well below the route, because long turns cost speed.

## Verification

The scripted pilot and gunner aim better than a new player and never panic, so the simulations compare settings. They don't predict a score. [Tests](../../tests/lessons.test.ts) check that every lesson completes, stands on open ground, and has tips that fit. The [headset check](../../IMPLEMENTATION_STATUS.md#phase-10-headset-playtest) is open.

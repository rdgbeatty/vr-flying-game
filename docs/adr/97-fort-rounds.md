# ADR 97 — Close air support in rounds

**Owner decision, 29 December 2026.** The owner asked how to improve the mission "both ways", as a game and for [checkpoints](96-checkpoints.md), and approved this design. It started from the owner's idea of a fort with a smaller health pool that refills between waves. A good checkpoint and good pacing need the same thing: a moment when the fight is over. So each wave is now a round of its own.
- **The next wave waits.** It sets out once an aircraft is over the fort, or takes off again after landing, so it is on its way while the crew flies back. It never comes within 20 seconds of the last one, and never waits more than 5 minutes. The 2:30 timer is gone.
- **A beaten wave repairs the fort and saves a checkpoint.** A loss returns the crew over the fort, with the wave still to come.
- **The fort has 200 health in place of 400.** Waves no longer overlap, so a smaller fort keeps the pressure on. Left alone, a wave takes about four minutes to arrive and another 50–80 seconds to destroy it.
- **The fort's bonuses count its lowest point,** or a repair would win them back.
- **Every wave asks for something else.**

| Wave | Standard | Veteran |
| --- | --- | --- |
| 1 | Valley Road, a tight line for one bomb | Pass Road |
| 2 | Hook Gully, under the ridge gun | Valley Road, under heavy flak |
| 3 | Pass Road, too spread out for one bomb | Hook Gully, spread out, with a mobile gun |
| 4 | Valley Road and Pass Road at once | Pass Road and Valley Road at once, with a hidden gun |

**What it replaces.** The run archive holds two solo flights of the old mission. In the win on 27 December the fort took no damage, no truck came closer than 830 m, and 74% of the time passed in stretches of 25 seconds or more without a shot. The ridge gun above Hook Gully caused all four losses in the two flights, and nothing warned about it. The win dropped eight bombs from loads of four, which only the refill after a loss allowed. In the crew model, the timer usually started the next wave before the last was beaten, so of three possible checkpoints Standard saved one and Veteran none.

**AI decisions.**
- **The Pass Road wave starts just past Kite Pass,** 2.6 km out in place of 4.4 km, so every wave needs about four minutes to reach the fort.
- **Each gun sets up with its own wave,** and the wave's banner names it. The last Standard wave has six vehicles in place of seven.
- **Stages can announce themselves** (`Stage.banner`), and an asset can raise an alarm (`Asset.alarm`): attackers within 500 m, the first hit, and half its health gone.
- **The waypoint stays on the leading truck** (`Stage.followLead`). It used to mark a fixed point on the road, which led the crew away from trucks already at the gate. Within 500 m its beam and ring hide, so they don't cover the target.
- **Length.** The [crew model](../../tests/mission-pacing.test.ts) now rearms between waves and goes back to checkpoints. It takes 13.9 minutes on Standard and 14.9 on Veteran with one rearm, against the owner's 10–15 ([ADR 65](65-mission-pacing.md)). Being shot down once adds a little over a minute.
- **Protocol 43.** The mission's units and stages changed, and a snapshot refers to both, so a page from before the release has to reload.

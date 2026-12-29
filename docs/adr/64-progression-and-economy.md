# ADR 64 — Progression and economy

**Owner decision.** These answers come from the [10.9 interview](../phase-10-plan.md#109-progression-and-economy) on 21 December 2026. They followed a review of the economy's numbers and the 18 December solo Swift run stats. At that point the Hangar sold 440 credits' worth of items, the missions paid 4,726 in all, and North Field raid had failed three times on losses.
- **Upgrades are few, and you can feel them.** Each upgrade changes what you can do. There are about two to four per aircraft or tool, not stat ladders.
- **The seat owns the upgrade.** A player's pilot purchases apply when that player flies. Their gunner purchases apply when they hold the tool. A crew still flies any aircraft either player has unlocked ([ADR 21](21-crew-shared-unlocks.md)).
- **Credits buy gunner tools and aids, airframe upgrades and pilot weapons.** Support upgrades were offered and not chosen: faster rearm, an extra life, and AA marked on the map.
- **A new gunner owns only the turret.** The designator, the Seeker and the glide stick must be bought, along with the [ADR 63](63-gunner-tools.md) aids: the stabiliser, the lead pipper, laser range and the long-range glide bomb.
- **Pilot weapons.** "I might need to think more about this … I was thinking more like 'more bombs' or 'more bullets' for the pilot. Larger explosion radius for the gun and bombs seems like a good idea. The pilot aimed guided bomb should not happen — that's specifically the gunner's role. I think rockets might make sense either traded for bombs to give an aircraft a different feel, or added to an aircraft that's short on other things." Later the same day, the owner settled pilot weapons in the [10.9.5 review](../phase-10-plan.md#1095-aircraft-jobs-and-pilot-upgrades):
  - **Each pilot upgrade is bought for one aircraft.** Armor plate bought for the Bulwark does not armor the Swift.
  - **Rockets replace the Kestrel's bombs.** They are a pilot weapon bought once, like Bombs, and only the Kestrel mounts them.
  - **Rockets reach about 600 m.** That is beyond the gun's 360 m but inside the AA's 700 m. Attacks from outside AA range stay the gunner's job.
  - **The upgrade list.** The owner approved the proposed jobs and upgrades, with Armor plate added to every aircraft:

    | Aircraft | Job | Pilot upgrades |
    | --- | --- | --- |
    | Trainer | The learner. Free. | Armor plate |
    | Swift | Fast solo striker | Ammo drum, Explosive rounds, Armor plate |
    | Bulwark | All-rounder two-seater | Armor plate |
    | Kestrel | Low and slow, with rockets in place of bombs | Ammo drum, Armor plate |
    | Portside Gunship | Orbits a target while its gunner works | Engines, Armor plate |
    | Lantern Bomber | Heavy bomber, the toughest | Bomb rack, Heavy bombs, Armor plate |
- **Harder versions are separate Veteran missions.**
  - Each Veteran mission has its own tile on the place page and opens once its Standard mission is completed.
  - It changes the layout and the enemies.
  - It is harder in four ways: heavier AA, AA sites that outrange the guns, mobile and hidden AA, and more and tougher targets.
  - Enemy fighter dogfights stay outside the plan.
- **There is one difficulty.** "I think we should do away with the 'relaxed' version of missions." Hard goes too, so the Difficulty picker goes. Standard kept three lives until [ADR 96](96-checkpoints.md) replaced them.
- **A loss costs only the run,** as it does now.
- **Each reward pays once per profile,** as in [ADR 31](31-mission-tree.md). There is no replay wage. "Replays can clear optional objectives that were skipped the first time to pay more."
- **The price curve.**
  - "About 75% of the way through Standard all aircraft should be able to be purchased."
  - "By the time Standard is clear, the player should have all aircraft and weapons, and have a few minor upgrades purchased as well."
  - "Veteran is for unlocking anything the player skipped, all the upgrades, and then the challenge of getting 100% completion."
  - "Something like 85%–90% completion should buy everything."
- **Each mission gets a few challenges.** Each pays once and shows on the mission tile and the debrief.
- **Hollow Coast opens after Island strike and Crew training.** "I think some of the Island missions need to be rethought … The idea is that the Island should be the tutorial / Training, and right now I'm not sure it fits that mark. The player should be comfortable with the game mechanics and what targets look [like] before moving on." That rethink is task [10.15](../phase-10-plan.md#1015-islands-as-training).
- **The Suited badge goes, and each aircraft gets a job.**
  - Remove the Suited badge and the preselected aircraft.
  - Each aircraft finds its niche through its own upgrades and weapons.
  - The Bulwark becomes the all-rounder that is best at nothing.
- **Hosted profiles are erased** when the new economy ships, as [ADR 31](31-mission-tree.md) did.

**AI decisions.**
- **Completion** is the share of all the credits the game can pay, counting Veteran missions and challenges.
- **A catalog test enforces the price curve,** as [`tests/mission-pacing.test.ts`](../../tests/mission-pacing.test.ts) does for mission length.
- **Prices** rise to hundreds of credits. The first purchase comes after about two missions.
- **The Bulwark stays the cheapest two-seater,** so a crew gets flying together early.
- **Veteran missions are for Hollow Coast only.** The Islands are training. Veteran versions of Theater strike and North Field raid come first.
- **Veteran starting values:** Hard's AA fire with three lives. Each Veteran mission pays whatever the curve needs.
- **The gate covers all of Hollow Coast.** Supply run opens after Low-level strike and Crew training, so no Hollow Coast mission opens before both gate missions are complete. A mission already completed stays open.
- **Choosing a mission keeps the crew's aircraft.** If it cannot fly there, the lead takes the first owned aircraft that can, in Hangar order, then a crewmate's. If there is none, the briefing says what the mission needs.
- **The page is called the Hangar shop.** Its tile says how many credits there are to spend, because the owner wasn't sure what "Hangar" meant. Aircraft, Pilot and Gunner headings say when each item is yours.
- **An empty clip is the only sign of an unowned tool in the cockpit.** The weapons line, help and lesson leave it out too. The glide monitor stays, because it belongs to the aircraft.
- **An aim message that carries an unowned tool is ignored whole,** without an error. The game's own client never sends one.
- **Practice games supply every item,** as they did before the shop.
- **Gunner upgrades** ([10.9.4](../phase-10-plan.md#1094-gunner-upgrades)):
  - **The stabiliser runs in the gunner's client,** where the aim lives, so the sight, the riding view and the guns all move together. It holds the world point the ring marks, or a point 480 m out over open sky. Moving the yoke, stick or mouse picks a new point. At a travel stop the turret waits, and picks the point up when it comes back within reach.
  - **The lead pip marks the target nearest the ring,** within 12° of it. It is a cyan diamond that turns green when the guns are on target, and it is faint beyond the guns' 480 m.
  - **Laser range reaches 1,200 m.** The long-range glide bomb glides 1,800 m. (It also doubled the lock's reach until [ADR 85](85-gunner-stations.md#the-seeker-and-the-glide-bomb-what-the-first-versions-taught) removed the lock.)
  - **Prices** are 100 credits for the Lead pipper, 150 for Laser range, and 200 each for the stabiliser and the long-range glide bomb. The curve leaves 474 credits after the aircraft, weapons and tools, and three upgrades must fit in that.
  - **Practice games fly without upgrades,** the pilot's or the gunner's, so an aircraft or tool there behaves as it was sold.
- **Pilot upgrades and rockets** ([10.9.5](../phase-10-plan.md#1095-aircraft-jobs-and-pilot-upgrades)):
  - **The aircraft is refitted when its pilot changes.** A new pilot brings their own upgrades. Damage keeps its share of the aircraft's health, and spent rounds stay spent. An empty pilot seat keeps the last pilot's fit.
  - **Low-level strike and Supply run now load the release trigger's weapon,** so the Kestrel has its rockets in both. Fixed-wing aircraft can bomb in Low-level strike too.
  - **Rockets fly straight along the nose at 240 m/s.** The aircraft's own motion does not carry them, so the pipper sits still on the nose line. A pull fires a pair, and the next pair is ready 0.8 s later.
  - **Rockets are halved only by a bunker's armor.** One pair kills an armored vehicle, and a bunker takes two.
  - **The rocket pipper is a square around the gun's ring.** It is gold, green when a pair fired now would hurt a target, and faint past 600 m.
  - **Rockets and Explosive rounds burst against a target's hull, not its centre,** so a near miss counts where it looks like one. An explosive round hurts the target it struck once, and its neighbours within 4 m as much.
  - **Explosive rounds, rockets and Heavy bombs draw a flash sized to their blast.**
  - **The Kestrel cannot fly the Bombing sortie.** Its payload is a bomb.
  - **The pods are always on the Kestrel,** whether or not its pilot owns Rockets.
  - **Prices** are 150 credits for Rockets, and 100 to 250 for each upgrade. The cheapest are Armor plate for the Trainer and the Bulwark. The dearest is Explosive rounds.
  - **The Hangar shop has three pages:** Aircraft, Pilot and Gunner. Twelve pilot upgrades made one page too long. Each names its aircraft first.
- **Challenges** ([10.9.6](../phase-10-plan.md#1096-challenges)):
  - **Each challenge pays 20 credits,** as each time bonus did. The whole crew meets one together, and every seated player is paid.
  - **The Islands keep both of their times and add "No crash or reset".** The exceptions are Convoy escort, which has no time to beat, and the Bombing sortie, which keeps one time and adds every drone and the bomber's health.
  - **Hollow Coast missions keep only the faster time,** and swap the slower one for something the mission is about: a bonus site, every AA gun, the health of what you defend, or no aircraft lost. Close air support has no time to beat.
  - **Endless defense has none,** because it never completes.
  - **A manual reset counts as a loss,** or it would be a way around one.
  - **A stop to rearm counts after one second of service.** Valley run ends with a landing at Ridge Strip, which finishes the mission sooner than that.
  - **Challenges are checked at the moment the mission completes.** Targets destroyed afterwards do not count.
  - **The briefing lists the challenges too,** with a tick on those you have done, so you know them before you launch.
  - **A saved profile lists its challenges in a table of its own.** The profile version stays at 3, so no profile is erased. Time bonuses paid under their old names can be earned again as challenges.
- **New enemies** ([10.9.7](../phase-10-plan.md#1097-new-enemies)):
  - **Heavy flak reaches 1,100 m and light flak still reaches 700 m.** Heavy flak fires half as often, but its shells fly at 300 m/s instead of 165 m/s and hurt 1.5 times as much. It takes 60 damage.
  - **Mobile AA drives for a while, then parks for 16 seconds.** It needs 1.5 seconds to set up before it fires, so a crew that sees it stop has a moment to act.
  - **Hidden AA appears on the map, with its ring, at its first shot,** and stays there until the mission restarts.
  - **An armored truck takes 60 damage,** which is one laser missile.
  - **A hardened bunker loses at most half its health to any one hit.** Two of any bomb or missile destroy it, and no upgrade makes it one.
- **Veteran missions** ([10.9.8](../phase-10-plan.md#1098-veteran-missions)):
  - **All nine Hollow Coast missions have a Veteran version,** next to its Standard one on the place page.
  - **Each keeps its Standard mission's goal** and changes the layout, the guns and the targets.
  - **No Veteran gun can reach a friendly field, a friendly pad or a starting point.** A test checks this against the terrain.
  - **They pay less than Standard missions,** about 170 to 200 credits each with every challenge. Standard already pays most of the shop's price, so more would break the owner's 85–90% curve. Everything now costs 85.5% of all the credits in the game.
  - **Fly next offers every open Standard mission first.**
- **Rollout.**
  - One difficulty, the new Hollow Coast gate and the Suited removal ship first.
  - The shop, the gunner's kit and the profile erase ship together.
  - Gunner upgrades, aircraft jobs, challenges, new enemies and Veteran missions follow, and each keeps the curve test passing.
- **Upgrade starting values,** to tune after a headset playtest:
  - Armor plate: 25% more health
  - Ammo drum: 50% more rounds
  - Bomb rack: two more bombs
  - Heavy bombs: blast radius from 29 m to 40 m
  - Explosive rounds: a 4 m burst
  - Engines: 20% more thrust
- **Handling upgrades** are left out while the owner tunes handling (10.14).

Briefs 10.9.1–10.9.8 in the [Phase 10 plan](../phase-10-plan.md#1091-one-difficulty) carry the details.

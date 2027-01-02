# Missions and arcade play

How to start and play each mode. For keys and controller mappings shared by every mode, see [Controls](controls.md).

## Arcade progression playtest

1. Select **Fly**. The briefing hub opens on **First strike** with a **Trainer**. Alone, select **Launch**. Your first flight creates a flight profile. To play together, select **Invite a friend** on the same page, before you fly or during a flight ([ADR 103](../adr/103-rooms-are-for-two.md)). Your partner selects **Join game** and gets a profile the same way. With a single-seater, each player flies their own; with a two-seater, the guest takes the open seat. The guest selects **Ready**, then the host selects **Launch**.
2. Fly at the line of trucks and follow the tip on the glare shield. One hit stops each truck. On desktop hold **Space** to fire. On Quest, choose **Enter VR**, grip the stick and squeeze its trigger to fire. Rewards come in buckets, and each pays a profile once per mission: 1 to 20 credits per kill up to every target (a better run pays only the extra kills), 20 for each of the mission's two or three **challenges**, such as beating a time or losing no aircraft, and a first-clear bonus. The briefing lists the challenges and ticks those you have done. Every seated player earns. **End mission for crew** keeps the credits already saved.
3. Return to **Lobby** to see the debrief's **Kills**, **Challenges** and **First clear** lines, with each challenge and what it paid. The host selects **Back to briefing**. Completing a mission opens the next. The Islands are six [lessons](#the-islands) in order. The third also opens **Outer Island strike** and, for the Kestrel, **Low-level strike**. The last opens **Convoy escort** and Hollow Coast, starting with **Theater strike**. The Mission page opens on one card per place, **Islands** and **Hollow Coast**, with progress or what opens the place. Inside a place, missions sit in rows and show **New**, a best time once completed, or what opens them, with the challenges you have done. Every mission flies at one difficulty ([ADR 64](../adr/64-progression-and-economy.md)). Each player spends credits in the **Hangar shop** on aircraft, **Bombs** for the seat they fly, and the gunner's **Laser scope**, **Seeker** and **Glide bomb**. Aircraft are shared by the crew; bombs and gunner weapons work only for the player who bought them, so a new gunner starts with the turret, and with the Portside's cannon. Practice games supply everything. A new mission keeps the crew's aircraft when it can fly there. Otherwise it takes the first one you own that can, in Hangar order, or a crewmate's. If no one owns one, the mission says what it needs, such as **Needs a helicopter**. Launch again on the same invite. Either player's two-seater can carry the crew, and the crew can fly any mission either player has opened.
4. **Settings** shows your private recovery code on desktop. The browser remembers the profile. To use the same profile on another browser, choose **Restore flight profile** and enter the code. You play in one window at a time: opening the game again moves your flight or game there, and **Play here** brings it back. Keep it private because it grants access to the wallet. Local profiles and hosted profiles are saved separately.

On Quest, select **Enter VR** on the home page. It opens the [dispatch desk](../dispatch-handoff.md). Press **B** or **Y** there for the full menu. Touch a tile with a fingertip or the tip of a controller, or move the highlight with either thumbstick and press **A** (or **X**) to select; **B** (or **Y**) goes back. The trigger does nothing in menus. Local servers default to `.iwsdk/profiles/flight.sqlite`. Use `npm run preview -- --profiles-db /path/to/flight.sqlite` for an isolated local playtest.

### Practice games for testing

Add `?practice` to the URL, for example `http://localhost:8443/?practice`, to show **Practice**. Practice games are unscored and offer every mission and aircraft. The sections below use them to set up each mode.

## The Islands

Six short lessons on Starter Island, each with one new skill. The strip on the glare shield shows a tip that changes with what you are doing. [ADR 90](../adr/90-islands-training.md)

1. **First strike.** Six trucks in a line. Put the nose on the first, fire, and ease up to walk along the line.
2. **Line up and kick.** A loose cluster of eight. Turn toward it early, level the wings, then move the nose from truck to truck with the rudder: the thumbstick on your throttle hand, or **Q** and **E**.
3. **Time on target.** Three grey armored trucks take six hits each. Hold the guns on one for the whole pass. The gun never runs out in these first three.
4. **First bombs.** Three tight groups, one bomb each, with one to spare. Buy **Bombs** in the Hangar shop first. If you can't afford them yet, you fly with a borrowed load.
5. **First flak.** Two groups of trucks under one flak gun. Flak aims where you are heading, so keep turning. The gun is optional, it hits softly, and losing an aircraft doesn't end the lesson.
6. **Bomb, gun or rearm.** Seven groups and four bombs. Gun down the rest, or land on the runway and stop for ten seconds to rearm.

Then try **Convoy escort**. Three blue haulers drive round the island to the hangars, and three waves of olive and red gun trucks cut them off. A waypoint marks each wave as it sets out. Leaving one wave alone hurts; leaving them all loses the convoy.

## Theater practice

Open the game with `?practice` and choose **Practice**. In the briefing's **Mission** tile, choose a practice mission, select your aircraft, and launch once the guest is ready if you're playing together.

- **Hollow Coast free flight.** Launch from Gull Field to explore Hollow Coast with unlimited ammunition. Follow the Long Valley through the Gorge or try the Slot canyon.
- **Theater runtime practice.** Fly the staged range on Starter Island in a Trainer. Follow the heading caret and magenta beam as waypoints change. Look for the convoy, the air patrol, and ground targets along the way. [Moving map controls](controls.md#moving-map)

Anti-aircraft fire can bring an aircraft down. On Hollow Coast that returns you to the last [checkpoint](#hollow-coast-missions); in Theater runtime practice you come back near the start, and the third loss ends the mission. Land and slow down at a friendly service point to rearm and repair. Check the service percentage before taking off. [Damage and respawn](../adr/35-damage-and-respawn.md) · [Wave 2 integration](../adr/42-wave-2-integration.md)

## Hollow Coast missions

**Bomb, gun or rearm** opens **Theater strike**, which opens North Field raid, Valley run, Close air support, Search, Hollow Coast convoy escort, Convoy interdiction and Intercept. Completing Low-level strike as well opens Supply run. Each mission takes a two-player crew 10–15 minutes on Standard. Land and slow down at a friendly airfield or pad to rearm. [ADR 39](../adr/39-theater-missions-a.md) · [ADR 40](../adr/40-theater-missions-convoys.md) · [ADR 65](../adr/65-mission-pacing.md)

The glare shield strip, the gunner's display and the turret sight count the targets left to complete the mission. Each objective kill chimes and shows a banner, and a site that falls gets a fanfare and a fireball. When the last target falls, **MISSION COMPLETE** counts down for five seconds. In VR the crew is then back at the [dispatch desk](../dispatch-handoff.md), with a card that says how the flight went and the next mission glowing on the map. In a browser the debrief opens, and the host's **Fly next** launches the mission that the completion opened, or the next one at the same place, with the same aircraft and seats. If the crew cannot fly it yet, the room waits in the briefing with it chosen.

**Checkpoints.** There is no limit on losses. The start, each full rearm and the moments below save a checkpoint, and a banner says so.

| Mission | Saves a checkpoint |
| --- | --- |
| Theater strike, North Field raid | Each cleared site |
| Search | Each cleared area |
| Supply run | Each delivery |
| Intercept | The end of each wave |
| Close air support | Each beaten wave |
| Convoy escort | Each beaten ambush |
| Interdiction | The first column stopped |
| Valley run | The Slot flown unseen, then the relay destroyed |

- **Sharing an aircraft:** after a loss you both go back to the last checkpoint with the health and rounds you had then, and the targets hit since come back.
- **Flying two aircraft:** only the one that went down goes back, with the rounds it had left.
- **Losing the mission,** such as the convoy or an escaping column, sends everyone back to the start or the last checkpoint in the table. A rearm since then doesn't count.
- **Challenges** still count the run's time and every aircraft lost.

[ADR 96](../adr/96-checkpoints.md)

- **Theater strike.** Destroy the Gorge depot and the Table bunkers. The Millbridge yards are an optional bonus. The waypoints lead to the primary sites still standing.
- **North Field raid.** Destroy the aircraft and fuel on North Field's apron. The Needles battery is an optional bonus. North Field is enemy ground: rearm at Gull Field or Ridge Strip.
- **Valley run.** Fly the Slot canyon from its mouth to the relay at its north end, through each bend's checkpoint. Keep the caret on the rim band, right of the waypoint cue, out of the red: 3 s more than 15 m above the rim and the relay drives off. Destroy the relay, then land at Ridge Strip.
- **Close air support.** Stop four waves on the road to Fort Lowen: down the Valley Road, down Hook Gully under an AA gun, over the Pass Road, then on two roads at once. A beaten wave repairs the fort. The next one waits until you are over the fort or take off again after landing, five minutes at most, so rearm between waves if you need to. An alarm sounds when trucks come within 500 m of the fort. [ADR 97](../adr/97-fort-rounds.md)
- **Search.** Real vehicles hide among decoys that look the same. Fly within 600 m with a clear view to mark a real one, then destroy it. Clear Millbridge, then the Needles, then stop the last ones before they reach North Field.
- **Hollow Coast convoy escort.** Follow the friendly convoy from Gull Field to Camp Ferris. Intercept each ambush on its approach, before it can fire on the trucks. They come one at a time. Each one you beat repairs the convoy and saves the game, and the next waits until then. An alarm sounds when trucks come within 500 m of it. [ADR 97](../adr/97-fort-rounds.md#convoy-escort)
- **Convoy interdiction.** Stop the lead three or any eight vehicles in each of two columns before they reach North Field. The first column carries heavier armor and the second leaves the Slot relay once the first is stopped. The covered bridge shelters passing trucks.
- **Intercept.** Stop four waves of bombers and escort drones before the bombers reach Gull Field. Each bomber that gets through damages the airfield.
- **Supply run.** Fly a helicopter from Pad Seven to Gorge bench, East Millbridge field, Watch Hill, Gull Field and Ridge Strip. Settle on the ground for five continuous seconds at each site. There is no time limit.

### Veteran missions

Completing a Hollow Coast mission opens its **Veteran** version, beside it on the Mission page. The goal is the same, but the layout changes, the flak fires faster and hits harder, and you meet new enemies. Checkpoints work as they do in the Standard version. [ADR 64](../adr/64-progression-and-economy.md)

- **Heavy flak** reaches 1,100 m and has its own, larger ring on the map. The **Laser range** upgrade outranges it. Otherwise use the terrain to get close.
- **Mobile flak** drives along a road, parks and then fires. Hit it while it drives.
- **Hidden flak** is not on the map until it first fires.
- **Armored trucks** take one laser missile. A **hardened bunker** takes two bombs or missiles.

To see them without flak on all sides, fly **Theater runtime practice** to the proving ground beside the runway.

## Strike Squadron

Start a practice game, choose **Strike mission** and a **Trainer**, and have the second player join in their own trainer. The guest selects **Ready** and the host launches. Each aircraft starts lined up with a row of two range robots. Destroy all four for a shared score of 500 points. Gold diamonds mark live targets, bars show their health, and a green sight flash confirms your hits. The bomb's landing ring turns green when a live target is in its game blast zone.

| Action | Tracked Quest Touch controllers | Desktop | Standard-mapped gamepad |
| --- | --- | --- | --- |
| Fire fixed gun | Hold the cyan stick with grip and squeeze trigger on that same controller. | Hold Space | Hold A or Cross |
| Release bomb | Press A/X on the stick controller, or reach for the guarded **BOMB** switch beside the stick and press trigger. | B or **Drop bomb** | B or Circle |

Aircraft reset returns that aircraft to its approach and reloads it. A range restart returns both aircraft to their approaches and resets targets, ammo, and score. **Free play range** gives you unlimited ammo and respawns destroyed targets after three seconds. Gun rounds travel in the direction the barrel points. Aim at the vehicle beneath the diamond and lead moving targets. Hold the Seeker on a target or its diamond to lock.

On headsets, try one pilot on the gun while the other drops a bomb. Compare the shared target health and score, then restart from the host seat. Check that releasing grip, interrupting controller tracking, or opening the headset system menu stops sustained fire.

## Attack Crew

Start a practice game and choose **Crew training** with the **Bulwark**. It is archived from Arcade ([ADR 90](../adr/90-islands-training.md)). Take **Pilot** and **Gunner**, ready up, and launch. Both players share a 500-point objective across four range robots.

| Action | Tracked Quest Touch controllers | Desktop |
| --- | --- | --- |
| Pilot fires forward guns | Hold the cyan stick and squeeze its trigger. | Hold Space |
| Pilot holds heading | Press the cockpit **Hold** switch. Use pitch, roll, or yaw to take over again. | H or **Heading Hold** |
| Gunner aims | Squeeze either or both handles of the turret yoke and push them the way you want to turn: sideways to traverse, up or back to raise the guns. The column bends after your hands, and in VR your seat turns with the ball. Release to hold the aim. With both grips free, use the right thumbstick, or the left with **Stick on left**. | Move the mouse over the flight view or use a gamepad stick. |
| Gunner selects a weapon | Haul it out by its yellow handle. | G, L or J |
| Gunner fires | Squeeze trigger on a hand holding the yoke, or on the thumbstick controller when aiming with the stick, for turret fire. A held tool's trigger launches its own weapon. | Space |

Gun rounds travel from the moving barrels. Aim at the robot below the floating diamond. For a Glide bomb, pull down the station beside your stick hand and press **FIRE** (**G**, then Space on desktop). It leaves straight ahead of the aircraft and needs no lock. The **Seeker** is on the yoke and the **laser scope** hangs from the roof, each with a yellow handle, or use **J** and **L** on desktop ([Seeker and laser controls](controls.md#controls)). Both players can see the brackets on the Seeker's target. **Yoke reach** on the crew screen's Comfort page cycles through Standard, Near and Far. **Center view** resets the seated view and preserves the gun’s aim. The pilot’s Heading Hold captures the current heading while the pilot manages power.

A Seeker flies to its locked target. After a Glide launch, steer the bomb down toward the robot by leaning the station's stick in VR, with the desktop mouse or arrow keys, or with the gamepad's left stick. Letting go of the stick flies the bomb straight. The bomb bursts on contact and can hit nearby robots. It is lost after 1,200 m, or 1,800 m with the **Long-range glide bomb** upgrade. [Glide controls and the view from the bomb](controls.md#controls)

For a fresh approach, the pilot can press **Reset** to return the Bulwark to its start and reload both stations. The host can use **Retry mission** on the crew screen or the desktop panel to reset the entire mission. To swap, both players use **Return to lobby**, which is **Return to hangar** in VR, before taking the other seat. An empty pilot seat engages Assisted Crew while the gunner is aboard. Changing seats, disconnecting or restarting cancels the active Glide.

For headset verification, use the [Bulwark and Lantern turret checks](../../IMPLEMENTATION_STATUS.md#cockpit-and-crew).

## Portside Gunship

In a practice briefing, choose **Convoy escort** with the **Portside Gunship**. Take **Pilot** and **Gunner**, ready up, and launch. Give the gunner a view to port, the left side of the aircraft. Gold diamonds mark the gun trucks and the teal rectangle marks the three friendly haulers. Both cockpits show convoy progress, health, and score.

| Role | Tracked Quest Touch controllers | Desktop |
| --- | --- | --- |
| Pilot | Fly with the stick and throttle. Press **Hold** for Route Assist. Move the stick or yaw control to take over. | Fly as usual. H or **Route Assist** toggles the circuit. Any manual pitch, roll, or yaw overrides it. |
| Gunner | Grip the amber lever. Move it sideways to turn, push away to lower the barrels, and pull back to raise them. Press A or X to switch weapons. Squeeze the trigger on the grabbed lever to fire. | Aim with the mouse. G switches weapons and Space fires. |

The aiming lever centers when you let go, and the guns hold their last aim. The **Turret** is rapid fire. The **Burst cannon** has a thicker blue flash and a longer cooldown. Both use the side sight. Route Assist flies laps timed to the three waves, with the trucks to port, and adds power if it sinks well below the route. The pilot manages power and can leave the circuit to give the gunner a better angle.

Protect the convoy until it reaches the destination. The trip takes under three minutes. Gun trucks near the convoy drain its health. Each one destroyed scores 100 points, and a surviving convoy earns a 150-point bonus for a maximum of 850. A lost convoy ends the run. Use **Retry mission** as host to start over. The pilot's **Reset** moves the aircraft back to its initial approach and reloads the gunner's weapons.

When flying solo, open **Mission** on the crew screen and select **Switch to gunner** beside the aircraft controls. Assisted Crew flies while you aim the turret. Select **Take controls** from the gunner's Mission screen to return to the pilot seat. The desktop flight panel offers the same two buttons.

On headsets, check that the gunner begins facing out the left side and can turn their head independently of the aircraft and the gun. Try both weapons while the pilot follows the route and then takes over. Compare the convoy outcome with a second headset or a desktop client.

## Bomber Defense

Both missions here are archived from Arcade ([ADR 90](../adr/90-islands-training.md)) and remain in practice games. In a practice briefing, choose **Bombing sortie** and the **Lantern Bomber**. Take **Pilot** and **Gunner**. The host can launch after both players select **Ready**.

- **Pilot.** Fly through the checkpoint, follow the cyan marker to the payload gate, then release when it turns green and the panel says **Drop payload now**. Use **B**, the desktop **Drop payload** button, **A/X** on the stick controller, or the cockpit **Bomb** switch. After the payload arrives, fly through the exit gate. Heading Hold remains available.
- **Gunner.** The gunner rides a ball turret under the fuselage, aft of the wing. It turns all the way round and from 10° above level to straight down, starting toward the tail. On desktop, aim with the mouse and fire with Space. In VR, use the same two-handed yoke as the Bulwark nose and squeeze a trigger to fire; your seat turns with the ball and the horizon stays level when the bomber banks. Ahead of the wing, near level, the belly, nacelles and propellers are in the way: the sight ring and panel lamp turn amber and the guns stop. Use **G** on desktop or **A/X** in VR to alternate the rapid-fire turret and the burst cannon.
- **Both players.** Defend the Lantern bomber through two waves. The displays show shared hull health and wave progress. Destroying drones, delivering the payload, and reaching the exit earn team points. The sortie stops when the hull reaches zero. The pilot can use **Reset** to retry, or the host can use **Retry mission**. The sortie and in-flight shots pause while the pilot seat is empty. In two single-seaters, the lead carries the payload and the wingman flies behind it to shoot the drones; both pilots have forward guns.

Choose **Endless defense** to stay airborne through repeating waves for score. The gunner gets fresh ammunition at each wave. Hull damage carries over, and the pilot must keep the aircraft inside the island flight area.

On headsets, slew the ball slowly through a full circle and down, then check the view while the pilot banks. Have the pilot release the payload while the gunner tracks a drone, then compare hull health, score, and the outcome across both clients.

## Helicopter strike

In a practice briefing, choose **Helicopter strike** with the **Kestrel helicopter**. Take **Pilot** and **Gunner**, ready up, and launch. Start in a low hover outside the range and destroy the four marked robots for 500 shared points. Choose **Flight practice** with the same aircraft to practice the hold controls solo.

| Pilot action | Tracked Quest Touch controllers | Desktop |
| --- | --- | --- |
| Translate | Grip the cyan cyclic and push it toward the direction of travel. The stick-hand thumbstick is a fallback. | W/S forward and back, A/D left and right |
| Climb, descend, and turn | Grip the amber collective. Move it toward the nose to climb or back to descend. Use the other-hand thumbstick left/right for yaw. | Shift/Ctrl collective, Q/E yaw |
| Hold position or altitude | Press A/X on the collective hand, or flip the **HOLD** toggle. Each press cycles Hover Hold, Altitude Hold, and off. | H or **Hover / altitude hold** |
| Fire fixed guns | Hold the cyclic and squeeze its trigger. | Hold Space |

**50% collective** holds altitude in a level hover. Release the cyclic in Assist to level and slow down. Hover Hold brakes and returns the helicopter to the captured position. Cyclic input changes Hover Hold to Altitude Hold so you can translate at the captured height. Yaw can turn the helicopter in place. Moving the collective beyond its dead band returns vertical control to the pilot. **F** or **Assist** toggles Direct mode for pilots who want to manage tilt themselves.

The gunner uses the amber aim grip or mouse independently of the pilot. Space or the trigger on the grabbed grip fires the turret. The Kestrel carries no Glide bomb. A pilot who owns **Rockets** fires them in pairs along the nose with the trigger on the collective, or **B** on desktop: put the square on a target and fire when it turns green. They reach 600 m. The **Seeker** hangs low on the centre console: squeeze to take it, or press **J** on desktop, and wait for its steady tone before launching. The pilot can reset the helicopter to the approach and reload both stations. The host can use **Retry mission** to restore the targets and score.

On headsets, check that the pilot can engage Hold, turn in place, translate at the captured altitude, and override with collective. Fly a strike while the gunner locks and launches. Repeat with roles swapped and try disconnecting a pilot during a climb.

## Assisted Crew

An autopilot always flies a two-seater whose pilot seat is empty while someone is aboard. A solo player can take either seat; choose **Gunner** or **Observer** to begin with the assist flying from the mission's starting position. To set up your own pass, choose **Pilot**, fly into position, and use **Switch to gunner** on the desktop panel or the crew screen's Mission page. **Take controls** returns you to the open pilot seat without leaving the room or restarting the mission.

Straight & Level holds the captured heading and altitude and brings fixed-wing aircraft toward cruise speed. The helicopter keeps its forward pace or stays in a hover if you hand off from a hover. Use **Take controls** before the play-area boundary, for every turn and approach, and to release a bomber payload. On the runway, take controls to depart. Another player can join and take the open pilot seat. On a headset, check that the view fades between seats, that held fire stops during a handoff, and that you can take the pilot seat and continue the same sortie.

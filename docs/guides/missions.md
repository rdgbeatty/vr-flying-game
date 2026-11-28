# Missions and arcade play

How to start and play each mode. For keys and controller mappings shared by every mode, see [Controls](controls.md).

## Arcade progression playtest

1. Select **Start game**. Your first game creates a flight profile. The briefing hub opens on **Training strike** with a **Trainer**. Your partner selects **Join game** and gets a profile the same way. With a single-seater, each player flies their own; with a two-seater, the guest takes the open seat. The guest selects **Ready**, then the host selects **Launch**.
2. Fly toward the two marked robots. On desktop hold **Space** to fire. On Quest, choose **Enter VR**, grip the stick and squeeze its trigger to fire. Each seated player earns 10 credits per destroyed target. Clearing both adds 20 for the objective and 20 for completing the mission, for 60 per player. **End sortie for crew** keeps the credits already saved.
3. Return to **Lobby** to see saved earnings. The host selects **Back to briefing**. Each player opens **Hangar** to spend 40 credits on **Arcade payload** for their trainer, **Tandem trainer** for a shared crew sortie, or **Second Shift** for a four-target strike. The host opens **Mission** and picks a newly unlocked mission, which preselects its suggested aircraft; **Aircraft** offers any other compatible one. Launch again on the same invite. Either player’s two-seater can carry the crew.
4. **Settings** shows your private recovery code on desktop. The browser remembers the profile. To use the same profile on another browser, choose **Restore flight profile** and enter the code. Keep it private because it grants access to the wallet. Local profiles and hosted profiles are saved separately.

On Quest, select **Enter VR** on the home page. Touch a tile with a fingertip or the tip of a controller, or move the highlight with either thumbstick and press **A** (or **X**) to select; **B** (or **Y**) goes back. The trigger does nothing in menus. Local servers default to `.iwsdk/profiles/flight.sqlite`. Use `npm run preview -- --profiles-db /path/to/flight.sqlite` for an isolated local playtest.

### Practice games for testing

Add `?practice` to the URL, for example `http://localhost:8443/?practice`, to show **Start practice game**. Practice games are unscored and offer every mission and aircraft. The sections below use them to set up each mode.

## Strike Squadron

Start a practice game, choose **Strike mission** and a **Trainer**, and have the second player join in their own trainer. The guest selects **Ready** and the host launches. Each aircraft starts lined up with a row of two range robots. Destroy all four for a shared score of 500 points. Gold diamonds mark live targets, bars show their health, and a green sight flash confirms your hits. The bomb's landing ring turns green when a live target is in its game blast zone.

| Action | Tracked Quest Touch controllers | Desktop | Standard-mapped gamepad |
| --- | --- | --- | --- |
| Fire fixed gun | Hold the cyan stick with grip and squeeze trigger on that same controller. | Hold Space | Hold A or Cross |
| Release bomb | Press A/X on the stick controller, or reach for the amber **Bomb** button and press trigger with a free hand. | B or **Drop bomb** | B or Circle |
| Restart range | The room host reaches for the blue **Retry** button and presses trigger. | Host presses M or **Restart range** | Use the desktop button |

Aircraft reset returns that aircraft to its approach and reloads it. A range restart returns both aircraft to their approaches and resets targets, ammo, and score. **Free play range** gives you unlimited ammo and respawns destroyed targets after three seconds. Gun rounds travel in the direction the barrel points. Aim at the vehicle beneath the diamond and lead moving targets. The diamond identifies an objective and can be selected with **Mark** for guided weapons.

On headsets, try one pilot on the gun while the other drops a bomb. Compare the shared target health and score, then restart from the host seat. Check that releasing grip, interrupting controller tracking, or opening the headset system menu stops sustained fire.

## Attack Crew

Start a practice game and choose **Crew training** with the **Tandem trainer**. The Arcade **Tandem trainer** unlock also opens this station. Take **Pilot** and **Gunner**, ready up, and launch. Both players share a 500-point objective across four range robots.

| Action | Tracked Quest Touch controllers | Desktop |
| --- | --- | --- |
| Pilot fires forward guns | Hold the cyan stick and squeeze its trigger. | Hold Space |
| Pilot holds heading | Press the cockpit **Hold** switch. Use pitch, roll, or yaw to take over again. | H or **Heading Hold** |
| Gunner aims | Squeeze either or both handles of the turret yoke and push them the way you want to turn: sideways to traverse, up or back to raise the guns. The column bends after your hands, and in VR your seat turns with the ball. Release to hold the aim. With both grips free, use the right thumbstick, or the left with **Stick on left**. | Move the mouse over the flight view or use a gamepad stick. |
| Gunner marks a target | Aim the sight at a diamond, then press A/X or touch the **Mark** switch with a free controller and squeeze its trigger. | T or **Mark target** |
| Gunner selects a weapon | Touch the **Weapon** switch with a free controller and squeeze trigger. | G or **Cycle weapon** |
| Gunner fires | Squeeze trigger on a hand holding the yoke, or on the thumbstick controller when aiming with the stick. Hold for turret fire. Each new trigger pull launches one guided shot. | Space |

The gunner cycles **Turret → Pulse → Glide bomb**. Gun rounds travel from the moving barrels. Aim at the robot below the floating diamond. Pulse and Glide bomb follow a marked game target. The marked diamond turns cyan for both players. **Reach** cycles through Standard, Near and Far. **Center** resets the seated view and preserves the gun’s aim. The pilot’s Heading Hold captures the current heading while the pilot manages power.

For a fresh approach, the pilot can press **Reset** to return the tandem to its start and reload both stations. The host can use **Restart range** or the cockpit **Retry** switch to reset the entire mission. To swap, both players return to **Lobby** before taking the other seat. The aircraft parks and the turret stops firing while its pilot seat is empty. The gunner can still choose a weapon while waiting for a pilot.

On two headsets or a headset and desktop, verify that the pilot can steer and fire while the gunner aims, marks and shoots. Check the view through the lower glazing, both grip reaches, one hand releasing mid-slew, and tracking loss while the trigger is held. Switch roles and repeat. [Nose station design and playtest evidence](../ww2-nose-gunner-implementation.md)

## Portside Gunship

In a practice briefing, choose **Convoy escort** with the **Portside Gunship**. Take **Pilot** and **Gunner**, ready up, and launch. Give the gunner a view to port, the left side of the aircraft. Gold diamonds mark moving scouts and the teal rectangle marks the three friendly haulers. Both cockpits show convoy progress, health, and score.

| Role | Tracked Quest Touch controllers | Desktop |
| --- | --- | --- |
| Pilot | Fly with the stick and throttle. Press **Hold** for Route Assist. Move the stick or yaw control to take over. | Fly as usual. H or **Route Assist** toggles the circuit. Any manual pitch, roll, or yaw overrides it. |
| Gunner | Grip the amber lever and move it. Press **Weapon** to switch. Squeeze the trigger on the grabbed lever to fire. | Aim with the mouse. G switches weapons and Space fires. |

The **Turret** is rapid fire. The **Burst cannon** has a thicker blue flash and a longer cooldown. Both use the side sight. Marking a scout turns its diamond cyan for both players. Route Assist adjusts heading and pitch along the circuit. The pilot manages power and can leave the circuit to give the gunner a better angle.

Protect the convoy until it reaches the destination. Nearby scouts drain convoy health. Destroyed scouts score points, and a surviving convoy earns a 150-point bonus for a maximum of 600 points. A lost convoy ends the run. Use **Retry** or **Restart range** as host to start over. The pilot's **Reset** moves the aircraft back to its initial approach and reloads the gunner's weapons. The convoy parks while the pilot seat is empty.

On headsets, check that the gunner begins facing out the left side and can turn their head independently of the aircraft and the gun. Try both weapons while the pilot follows the route and then takes over. Compare the convoy outcome with a second headset or a desktop client.

## Bomber Defense

In a practice briefing, choose **Bombing sortie**, set **Drone intensity** to Relaxed, Standard, or Hard on the mission page, and choose the **Lantern Bomber**. Take **Pilot** and **Gunner**. The host can launch after both players select **Ready**.

- **Pilot.** Fly through the checkpoint, follow the cyan marker to the payload gate, then release when it turns green and the panel says **Drop payload now**. Use **B**, the desktop **Drop payload** button, **A/X** on the stick controller, or the cockpit **Bomb** switch. After the payload arrives, fly through the exit gate. Heading Hold remains available.
- **Gunner.** The gunner rides a ball turret under the fuselage, aft of the wing. It turns all the way round and from 10° above level to straight down, starting toward the tail. On desktop, aim with the mouse and fire with Space. In VR, use the same two-handed yoke as the Tandem nose and squeeze a trigger to fire; your seat turns with the ball and the horizon stays level when the bomber banks. Ahead of the wing, near level, the belly, nacelles and propellers are in the way: the sight ring and panel lamp turn amber and the guns stop. Use **G** or the cockpit **Weapon** switch to alternate the rapid-fire turret and the burst cannon.
- **Both players.** Defend the Lantern bomber through two waves. The displays show shared hull health and wave progress. Destroying drones, delivering the payload, and reaching the exit earn team points. The sortie stops when the hull reaches zero. The pilot can use **Reset** to retry, or the host can use **Retry** or **Restart range**. The sortie and in-flight shots pause while the pilot seat is empty.

Choose **Endless defense** to stay airborne through repeating waves for score. The gunner gets fresh ammunition at each wave. Hull damage carries over, and the pilot must keep the aircraft inside the island flight area.

On headsets, slew the ball slowly through a full circle and down, then check the view while the pilot banks. Have the pilot release the payload while the gunner tracks a drone, then compare hull health, score, and the outcome across both clients.

## Helicopter strike

In a practice briefing, choose **Helicopter strike** with the **Kestrel helicopter**. Take **Pilot** and **Gunner**, ready up, and launch. Start in a low hover outside the range and destroy the four marked robots for 500 shared points. Choose **Flight practice** with the same aircraft to practice the hold controls solo.

| Pilot action | Tracked Quest Touch controllers | Desktop |
| --- | --- | --- |
| Translate | Grip the cyan cyclic and push it toward the direction of travel. The stick-hand thumbstick is a fallback. | W/S forward and back, A/D left and right |
| Climb, descend, and turn | Grip the amber collective. Move it toward the nose to climb or back to descend. Use the other-hand thumbstick left/right for yaw. | Shift/Ctrl collective, Q/E yaw |
| Hold position or altitude | Reach for **Hold** and squeeze trigger. Each press cycles Hover Hold, Altitude Hold, and off. | H or **Hover / altitude hold** |
| Fire fixed guns | Hold the cyclic and squeeze its trigger. | Hold Space |

**50% collective** holds altitude in a level hover. Release the cyclic in Assist to level and slow down. Hover Hold brakes and returns the helicopter to the captured position. Cyclic input changes Hover Hold to Altitude Hold so you can translate at the captured height. Yaw can turn the helicopter in place. Moving the collective beyond its dead band returns vertical control to the pilot. **F** or **Assist** toggles Direct mode for pilots who want to manage tilt themselves.

The gunner uses the amber aim grip or mouse independently of the pilot. Use **T** or **Mark** to mark a robot, then **G** or **Weapon** to select **Turret**, **Pulse**, or **Glide bomb**. Space or the trigger on the grabbed grip fires. Pulse and Glide bomb require a live mark. The pilot can reset the helicopter to the approach and reload both stations. The host can use **Restart range** or **Retry** to restore the targets and score.

On headsets, check that the pilot can engage Hold, turn in place, translate at the captured altitude, and override with collective. Fly a strike while the gunner marks and launches. Repeat with roles swapped and try disconnecting a pilot during a climb.

## Assisted Crew

An autopilot always flies a two-seater whose pilot seat is empty while someone is aboard. A solo player can take either seat; choose **Gunner** or **Observer** to begin with the assist flying from the mission's starting position. To set up your own pass, choose **Pilot**, fly into position, and use **Switch to gunner** on the desktop panel or on the right side of the lap tablet. In VR, reach for the tablet with a free controller and press trigger. **Take controls** returns you to the open pilot seat without leaving the room or restarting the mission.

Straight & Level holds the captured heading and altitude and brings fixed-wing aircraft toward cruise speed. The helicopter keeps its forward pace or stays in a hover if you hand off from a hover. Use **Take controls** before the play-area boundary, for every turn and approach, and to release a bomber payload. On the runway, take controls to depart. Another player can join and take the open pilot seat. On a headset, check that the view fades between seats, that held fire stops during a handoff, and that you can take the pilot seat and continue the same sortie.

# ADR 63 — Gunner weapons as tools

**Replaced in part.** The handheld tools and their clips are gone. Fittings of the aircraft carry the same weapons ([ADR 85](85-gunner-stations.md)).

**Owner decision.** From the [10.8 interview](../phase-10-plan.md#108-gunner-weapons-as-tools) on 8 December 2026, after the playtest found the turret "a wonderful grab and use item" ([Phase 10 owner decisions 2, 12 and 13](../phase-10-plan.md#owner-decisions)):
- **Roster: each tool has one job and its own grip.**
  - The **turret** (yoke or grip) handles aircraft, vehicles and soft targets at close range.
  - A **laser designator** guides a **laser missile** against armor and single targets.
  - The **glide bomb**, flown with a small joystick, handles bunkers and AA clusters.
  - A handheld **Seeker** fires fire-and-forget missiles at aircraft and fast movers. **It replaces the Pulse.**
  - The **Burst cannon** stays on the Portside and Lantern pintle.
  - Support tools, such as flares or a spotting camera, come later.
- **Counters are soft.** Every tool damages everything. The right tool is just much better.
- **Standoff, both ways, at different tiers:** a laser range upgrade, then a long-range glide bomb. "The gunner needs feedback on range. Right now the gunner has no way of knowing how far away a target is. So the upgrade would not have meaning. Also, they need range information before deciding to launch a glide bomb."
- **The Arc repeater rule goes.** "The arc repeater is just a more complicated turret. Removing it … would reduce complexity." The Swift keeps a stronger gun: "a higher fire rate and a corresponding bump to ammo capacity."
- **Grab only.** In VR the tool in your hand is the weapon, and A/X no longer cycles. Desktop keeps a key.
- **One hand each in the Bulwark nose.** The other hand stays on the yoke and slews the ball, while the tool hand points through the glazing. With no hand on the yoke, the ball holds its aim.
- **Only the world tells the pilot.** "Keep the gunner information off the plate. The gunner's responsibilities are for the gunner. Keep the plate clean. Communication about weapon choice or on-target or in range are for the players. Beams and dots would be good for the pilot … Crewmate figure visibly holding the tool would be a neat way to communicate weapon choice."
- **Aircraft have character.**

  | Station | Tools it fits |
  | --- | --- |
  | Bulwark nose | turret, designator, Seeker, glide stick |
  | Kestrel | turret, designator, Seeker |
  | Portside window | pintle gun, Burst cannon, designator |
  | Lantern ball | guns only |
- **Handheld tools are the gunner's own kit.** They come with the gunner to any station that fits them. The aircraft supplies its built-in guns. This answers the Phase 7 question.
- **Skill aids are upgrades:** a turret stabiliser that holds the aim while the pilot dodges, and a lead pipper.
- **No help cards.** "Ideally, the gunner doesn't need help to learn the tool. It should work and feel natural, and possibly have labels on the physical VR object … help cards are something that will break immersion." A practice range for each tool may come later, but not now.
- **The laser designator:**
  - Its beam is on while it is held, and the trigger launches.
  - The missile goes wherever the dot goes. If the designator is let go, the missile flies straight on and is lost.
  - Missiles are few and decisive: two a sortie. Each kills an AA gun or an armored vehicle with one hit and a small blast, and flies about 4 s at its full range of about 600 m.

**AI decision.** The designator prototype in the Bulwark nose:
- **Numbers.** The laser missile does 60 damage, and AA guns and armor have 28 to 48 health, so one hit kills them. Bunkers have 72, so they stay the glide bomb's job. The 8 m blast catches a neighbour without clearing a site. The missile flies at 150 m/s, turns at up to 80°/s and is lost after 6 s. It launches from under the fuselage. It launches only when the dot is on terrain or a target within the 600 m reach, with nothing else in flight and after a 1.5 s cooldown. The beam reaches 2 km, so the gunner can range targets beyond reach.
- **The beam on the wire.** While the designator is held, each aim message carries a seat-local ray in centimetres and thousandths, measured against the airframe, as the crew poses are ([`shared/laser.ts`](../../src/shared/laser.ts)). The server rebuilds the ray from the aircraft pose the gunner saw, using the same history as gunfire. It casts the ray against terrain and live targets and steers the missile to the spot. The snapshot returns the ray and spot for the pilot's view. Protocol 26.
- **The tool itself.** It sits in a clip left of the yoke, or right of it with **Stick on left**. A squeeze within 10 cm takes it from the clip, and letting go returns it there. The beam leaves the lens along the controller's pointing ray, and the model sits at the grip. Desktop uses L to raise it, and Space to launch.
- **Labels and lamps.** LASER is stencilled on a yellow plate on top. Two lamps on the back show the missiles left, and the next lamp shows amber while the missile cannot launch yet. Only the gunner sees the range beside the dot.
- **The dot's colour.** It shows green on a target in reach, white on ground in reach, and amber beyond reach. The beam stays red, with normal blending so it does not turn amber over grass.
- **Transitional A/X.** A/X cycled the turret and the glide bomb until the glide stick existed. [10.8.3](../phase-10-plan.md#1083-the-glide-stick-and-grab-only) removed it.

**AI decision.** The Seeker ([10.8.2](../phase-10-plan.md#1082-the-seeker-replaces-the-pulse)), in the Bulwark nose and the Kestrel:
- **Numbers.** Three Seekers a sortie, a 40-tick cooldown and 96 damage, so one hit kills an aircraft or a soft vehicle. Armor and bunkers take a quarter, so they stay the designator's and the glide bomb's jobs. The missile flies at 170 m/s, turns at up to 120°/s, is lost after 5 s and has a 6 m blast.
- **Lock.** The server's `lockTarget` runs on the Seeker's ray instead of the turret's: within 8° and 480 m, with a clear sightline. ([ADR 85](85-gunner-stations.md#the-seeker-and-the-glide-bomb-what-the-first-versions-taught) extends it to 650 m and to the raised marker.) The lock sets after 30 ticks (1 s) on one target and starts again on another. It aims at the target's body, 2 m up on ground targets, not at the raised marker.
- **On the wire.** Aim messages carry the held Seeker's ray in the designator's format, and snapshots carry its target and lock. One tool is in hand at a time, so an aim message with both rays is rejected. Protocol 27.
- **The tool.** A short tube with a seeker dome, a sighting ring, and SEEKER stencilled on a pale blue saddle. Three lamps on the back show the rounds left. It clips on the free hand's side: in the Bulwark under the designator, in the Kestrel low on the centre console between the crew screen and the map. Both mirror with **Stick on left**. The desktop key is J, because K is the map range.
- **Cues.** A growl that rises in pitch while the lock builds, then a steady higher tone. The sighting ring and a box around the target turn from amber to green. The status line adds "tone" and "locked". The box is in the world, so the pilot sees it too when looking that way; the pilot's plate shows nothing. It skips the depth test, so the target's hull and the canopy frame do not hide it.
- **Code.** [`client/hand-tool.ts`](../../src/client/hand-tool.ts) is the shared base of the designator and Seeker views. The missile draw pool grows to 8. The Pulse is gone from the crew mounts, the A/X cycle and the run stats.
- **Cost.** The Seeker model is 9 meshes, 18 draw calls across both eyes. Bulwark gunner: 274 stowed, 280 growling. Kestrel gunner: 246 stowed, 266 growling (the held view looks out over more of the range).

[`tests/seeker.test.ts`](../../tests/seeker.test.ts) covers the lock, a restart on another target, the launch refusals, the flight to a locked target, the quarter damage, and the room relaying the ray. The browser regression's guided-weapon step uses the Seeker in the Bulwark and the Kestrel. IWER screenshots in [phase-10-evidence](../phase-10-evidence/) start `seeker-`: the clip, the growl, the lock and the kill in the Bulwark, the pilot's view, and the clip, growl, lock and kill in the Kestrel.

**Owner decision.** The Kestrel drops the glide bomb, as the station table above says (8 December, when 10.8.3 removed A/X cycling). Its gunner keeps the turret and the Seeker, and gets the designator in 10.8.4. The Low-level strike is cleared with Seekers and the turret.

**AI decision.** The glide stick and grab only ([10.8.3](../phase-10-plan.md#1083-the-glide-stick-and-grab-only)), in the Bulwark nose:
- **Selecting.** Holding the glide stick selects the glide bomb, and putting it back returns to the turret. While it is in a VR hand, each aim message carries `stick: true`, and the server changes the weapon only when that flag starts or stops. A desktop gunner never sends it, so **G** still cycles. A stick with a pointed tool in the same message is rejected. Protocol 28.
- **Launching.** The yoke's aim locks the target, as before, and the stick's trigger launches. The guns are quiet while the stick is held, because the selected weapon is the bomb.
- **Steering.** The bomb steers by how far the stick has turned since launch, in the stick's own frame ([`client/stick-tilt.ts`](../../src/client/stick-tilt.ts)). Tipping it down dives and up climbs. Leaning it or pointing it to a side turns, so a stick-like wrist and a pointing hand both work. Full deflection is at 0.5 rad (about 29°), with a 10% dead zone, scaled by the sensitivity setting. It replaces the thumbstick in VR. Letting go sends no steering, so the bomb flies straight, and the stick goes back to its clip; it cannot be retaken until the bomb lands. B/Y still detonates.
- **The tool.** A small control box on a pistol grip, with a thumb-sized joystick on the lid. GLIDE is stencilled on an amber plate. Three lamps show the bombs left, with the next one amber while it cools or a bomb flies. The joystick leans the way the bomb is steered, which shows with **Cockpit monitor**. It clips outboard of the right yoke grip and ahead of the glide monitor, so the hand that leaves the yoke for it is not the one holding the lock. It mirrors with **Stick on left**. The crewmate never sees it, because the nose sits under the pilot's panel.
- **Grab only.** In VR, A/X cycles only at stations choosing between two built-in guns: the Portside's and Lantern's turret and Burst cannon. The yoke and grip triggers launch nothing guided; they fire the Burst cannon only there. The Kestrel's glide monitor mount is gone.
- **Clips during a flight.** The tools now stay drawn in their clips while a bomb flies with **Cockpit monitor**; before, they vanished.

`tests/glide-stick.test.ts`, now [`bomb-station.test.ts`](../../tests/bomb-station.test.ts), covered the tilt mapping, the protocol rule, the stick selecting and releasing the bomb, and a launch from the stick steered by its tilt onto east-1. The browser regression clears the Kestrel's Low-level strike with Seekers and the turret. IWER screenshots in [phase-10-evidence](../phase-10-evidence/) start `glide-stick-`: the stick in its clip, the stick in the right hand with the yoke's lock on east-1 at 210 m, and the ride view turning after the stick was tilted right and down. There, the bomb's yaw went from 0.09 to 0.53 rad and its pitch from −0.07 to −0.25 rad in 1.2 s. The stick is 10 meshes, 20 draw calls across both eyes: the Bulwark gunner draws 294 with it stowed and 304 with it in hand. The tool merges to four materials, plus the three lever parts and three lamps.

**AI decision.** Range readouts ([10.8.1](../phase-10-plan.md#1081-range-readouts)):
- **The turret sight** shows the distance from the barrel to the impact point beside the ring, in the ring's colour, with the designator's `RangeLabel`. It shows in every gunner station with a gun, including the Burst cannon. It hides when the ring fades past the gun's 480 m. The pilot's sight shows no range.
- **The glide cue,** removed with the bomb's lock by [ADR 85](85-gunner-stations.md#the-seeker-and-the-glide-bomb-what-the-first-versions-taught). With the glide bomb selected and a target locked, the same label shows the distance to the locked target. It is green while a bomb launched now can reach the target and amber while it cannot. `glideReach` gave the rule: the bomb cannot climb, dives no steeper than 65° and is lost after 1200 m. Its 29 m blast counts a landing that far past the target. A test launches unsteered bombs to check the rule against the server's flight.
- **When it turns amber.** The lock reaches only 480 m, so today amber usually means the target is too nearly below. For example, the truck is 70° below in a 30° dive. In level flight, the nose's 55° of depression cannot lock a target that steep. The 1200 m limit matters once the long-range glide bomb arrives in 10.9.
- **Cost.** It adds one label to the gunner's sight: two draw calls across both eyes. It allocates nothing per frame, and its texture redraws only when the 10 m step or the colour changes. The protocol is unchanged.

IWER screenshots of a Bulwark nose gunner are in [phase-10-evidence](../phase-10-evidence/), with names starting `range-`. They show:
- the turret on a truck at 110 m, with a green range;
- the turret on open ground at 230 m, with a gold range;
- the glide bomb locked on a truck at 270 m, with a green range;
- the same truck 70° below in a dive, with an amber range at 310 m.

**Verification.** [`tests/laser.test.ts`](../../tests/laser.test.ts) covers:
- the ray's wire format;
- the seat-to-world frames;
- a one-hit kill;
- a missile following the dot, and a missile lost on release;
- each launch refusal;
- the room relaying and clearing the beam.

IWER screenshots of a two-player Bulwark crew are in [phase-10-evidence](../phase-10-evidence/), with names starting `designator-`. They show:
- the designator in its clip;
- the designator taken and pointed at a truck 210 m away, with a green dot and range;
- an amber dot at 767 m;
- the launch, with one lamp out and the other amber;
- the wreck.

From the pilot's seat, the beam and a red dot show through the left glazing. Nothing about the gunner appears on the pilot's plate. The nose station is under the pilot's panel, so the pilot cannot see the gunner's figure holding the tool. The headset check asks the owner whether the beam is enough.

Draw calls across both eyes:
- With the designator stowed, it adds 14 of the gunner's 254.
- Held, with the beam, dot and range label, it adds 20 of 262.
- A crewmate's designator and beam add up to 18 to the pilot's view.

All 234 Node tests pass, and the two-browser regression passes.

**AI decision.** In [10.8.4](../phase-10-plan.md#1084-the-designator-in-the-kestrel-and-the-portside), the Kestrel clips the designator ahead of the moving map and above the Seeker. The Portside clips it above the window sill, across from the aim lever and scope. Both clips mirror with **Stick on left**. Laser launch positions live on the airframes. The Kestrel fires forward from between the skids, and the Portside fires toward the window's side from low on the port fuselage so the missile can turn toward nearby targets. The designator uses the existing protocol 28 aim and launch messages.

Room tests exercise the beam relay, launch position and bearing in all three stations. Airframe tests check the stowed model in both handedness settings and the clearance from each launcher. [Kestrel clip in IWER](../phase-10-evidence/designator-kestrel-clip.png) · [Portside clip in IWER](../phase-10-evidence/designator-portside-clip.png)

**AI decision.** In [10.8.5](../phase-10-plan.md#1085-the-swifts-repeater), the Swift's gun becomes the **Repeater**: 12 damage, a 3-tick cooldown and 107 rounds, so it fires 10 rounds a second for the standard gun's 10.7 s. Armor and bunkers now absorb every gunfire round, as the owner's soft counters require. The `'arc'` shot effect and the Arc repeater practice mission are gone, and so is the mission requirement for a pilot weapon, which only that mission used. The Outer Island briefing now says that armor absorbs gunfire until it breaks. The client effect pool grows from 24 to 40 slots, so two Swifts' tracers do not reuse slots that are still on screen. Protocol 29 drops the `arc-practice` mission ID and the `arc` event kind. In the Node strike benchmark, two Swifts step at the same p95 as two trainers (0.0039 ms), and the largest snapshot grows from 4,497 to 5,188 bytes.

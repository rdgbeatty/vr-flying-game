# ADR 85 — Gunner stations

**Owner decision.** From design rounds on 22 and 23 December 2026. The handheld tools of [ADR 63](63-gunner-tools.md) feel like infantry weapons: a pistol shape, attached to nothing. Fittings that belong to the aircraft replace them, one for each weapon, and each fitting matches how its weapon aims.
- **Heavy to arm, light to fire.** "You haul a heavy piece of the aircraft … It locks in, and you've committed to something powerful." A big mechanical move arms the weapon and a trigger fires it. There is no handle for each missile and no tube selector.
- **One out at a time,** and each folds away small.
- **Laser: a periscope** that folds into a small drum overhead on the free hand's side.
  - The beam is on for as long as the scope is down, and both crew see it.
  - The scope holds a spot on the ground while the aircraft moves, and keeps holding it when the gunner lets go. Pushing it back up ends that.
  - It covers about a hemisphere. Past that it waits at the rim, and takes its spot up again when it can.
- **Glide bomb: the console stays on the right.** It gains lamps for the bombs left, a big ARM lever, a fixed stick, and a RIDE/SCREEN switch in place of the menu setting. Letting go of the stick returns the gunner to the seat while the bomb flies straight.
- **Seeker: a lid on top of the yoke,** folded flat between the hands and lifted by a yellow handle, like a laptop. Three square windows show the missiles side-on. The yoke's trigger fires the Seeker while the lid is open, and the guns are quiet. There are no round tubes.
- **Changed on 27 December,** after the first flights: the guns always work, the glide bomb needs no lock, its console has a key and goggles instead of the lever and the switch, and only the scope and the Seeker put each other away. The sections below say how.
- **Not now:** a pointer for the pilot, or steering the aircraft from the sight. The laser must not replace talking.

This replaces the handheld and grab-only parts of ADR 63, and moves the ride setting of [ADR 27](27-flown-glide-bomb.md) onto the console. The weapons, their numbers and the counters stay.

**AI decision.** The laser scope comes first, as a rough version in the Bulwark nose only, for a headset playtest before the other fittings. The Kestrel and Portside keep the handheld designator until then.
- **No protocol change.** The scope sends the same seat-local ray as the designator, from a lens under the nose. The lens sits 1.5 m below the gunner's eye, as low as the wire format allows. The room already lets the turret fire in the same message. Protocol stays 39.
- **The haul.** The handle travels 0.52 m. The scope lags the hand, catches at 93%, and finishes by itself if let go past halfway. A small push on the handle does not cut the beam.
- **The start.** The beam starts at the gun sight's mark, so the gunner points the guns roughly and then hauls.
- **Steering.** Pushing a grip moves the spot in the picture's own directions, finely at first. Either grip works, and its trigger launches. A hand on the scope neither slews nor fires the guns; the other hand still flies the turret.
- **The rim** is 5° above the airframe's horizontal. The picture shows LIMIT, with an amber arc on the side the spot went.
- **The picture.** 512 × 512, at most 30 times a second, and only while the glass is in view. It frames about 46 m across. `?scope=off` leaves the glass dark, to measure what it costs.
- **The gunner's mission readout** moves toward the middle while the scope is down, because the scope hangs in front of its usual place.
- **On desktop,** L lowers and raises the scope, and the mouse aims it.

[`tests/laser-scope.test.ts`](../../tests/laser-scope.test.ts) covers the haul, holding a spot through a weave, the rim, steering and the level picture. It also flies a hard roll through a room with a six-tick view delay: the pilot's dot strayed 3.3 m at worst with the aircraft banked to 65°, inside the missile's 8 m blast.

An emulated Quest flew the whole sequence. The scope kept its dot within 3 m of a truck, hands off, through a 26° bank while the turret fired, waited at the rim in a roll past 90° and came back to the truck, and its missile destroyed it. Reach, weight, steering feel and frame rate need [a headset](../../IMPLEMENTATION_STATUS.md#phase-10-headset-playtest). [Folded](../phase-10-evidence/gunner-station-scope-folded.jpg) · [Hauling](../phase-10-evidence/gunner-station-scope-hauling.jpg) · [On a truck](../phase-10-evidence/gunner-station-scope-on-target.jpg) · [Guns firing](../phase-10-evidence/gunner-station-scope-guns-firing.jpg) · [Limit](../phase-10-evidence/gunner-station-scope-limit.jpg) · [Hit](../phase-10-evidence/gunner-station-scope-hit.jpg) · [Stick on left](../phase-10-evidence/gunner-station-scope-stick-on-left.jpg) · [Desktop](../phase-10-evidence/gunner-station-scope-desktop.jpg)

## After the first headset flight

**Owner decision.** On 27 December 2026 the owner flew the scope as a gunner alone. "The laser scope is excellent … a fantastic implementation and is fun to play." The handle is easy to reach and locks nicely, trucks can be picked out at 400 m, the dot goes onto a truck easily, and "the tracking was wonderful, it stuck right on a piece of terrain and stayed there." The steering and the default framing stay as they are. The owner asked for four things:
- It was not obvious how to launch.
- The lamps did not say clearly how many missiles were left: use missile shapes, or a count.
- A way to zoom in and out.
- A sign of how far the hand has pushed: "it was not completely obvious where my hand was in relation to the scope when grabbed."

**Owner decision.** The first answer said PULL TRIGGER on the glass and zoomed with the thumbstick. The owner replaced both the same day: "keep the work for the items to a diegetic interface. The zoom buttons should be on the scope, not the controller stick." PULL TRIGGER is "more intrusive than something like a visible trigger on the side". Warnings are fine.

**AI decision.**
- **The trigger you can see.** A red trigger stands on the inner side of each grip. It moves with the finger and glows only when a launch would go.
- **The glass says what stops a launch:** TOO FAR, AIM AT GROUND, WAIT, NO MISSILES or NO PILOT, and GUIDING while a missile flies. The room refuses those launches silently, so a pull used to do nothing without a word. A refused pull enlarges the reason for a moment with a dry click, and a launch kicks the controller harder than a refusal. A test compares the scope's answer with the room's in each case.
- **Missiles.** A lit missile, seen from the side, stands on the plate for each one left, and goes dark when fired. The Seeker lid uses the same shape ([`missile-lamp.ts`](../../src/scene-assets/missile-lamp.ts)).
- **Zoom.** Two keys stand on the scope's shoulders, − on the left and + on the right. A free hand at a key presses it with the trigger, as every cockpit switch works, and the beam holds its spot meanwhile. A yellow pointer between them moves along four marks on the rim: ½×, 1×, 2× and 4×. The 1× mark is pale, because that is the framing the owner likes, and each haul starts there. A full push sweeps more slowly when zoomed in. On desktop, Z steps through the stops.
- **The push.** While a hand holds a grip, a yellow ring leaves the middle of the glass in the direction of the push, and reaches a faint circle at full push.
- **Cost.** One sign of painted letters ([ADR 91](91-painted-letters.md)) replaces the range and LIMIT pictures, so a changing range no longer sends a picture in flight.

[Pushing](../phase-10-evidence/gunner-station-scope-push.jpg) · [4×](../phase-10-evidence/gunner-station-scope-zoom.jpg) · [Too far](../phase-10-evidence/gunner-station-scope-too-far.jpg)

## The Seeker lid

**Owner decision.** On 27 December 2026 the owner chose the Seeker lid as the next fitting, ahead of the Portside's laser.

**AI decision.** It replaces the handheld Seeker in the Bulwark nose. The Kestrel keeps its tube. The weapon, its lock and its counters are unchanged, and so is the protocol: the client sends the line of the guns as the ray the tube used to send.
- **The lift.** A hand carries the yellow handle up and away, 0.20 m along its arc, or lifts it straight up. It uses the scope's haul, so it lags, catches near the end with a latch, and finishes by itself past halfway. Pushing it back down shuts it.
- **One out at a time.** Locking the lid open sends the scope up, and hauling the scope down shuts the lid.
- **Aiming.** The Seeker looks where the guns point, so the yoke, the gun sight and the box on the target do the aiming. The growl and the steady tone are the tube's.
- **A or X launches it,** the button under the thumb of a hand on the yoke, and the button on top of each grip glows red once the Seeker has locked. The triggers stay the guns'. (The lid first took the yoke's trigger and quieted the guns.)
- **Shut,** the lid shows SEEKER and a lit missile for each one left. **Open,** it faces the gunner's eye with three missile windows and a bar that fills as the lock builds, then reads LOCKED. It gives the same kinds of warning as the scope: NO LOCK after a pull too soon, WAIT, EMPTY and NO PILOT. The three plain lamps on the hinge in the design sheet became missiles, after the owner's note on the scope's.
- **On desktop,** J opens and shuts it, and Space launches.

**Fixed on the way.** At a turret seat, a trigger that pressed a cockpit switch and was still held as the hand moved away fired the guns. That pull is now spent until it is let go.

[`tests/seeker-lid.test.ts`](../../tests/seeker-lid.test.ts) covers the lift, what the handle is clear of, the screen's angle, the lock bar, and the lid's answer against the room's in each case. An emulated Quest lifted the lid, pulled too soon, locked a truck and destroyed it with no round fired, then swapped to the scope and back. Reach, the lift's feel and aiming at aircraft need [a headset](../../IMPLEMENTATION_STATUS.md#phase-10-headset-playtest). [Shut](../phase-10-evidence/gunner-station-lid-shut.jpg) · [Lifting](../phase-10-evidence/gunner-station-lid-lifting.jpg) · [Locked](../phase-10-evidence/gunner-station-lid-locked.jpg) · [No lock](../phase-10-evidence/gunner-station-lid-no-lock.jpg) · [With the scope down](../phase-10-evidence/gunner-station-lid-and-scope.jpg) · [Desktop](../phase-10-evidence/gunner-station-lid-desktop.jpg)

### After the first headset flight

**Owner decision.** On 27 December 2026: "it seems strange that the turret is disabled when it's still accessible. I think I may have to reverse that decision". The guns now work whatever is out. Opening and aiming the lid was "pretty easy … intuitive, easy to grab", but the owner never got a lock, and the workflow for arming needs more thought and more testing.

**Why it never locked.** The lock looked only at the target's body, 2 m up, inside 8° and 480 m. On the Islands the yellow marker stands 32 to 54 m above the target, so a gunner who put the sight on the marker was pointing over the lock's cone until about 380 m away. That left a window from about 380 to 480 m.

**AI decision.**
- **The marker counts as the target.** Pointing at either one locks, and the missile still flies to the body.
- **The lock reaches 650 m,** up from 480 m and still inside the AA guns' 700 m. Past that, out to 1,600 m, the bar says TOO FAR rather than nothing.
- **A or X launches,** because the triggers belong to the guns again.
- **Still open:** the guns and the Seeker point the same way, so swinging the guns to another target drops the lock.

## The glide bomb console

**Owner decision.** On 27 December 2026 the owner asked for the console in the Bulwark, with notes to follow, and for the emulator's [gesture tests](../guides/gestures.md) to answer questions such as "Can you grab the yellow handle without catching a yoke grip". How it feels and whether it is fun stay questions for the headset.

**Owner decision.** The owner flew the first version the same day. It had a red lever thrown from SAFE to ARM, a RIDE/SCREEN switch, a lock from the turret's sight, and guns that went quiet while the bomb was armed. The notes:
- **No lock.** "The point of the glide bomb is that you fly it to a target to destroy it. It doesn't need a lock."
- **Out of the way.** The console cluttered the view. "This is a weapon you only use a few times." 90° to the right is fine.
- **A key turn arms it,** and nobody should want to go back from ARM to SAFE. No levers.
- **The guns and the bomb work together.** "It feels like I should be able to grab both."
- **The screen is the default,** and a headset or goggles labelled as an optical link replaces the switch. Putting it on moves the gunner into the bomb, whose cockpit is minimal: one stick, a FIRE button and a way back to the seat.
- The controls and jumping between the seat and the bomb are fine, though some players may find the jump odd.

**AI decision.** Protocol 42.
- **No lock.** The bomb leaves its rack under the nose along the guns' line, never above level. The room no longer tracks a lock for it, and the lock box, tone and glide range cue went with it. The Seeker keeps its own. The [long-range upgrade](64-progression-and-economy.md) now only lengthens the flight, 1,800 m instead of 1,200 m.
- **Where it stands.** The screen is 70° round from straight ahead on the stick hand's side, and its near edge is past 50°, so a gunner who looks ahead does not see it. At 90° the frame of the nose is in the way.
- **The key.** A hand takes the red key and turns it clockwise about 60° to ARM. It uses the scope's haul, so it lags, catches with a latch, and finishes by itself past halfway. The screen, the goggles and FIRE light up. OFF only darkens them again. Nothing else changes: the guns, the scope and the Seeker work on.
- **FIRE** is a button on the panel, pressed with the trigger like every cockpit switch. The stick's own trigger does the same. In flight the button turns amber and reads DETONATE. B or Y on the hand with the stick does it too, and on any other hand still recenters.
- **The stick** steers toward the picture it is flown by: pushed at the screen the bomb dives, and to the screen's right it turns right. A hand steers by moving, by turning the wrist, or by both, and 10 cm or about 29° is full deflection. Before launch, with no hand on the yoke, the stick turns the guns, which moves the picture and the line the bomb leaves on.
- **Both at once.** The aim message carries the bomb's steering beside the turret's aim, trigger and tools, so one hand can fly the bomb while the other fires the guns.
- **The goggles** sit on top of the screen above a lit OPTICAL LINK label, with yellow grips. A hand brings them to the gunner's eyes, and the view fades into the bomb: on its rack before launch, or in flight. They stay dark in the hand with the key at OFF or no bombs left. Let go of anywhere else, they fly home.
- **The bomb's cockpit** is a bare green shell with a window, the same stick, the same button and the bombs left. A yellow handle over the window under RETURN TO SEAT is the goggles' grip: a pull of 7 cm takes them off into the hand. They also come off when the bomb bursts. The brackets that mark the way it flies sit on the world, not on the window. The steady frame replaces the ride's vignette.
- **On desktop,** G selects the bomb and Space launches it, and the player sees the same cockpit while it flies.

**Measured in the emulator** by [`tests/gunner-gestures.ts`](../../tests/gunner-gestures.ts), from the shoulder of a seated gunner. The limit is 65 cm.

| Control | Hand | Distance | Catches |
| --- | --- | --- | --- |
| Seeker lid's yellow handle | either | 38.8 cm | From 8 cm out on all six sides either hand takes the handle, never a yoke grip |
| Glide stick | right | 28.9 cm | 8 cm ahead of it is nearer the key and 8 cm to its right nearer FIRE, which win there |
| Key | right | 33.5 cm | 8 cm behind it is nearer the stick, which wins there |
| FIRE button | right | 35.2 cm | |
| Goggles | right | 53.9 cm | From 8 cm out on all six sides |
| In the bomb: stick, FIRE, handle | right | 39.5, 46.0, 56.4 cm | |
| Scope grips | left, right | 41.8, 60.2 cm | |
| Scope's − and + keys | left | 47.9, 54.4 cm | The right hand has to stretch 70.1 and 65.2 cm |
| Scope's yellow handle | left | 65.2 cm | A hand takes it from 10 cm nearer |

The lid's handle, the stick, the key and the goggles each miss at 10.5 cm and catch at 9.5 cm. No part of the console is ever mistaken for the yoke. **Stick on left** gives the same distances the other way round.

The same suite flies a bomb with one hand while the other turns and fires the turret, launches a Seeker and a bomb over the open lid, and goes into the bomb and back.

[`tests/glide-console.test.ts`](../../tests/glide-console.test.ts) covers what the console is clear of, the key, the goggles, the lamps, the steering, and the screen's answer against the room's in each case. [Off](../phase-10-evidence/gunner-station-glide-off.jpg) · [Armed](../phase-10-evidence/gunner-station-glide-armed.jpg) · [Flying on the screen](../phase-10-evidence/gunner-station-glide-flying.jpg) · [The goggles](../phase-10-evidence/gunner-station-glide-goggles.jpg) · [In the bomb, on its rack](../phase-10-evidence/gunner-station-glide-rack.jpg) · [In the bomb, flying](../phase-10-evidence/gunner-station-glide-riding.jpg) · [Stick on left](../phase-10-evidence/gunner-station-glide-stick-on-left.jpg)

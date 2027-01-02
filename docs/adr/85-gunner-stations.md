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
- **Changed on 27 and 28 December,** after the first flights and three rounds of drawings: the guns always work, only the scope and the Seeker put each other away, the Seeker's eye covers its button on the yoke, and the glide bomb has a station that is pulled down. The sections below say how.
- **Not now:** a pointer for the pilot, or steering the aircraft from the sight. The laser must not replace talking.

This replaces the handheld and grab-only parts of ADR 63, and the ride setting of [ADR 27](27-flown-glide-bomb.md). The weapons, their numbers and the counters stay.

**AI decision.** The laser scope comes first, as a rough version in the Bulwark nose only, for a headset playtest before the other fittings. The Kestrel and Portside kept the handheld designator until [their own fittings](#the-kestrels-dash) replaced it.
- **No protocol change.** The scope sends the same seat-local ray as the designator, from a lens under the nose. The lens sits 1.5 m below the gunner's eye, as low as the wire format allows. The room already lets the turret fire in the same message. Protocol stays 39.
- **The haul.** The handle travels 0.52 m. The scope lags the hand, catches at 93%, and finishes by itself if let go past halfway. A small push on the handle does not cut the beam.
- **The start.** The beam starts ahead of the aircraft, and RECENTER brings it back there ([ADR 107](107-laser-recenter.md)). Until 2 January it started at the gun sight's mark.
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
- **The trigger you can see.** A red trigger stands on the inner side of each grip. It moves with the finger and glows only when a launch would go. Since 1 January it is on top of every grip instead ([ADR 106](106-triggers-stand-up.md)).
- **The glass says what stops a launch:** TOO FAR, AIM AT GROUND, WAIT, NO MISSILES or NO PILOT, and GUIDING while a missile flies. The room refuses those launches silently, so a pull used to do nothing without a word. A refused pull enlarges the reason for a moment with a dry click, and a launch kicks the controller harder than a refusal. A test compares the scope's answer with the room's in each case.
- **Missiles.** A lit missile, seen from the side, stands on the plate for each one left, and goes dark when fired. The Seeker uses the same shape ([`missile-lamp.ts`](../../src/scene-assets/missile-lamp.ts)).
- **Zoom.** Two keys stand on the scope's shoulders, − on the left and + on the right. A free hand at a key presses it with the trigger, as every cockpit switch works, and the beam holds its spot meanwhile. A yellow pointer between them moves along four marks on the rim: ½×, 1×, 2× and 4×. The 1× mark is pale, because that is the framing the owner likes, and each haul starts there. A full push sweeps more slowly when zoomed in. On desktop, Z steps through the stops.
- **The push.** While a hand holds a grip, a yellow ring leaves the middle of the glass in the direction of the push, and reaches a faint circle at full push. Since 1 January the handles show it instead ([ADR 101](101-handles-show-their-push.md)).
- **Cost.** One sign of painted letters ([ADR 91](91-painted-letters.md)) replaces the range and LIMIT pictures, so a changing range no longer sends a picture in flight.

[Pushing](../phase-10-evidence/gunner-station-scope-push.jpg) · [4×](../phase-10-evidence/gunner-station-scope-zoom.jpg) · [Too far](../phase-10-evidence/gunner-station-scope-too-far.jpg)

## The Seeker and the glide bomb: what the first versions taught

The Seeker began on 27 December as a lid with a lock bar, launched with A or X. The glide bomb began as a console with an ARM lever and a RIDE switch, then a key and a pair of goggles. The owner flew each of them.

**Owner decision,** 27 December 2026.
- **The guns always work.** "It seems strange that the turret is disabled when it's still accessible", and with the bomb, "it feels like I should be able to grab both."
- **No lock for the bomb.** "The point of the glide bomb is that you fly it to a target to destroy it."
- **The bomb stays out of the way.** "This is a weapon you only use a few times." A quarter turn to the right is fine.
- **The Seeker needs** an obvious way to fire, an obvious sign of a lock, and a way to drop a lock or change target. A big red button would do. It should "not require the user to figure out hand controller buttons".
- **The bomb needs** its range left and the distance to the target instead of DETONATE, a picture that points straight ahead until launch, and a view from inside that is worth looking at.

**Owner decision,** 28 and 29 December, from three rounds of drawings at true scale. The next two sections are what they picked. Yellow means grab and red means fire, on every fitting.

**AI decision,** kept from the first versions. Protocol 42 and later.
- **The marker counts as the target.** On the Islands the yellow marker stands 32 to 54 m over it, and the first Seeker never locked for a gunner who aimed there.
- **The lock reaches 650 m,** still inside the AA guns' 700 m. From there to 1,600 m the Seeker says TOO FAR.
- **A pull that pressed a switch is spent** until the trigger is let go. It used to fire the guns as the hand moved away.
- **The aim message carries the bomb's steering** beside the turret's aim and trigger, so one hand can fly the bomb while the other fires.
- **Stick steering.** A hand steers by moving, by turning the wrist, or by both. 10 cm or about 29° is full deflection, with no dead zone ([ADR 100](100-watch-the-bomb-hit.md)). Pushed at the picture the bomb dives, and to the picture's right it turns right.

## The Seeker's eye

**Owner decision.** The Seeker's eye is the lid over its FIRE button, between the grips of the yoke. Lifted by its yellow handle, it stands up behind the button and shows what it sees. The ball turret aims it: it follows the guns until it locks, then follows its target, and **the lock stays while the guns point somewhere else**. Lamps fill round it as it locks, and brackets close on the target out in the world. To change target, press **DROP LOCK** and point at the next one. Nothing may touch the grips or the hands on them.

**AI decision.** Protocol 44.
- **Losing a lock.** The room keeps it until the gunner drops it, launches or shuts the eye, or the target is destroyed. It also goes after a second beyond 800 m, more than 110° off the nose or behind a hill, so a ridge in passing does no harm.
- **After DROP LOCK** or a launch the eye passes over that target for 2 seconds. Otherwise it would lock it again before the guns had moved.
- **The missile leaves toward its target,** not along the guns.
- **The eye turns up to 32°** on its arm, so the picture on its back stays readable. The picture itself always looks right at the target.
- **The marks** ([`lock-cue.ts`](../../src/client/lock-cue.ts)) keep their size on screen. Both crew see the brackets, then **LOCKED**, the range and what it is. Small marks show the gunner what else is in reach. The Hollow Coast missions get them too. The old lock box had never been drawn there.
- **A finger on FIRE or DROP LOCK** pulls the trigger, as at every cockpit switch. A or X no longer launches. FIRE stands up and lights only while a press will launch.
- **A straight lift opens it** as well as following the handle round.
- **The Kestrel's** is the same eye, [on its dash](#the-kestrels-dash).
- **On desktop,** J opens and shuts it, Space launches and X drops the lock.

## The glide bomb station

**Owner decision.** The bomb has a station a quarter turn to the stick hand's side. A headpiece with the bomb's picture rides a curved track down the inside of the turret's ball. As it comes, a chain opens the box in the sill, which holds FIRE, the stick and a range bar. Yellow handles on both move both. **Pulling it down arms the bomb,** with no key. "The lean-in (or pull to your face) works pretty well as a UI thing", so pulling the headpiece to the face puts the gunner in the bomb: a riveted nose with an instrument panel, the same range bar, and a yellow ▲ SEAT handle overhead for the way back. Someone who only uses the screen must be comfortable too. The range to the point under the crosshairs stands in the middle of the view, in metres, and there is no DETONATE. **The bomb launches only straight ahead, and its picture stays on the nose until it does.**

**AI decision.** Protocol 44.
- **78° round,** not 90°. Any further and the headpiece would leave the ball. **Stick on left** mirrors it.
- **Putting it away.** Push the headpiece up its track or straight away, or shut the lid. Pulling and pushing up are easy to confuse, because the track leads back over the gunner's head, so any push steeper than about 30° counts as up.
- **Leaning in** to the picture also goes into the bomb, and leaning back comes out. The headpiece stays on without a hand. A push of 7 cm takes it off, and so does a pull of 7 cm on SEAT.
- **The same way round.** The bomb's nose is where the gunner faces, not where the seat does, so the stick is in the same place in both and can stay in the hand from one to the other. The stick's rest position is wherever the hand has it as the bomb leaves.
- **The range bar** shows how far the bomb can still fly and where the target falls on it, or how many metres short it is. The room sends the distance left. Range and brackets are pale on the rack, green in flight and amber when the bomb will not get there.
- **No climbing.** A launch with the nose up leaves level. The bomb goes off where it hits, which the gunner then [watches from outside](100-watch-the-bomb-hit.md), and is lost at the end of its range, 1,200 m or 1,800 m with the [upgrade](64-progression-and-economy.md).
- **On desktop,** G selects the bomb and Space launches it, and the player sees the same nose while it flies.

## The Kestrel's dash

**Owner decision,** 29 December 2026, from drawings at true scale. "I like everything in the dash." The laser scope lies flat in the dash, on the free hand's side, and tips up when its yellow handle is lifted. The Seeker stands beside it. The orange stick stays as it was, so one hand flies the guns and the other does the rest. **The scope must not turn sideways as it opens:** "The laser looks weird when it rotates a few degrees as it's being opened."

**Owner decision.** No sight ball on the rotor mast. "Not right now, possibly not ever. If gameplay dictates a need for it, I'll see if it makes any sense."

**AI decision.** Protocol 45.
- **The dash bends toward the gunner** there, by 26°. The scope is turned that way from the start, so it opens on one hinge. A test holds it to that.
- **The scope is the Bulwark's own,** with the same glass, grips, triggers, zoom keys and steady beam. Only the way it is put away differs: the hand lifts it 14 cm, where the Bulwark's comes down 52.
- **The Seeker is the Bulwark's own** too, aimed by the stick instead of the yoke. Its lock stays while the guns point elsewhere, which the handheld tube's did not.
- **The scope and the Seeker put each other away,** as in the Bulwark.
- **The beam leaves the chin,** 1.4 m ahead of the gunner.

## The Portside's window gun

**Owner decision,** 29 December 2026. The gunner holds the gun by its own two grips and swings it. **Haul to load:** the yellow handle on the cannon beside the guns comes back with a THUNK, and then the same red triggers fire the cannon. Pushed forward, they fire the guns again. A plate says which of the two is loaded and what is left of both.

**AI decision.** Protocol 45.
- **One hand or two.** Either grip swings the gun. It turns exactly as far as the hand does, whatever **Control sensitivity** says, so the grip stays in it. A hand that joins or lets go moves nothing.
- **With the cannon loaded the guns are quiet,** which is what hauling the handle chooses. This is the one exception to "the guns always work".
- **The triggers glow** only while the loaded cannon would fire. The guns need no such sign. They have one since [ADR 106](106-triggers-stand-up.md).
- **A and X do nothing here** any more, and neither does pointing a controller. The lever is gone. G still switches on desktop.
- **The room is told `cannon` or `guns`** rather than "the next one", so a message that comes twice does no harm.
- **The plate sits low and faces the eye,** so it hides nothing that the guns themselves do not.
- **With Stick on left** the gun stays the same, because it is held with both hands. Only the laser's box changes sides.

## The Portside's screen

**Owner decision,** 29 December 2026. The gunship's laser is a screen rather than a scope, "to keep it a little different than the Bulwark". It lies face down in a box beside the leg nearest the nose. Hauled up by its yellow handle it comes round like the lid of a case and stands facing the gunner, while a camera ball swings down outside the window.

**AI decision.** Protocol 45.
- **Everything else is the scope's:** grips, red triggers, zoom keys, missile lamps and the beam that stays where it is left.
- **The beam leaves the ball,** which looks where the screen does. It covers everything on the left of the aircraft, from the nose to the tail and straight down. Past that it says LIMIT.
- **The PORT SCOPE screen is gone,** and its zoom switch with it. A gunner who has not bought the laser scope has no box and no zoomed picture.
- **On desktop** the screen is off to the side of the view, so the range stands beside the dot as well.
- **The window ledge is narrower,** so the screen comes up past it, and the ammunition boxes stand farther back.

## What the emulator measured

### The Bulwark

[`tests/gunner-gestures.ts`](../../tests/gunner-gestures.ts) measures from the shoulder of a seated gunner. The limit is 65 cm.

| Control | Hand | Distance |
| --- | --- | --- |
| Seeker's yellow handle, shut and up | either | 36.0, 50.0 cm |
| Seeker's FIRE and DROP LOCK | either | 40.9, 39.7 cm |
| Station put away: sill handle, headpiece handles | right | 22.3, 45.0, 49.0 cm |
| Station down: headpiece handles, sill handle | right | 38.1, 42.8, 33.9 cm |
| Station's stick and FIRE | right | 23.6, 29.7 cm |
| In the bomb: stick, FIRE, SEAT | right | 38.6, 53.6, 63.2 cm |
| Scope grips | left, right | 41.8, 60.2 cm |
| Scope's − and + keys | left | 47.9, 54.4 cm. The right hand has to stretch 70.1 and 65.2 cm |
| Scope's yellow handle | left | 65.2 cm. A hand takes it from 10 cm nearer |

From 8 cm out on all six sides a hand takes the handle it is at, and never a yoke grip. A handle misses at 10.5 cm and catches at 9.5 cm. A finger at the Seeker's FIRE or DROP LOCK presses that one, with either hand.

The suite also swings the guns away from a held lock while they fire, drops it, locks again and launches. It flies a bomb with one hand while the other fires the turret, and goes into the bomb and back by every way there is. [`tests/bomb-station.test.ts`](../../tests/bomb-station.test.ts) and [`tests/seeker-eye.test.ts`](../../tests/seeker-eye.test.ts) cover what the fittings are clear of, how a hand moves them, the lamps, the steering, and that each fitting's answer matches the room's. [`tests/seeker.test.ts`](../../tests/seeker.test.ts) covers how a lock is kept and lost.

[Seeker shut](../phase-10-evidence/gunner-station-seeker-shut.jpg) · [Locked, with the guns elsewhere](../phase-10-evidence/gunner-station-seeker-held.jpg) · [After DROP LOCK](../phase-10-evidence/gunner-station-seeker-dropped.jpg) · [Bomb station put away](../phase-10-evidence/gunner-station-bomb-away.jpg) · [Down](../phase-10-evidence/gunner-station-bomb-down.jpg) · [Flying it on the screen](../phase-10-evidence/gunner-station-bomb-flying.jpg) · [In the bomb](../phase-10-evidence/gunner-station-bomb-inside.jpg) · [Stick on left](../phase-10-evidence/gunner-station-bomb-stick-on-left.jpg)

### The Kestrel and the Portside

[`tests/cabin-gestures.ts`](../../tests/cabin-gestures.ts) measures these in the same way. The distances with **Stick on left** are the mirror image.

| Control | Hand | Distance |
| --- | --- | --- |
| Kestrel scope's yellow handle, flat and up | left | 44.1, 41.9 cm |
| Scope grips | left | 43.0, 55.8 cm |
| Scope's − and + keys | left | 48.8, 55.5 cm |
| Seeker's yellow handle, shut and up | left | 49.9, 61.3 cm |
| Seeker's FIRE and DROP LOCK | left | 54.8, 53.9 cm |
| Portside gun's grips | left, right | 40.3, 38.4 cm |
| Cannon's handle, forward | right | 59.2 cm with the gun straight ahead. Swung far to the left it is out of reach |
| Screen's yellow handle, in the box and up | right | 46.6, 62.1 cm |
| Screen's near grip and + key | right | 58.8, 58.5 cm. The far grip and the − key are a stretch of 69.8 and 67.5 cm |

One hand steers the beam and launches in each aircraft while the other swings and fires the guns. A second hand that takes the window gun, or lets go of it, moves it by less than a degree. [`tests/cabin-stations.test.ts`](../../tests/cabin-stations.test.ts) checks that the Kestrel's scope never turns to a side, that the Portside's screen clears the cabin on its way up, what its ball can see, that the plate hides nothing the guns do not, and when each trigger glows.

**Known limits.** The window gun hides what lies more than about 14° below straight ahead, as it did before, so a level gunship has to bank for close targets. The PORT SCOPE used to show them, and now only the laser's screen does. The pilot of the Kestrel sits beside the gunner and doesn't see the scope or the Seeker move.

[Kestrel's dash](../phase-10-evidence/gunner-station-kestrel-dash.jpg) · [Scope and guns together](../phase-10-evidence/gunner-station-kestrel-scope.jpg) · [Seeker locked](../phase-10-evidence/gunner-station-kestrel-seeker.jpg) · [Stick on left](../phase-10-evidence/gunner-station-kestrel-stick-on-left.jpg) · [Window gun](../phase-10-evidence/gunner-station-portside-gun.jpg) · [Cannon loaded](../phase-10-evidence/gunner-station-portside-cannon.jpg) · [Laser's box](../phase-10-evidence/gunner-station-portside-box.jpg) · [Screen and guns together](../phase-10-evidence/gunner-station-portside-screen.jpg) · [Stick on left](../phase-10-evidence/gunner-station-portside-stick-on-left.jpg)

Reach, comfort, how it feels to pull the headpiece on, and frame rate need [a headset](../../IMPLEMENTATION_STATUS.md#phase-10-headset-playtest).

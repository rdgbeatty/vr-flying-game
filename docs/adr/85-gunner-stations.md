# ADR 85 — Gunner stations

**Owner decision.** From design rounds on 22 and 23 December 2026. The handheld tools of [ADR 63](63-gunner-weapons-as-tools.md) feel like infantry weapons: a pistol shape, attached to nothing. Fittings that belong to the aircraft replace them, one for each weapon, and each fitting matches how its weapon aims.
- **Heavy to arm, light to fire.** "You haul a heavy piece of the aircraft … It locks in, and you've committed to something powerful." A big mechanical move arms the weapon and a trigger fires it. There is no handle for each missile and no tube selector.
- **One out at a time,** and each folds away small.
- **Laser: a periscope** that folds into a small drum overhead on the free hand's side.
  - The beam is on for as long as the scope is down, and both crew see it.
  - The scope holds a spot on the ground while the aircraft moves, and keeps holding it when the gunner lets go. Pushing it back up ends that.
  - It covers about a hemisphere. Past that it waits at the rim, and takes its spot up again when it can.
- **Glide bomb: the console stays on the right.** It gains lamps for the bombs left, a big ARM lever, a fixed stick, and a RIDE/SCREEN switch in place of the menu setting. Letting go of the stick returns the gunner to the seat while the bomb flies straight.
- **Seeker: a lid on top of the yoke,** folded flat between the hands and lifted by a yellow handle, like a laptop. Three square windows show the missiles side-on. The yoke's trigger fires the Seeker while the lid is open, and the guns are quiet. There are no round tubes.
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

**AI decision.**
- **The glass says what the trigger will do.** With a hand on a grip it reads PULL TRIGGER, only when a launch would go. Otherwise it gives the reason: TOO FAR, AIM AT GROUND, WAIT, NO MISSILES or NO PILOT, and GUIDING while a missile flies. The room refuses those launches silently, so a pull used to do nothing without a word. A refused pull enlarges the reason for half a second, and a launch kicks the controller harder than a refusal. With no hand on the scope the picture stays clear. A test compares the scope's answer with the room's in each case.
- **Missiles.** A lit missile, seen from the side, stands on the plate for each one left, and goes dark when fired. The Seeker lid will use the same shape ([`missile-lamp.ts`](../../src/scene-assets/missile-lamp.ts)).
- **Zoom.** A flick of the thumbstick on the hand holding the grip moves one stop: ½×, 1×, 2× or 4×. 1× is the framing the owner likes, and each haul starts there. A full push sweeps more slowly when zoomed in. On desktop, Z steps through the stops.
- **The push.** While a hand holds a grip, a yellow ring leaves the middle of the glass in the direction of the push, and reaches a faint circle at full push.
- **Cost.** One sign of painted letters ([ADR 91](91-painted-letters.md)) replaces the range and LIMIT pictures, so a changing range no longer sends a picture in flight.

[Pushing](../phase-10-evidence/gunner-station-scope-push.jpg) · [4×](../phase-10-evidence/gunner-station-scope-zoom.jpg) · [Too far](../phase-10-evidence/gunner-station-scope-too-far.jpg)

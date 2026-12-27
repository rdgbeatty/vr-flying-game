# ADR 87 — Visual pass

**Owner decision, 26 December.** The game gets a finished look of its own, for a fictional squadron: Hollow Coast Air Patrol. VTOL VR and Ultrawings are references for quality, not for style. The owner chose from labelled mockups in three rounds and approved a full build.

- **World.** Clean, bright and clear, at one time of day for every mission. Distant ground fades into a light haze. This replaces owner decision 18 of [phase 9](../archive/phase-9-plan.md), which drew Hollow Coast without any.
- **Cockpits differ by aircraft.** The Trainer is retro and worn, with cream dials. The Bulwark is walnut and teal, lightly worn. The Swift is clean and nearly new. Dials are classic round ones.
- **Paint.** A gull badge, names such as "Bulwark 07" on the fuselage, and no realistic tail numbers. The Trainer keeps its propeller. The Swift is a jet with its intake in the nose and its engine inside the body.
- **Bulwark.** The gunner's ball sits lower, in a red collar in the fuselage. The pilot's footwell window stays. Both seats moved, so they need a check in the headset.
- **Cockpit shadows** is a player setting beside Fixed foveation: Soft, Hard or Off. `?shadows=soft`, `hard` or `off` overrides it for one visit. There are no other graphics options.

**AI decision.** The materials live in [`src/look/`](../../src/look/) and share one sun, sky and haze in [`light.ts`](../../src/look/light.ts). They write display colours themselves, so the renderer needs no lights, tone mapping or shadow maps.

- **Hollow Coast is baked.** [`scripts/bake-coast.ts`](../../scripts/bake-coast.ts) works out the ground colour, sunlight, cover and trees from the shared terrain and writes them to `public/coast/`. Run `npm run bake:coast` after a change to the terrain, the missions' targets or their routes. The maps are compressed: about 5.3 MB to download and 22 MB of graphics memory in place of 144 MB. If they fail to load, the game still flies, over plain ground. `KTX2Loader` comes from `three/examples`, the one exception to importing Three.js from `@iwsdk/core`.
- **Trees never hide the mission.** The bake clears them from targets, routes and landing zones, and [a test](../../tests/scenery.test.ts) checks it. Bullets and aircraft pass through them.
- **Woods stay within reach of a headset.** There are 224,000 trees. Cells drop from 15 to 8 to 4 triangles a tree with distance and thin out toward 2.6 km, and only trees within 140 m of the eye get full detail. North Field raid, the densest view at launch, went from 629,000 triangles to 268,000.
- **A cockpit pixel is cheap.** The first mockup cockpit took 11.1 ms on a Quest 3. The game's needs one picture lookup and one shadow lookup a pixel, with the light worked out at the corners of the triangles. [`dress.ts`](../../src/client/dress.ts) merges each seat into a few draws, and [`corner-shade.ts`](../../src/client/corner-shade.ts) measures how closed-in each corner is, on the graphics card, as the aircraft loads.
- **Shadow defaults.** Soft on a Quest 3, Quest 3S or desktop. Off on a Quest 2, Quest Pro or unknown headset, until someone measures one. A player's choice is remembered in that browser. Timing reports carry `cockpitShadows` (protocol 40).
- **Aircraft without a mockup.** The Portside is green and gold, the Lantern burgundy and gold, the Kestrel orange and teal. Their cockpits follow those colours. The second Trainer is number 05, with orange bands. The owner approved these colours, the raiders and the haze on 26 December.
- **Landing gear.** Every aeroplane now stands on wheels, a little taller than before, because bellies and propellers used to sit in the runway. Gear folds away with airspeed, for show only, at 1.45 times each aircraft's stall speed, so it is down for every approach.
- **Enemies stay readable.** The enemy field keeps its colours and markings from [ADR 67](67-enemy-airfield-look.md). Raiders are now a charcoal and red bomber of their own, where they used to share the Lantern's model. Friendly runway bars and closed-runway crosses keep the meaning [ADR 58](58-airfield-identification.md) gave them.
- **Pictures inside the game.** The laser scope, the glide monitor and the lobby tiles draw the world into textures. [`picture-target.ts`](../../src/client/picture-target.ts) makes Three.js write those in display colours too, so they match the view outside.
- **A slow load never strands the pilot.** A try at a picture that takes 30 seconds counts as stalled and starts again. A flight waits up to 12 seconds for Hollow Coast's painted ground once the terrain is built, then flies over plain ground until it comes. The crew map's chart is drawn a few milliseconds a frame, because drawing it at once stopped a desktop for 1.1 seconds. A page that froze keeps its connection, and so its seat.
- **A launch does no heavy work.** While the crew is in the briefing, [`flight-prep.ts`](../../src/client/flight-prep.ts) dresses the planned cockpit, shades the hulls' corners and compiles every shader, one step a frame. At launch these had frozen the first frame for about 0.5 seconds in a software renderer and halved the frame rate for six seconds.

## Three aircraft redrawn

**Owner decision, 26 December.** The first Portside, Lantern and Kestrel had canopies that did not fit their noses, and the Portside's wing looked strange. From two drawings of each, the owner chose:

- **Portside: a gull wing.** The bend lifts the wing out of more of the gunner's view.
- **Lantern: a solid nose.** The glass one looked like a seat for a third person, and the game is built for two.
- **Kestrel: an open bubble**, for the view. The other drawing had a painted roof and doors.

**AI decision.** [`drawn-hull.ts`](../../src/scene-assets/drawn-hull.ts) draws a hull from its roof, belly and side lines and cuts the glass from that same surface, so the two always meet. The Lantern's canopy is a second hull that rises out of the first, trimmed where they cross. Use this for new aircraft in place of a separate bubble. No frame crosses the view ahead, and [tests](../../tests/airframe.test.ts) check every seat, gun and sign. Each aircraft gained 5,000 to 8,400 triangles from outside and 2,000 to 7,000 from its seats. Their frame times are [below](#the-redrawn-aircraft-and-combat).

## Measured on a Quest 3

On 26 December the live build held 72 fps from the Bulwark's pilot seat over Millbridge, with foveation off and the graphics chip at 456 MHz. A frame may take 13.9 ms. Each change was measured twice, in opposite orders, and the pairs agreed within 0.1 ms.

| View | Graphics time |
| --- | --- |
| Everything, soft shadows, flying straight | 6.6 ms |
| The same in a turn, when the shadow is drawn again every frame | 7.2 ms |
| Hard shadows | 6.3 ms |
| No shadows | 6.3 ms |
| No woods | 5.6 ms |
| No cockpit or aircraft | 5.2 ms |

The same seat took 3.0 to 3.7 ms before this work. [Window measurements](../quest-evidence/visual-pass.csv), from `npm run quest:probe -- --suite look`. A Quest 2 is not measured yet.

### The redrawn aircraft, and combat

Measured the same evening on the same headset, at the same clock and with the same limit of 13.9 ms. Each figure is the higher of the matching windows, which agreed within 0.2 ms.

| Aircraft | Straight | In a turn | Battle | Frames a second, battle |
| --- | --- | --- | --- | --- |
| Portside | 6.2 ms | 6.7 ms | 5.9 ms | 71 |
| Lantern | 6.3 ms | 6.9 ms | 6.1 ms | 68 |
| Kestrel | 6.0 ms | 6.5 ms | 4.7 ms | 68 |

Straight and turning flight ran at 71.5 to 72 fps. The battle is a recorded attack on the Table bunkers from the pilot's seat. The Lantern and Kestrel lose about five frames a second in it, and graphics time is not the reason. The Bulwark averaged [68.5 fps in the same battle](../quest-evidence/follow-up.md#what-combat-adds) before this work, and [most of that loss](../quest-evidence/release.md#isolating-the-combat-hitches) came from uploading the ammunition display after each shot. *Likely* the same here: the Portside's pilot has no gun, and it loses about one frame a second. [Window measurements](../quest-evidence/visual-pass-aircraft.csv), from `npm run quest:probe -- --aircraft fortress,bomber,helicopter`. [ADR 91](91-painted-letters.md) fixed the display the same night and brought the Lantern to about 71 fps.

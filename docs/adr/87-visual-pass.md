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
- **A cockpit pixel is cheap.** The first mockup cockpit took 11.1 ms on a Quest 3. The game's needs one picture lookup and one shadow lookup a pixel, with the light worked out at the corners of the triangles. [`dress.ts`](../../src/client/dress.ts) merges each seat into a few draws, and [`corner-shade.ts`](../../src/client/corner-shade.ts) measures how closed-in each corner is, on the graphics card, as the aircraft loads.
- **Shadow defaults.** Soft on a Quest 3, Quest 3S or desktop. Off on a Quest 2, Quest Pro or unknown headset, until someone measures one. A player's choice is remembered in that browser. Timing reports carry `cockpitShadows` (protocol 40).
- **Aircraft without a mockup.** The Portside is green and gold, the Lantern burgundy and gold, the Kestrel orange and teal. Their cockpits follow those colours. The second Trainer is number 05, with orange bands.
- **Landing gear.** Every aeroplane now stands on wheels, a little taller than before, because bellies and propellers used to sit in the runway. Gear folds away with airspeed, for show only.
- **Enemies stay readable.** The enemy field keeps its colours and markings from [ADR 67](67-enemy-airfield-look.md). Raiders are now a charcoal and red bomber of their own, where they used to share the Lantern's model. Friendly runway bars and closed-runway crosses keep the meaning [ADR 58](58-airfield-identification.md) gave them.
- **Pictures inside the game.** The laser scope, the glide monitor and the lobby tiles draw the world into textures. [`picture-target.ts`](../../src/client/picture-target.ts) makes Three.js write those in display colours too, so they match the view outside.

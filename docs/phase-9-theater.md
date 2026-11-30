# Hollow Coast — the Phase 9 theater layout

**Status: approved by the owner on 29 November 2026** (task 9.3, [ADR 34](adr/34-theater-layout.md)), with one change: no fog (see Coordinates and scale). Task 9.6 builds this map. [Phase 9 plan](phase-9-plan.md#93-theater-layout)

Hollow Coast is a 14 × 10 km stretch of coast and mountains. You fly from the friendly coast in the south, over or through the Greyspine Range, into an enemy-held basin in the north. The terrain is built so that **how the pilot flies decides how long the gunner can shoot** (owner decision 3). There are no altitude penalties anywhere, except the one canyon used by the valley run (owner decision 4).

![Hollow Coast layout](theater/hollow-coast-layout.png)

The map comes from a prototype height function in [`theater/layout.py`](theater/layout.py), which also produces the cross-sections and the measurements below ([`theater/measurements.json`](theater/measurements.json)). It is a design sketch: task 9.6 rebuilds the terrain in the 9.1 format, using these shapes and numbers as targets.

## Coordinates and scale

- **Axes.** The game's axes apply: x is east and z is south, so north (−z) is at the top. The origin is near Millbridge.
- **Play area.** x from −7 to 7 km and z from −5 to 5 km. The bounds become a rectangle rather than today's radius. The ceiling is 1,500 m, with the highest peak about 1,020 m.
- **Runways** run north–south, because the runway contact check assumes a runway along z.
- **No fog (owner decision).** The terrain draws out to the map edge, in tiles whose detail drops with distance, rather than fading into fog. The range, the Table and the Slot mesa are visible from anywhere on the coast as landmarks.

Transit times at cruise speed, in minutes. The helicopter column uses the approved 35 m/s:

| Leg | km | Swift | Trainer/Bulwark | Bomber | Gunship | Helicopter |
| --- | --- | --- | --- | --- | --- | --- |
| Gull Field → Gorge depot | 6.6 | 1.7 | 2.5 | 2.7 | 3.1 | 3.1 |
| Gull Field → Needles | 6.0 | 1.5 | 2.3 | 2.4 | 2.8 | 2.9 |
| Gull Field → North Field | 7.5 | 1.9 | 2.9 | 3.0 | 3.5 | 3.6 |
| Ridge Strip → Gorge depot | 4.6 | 1.2 | 1.8 | 1.9 | 2.2 | 2.2 |
| Ridge Strip → Table | 5.7 | 1.4 | 2.2 | 2.3 | 2.7 | 2.7 |
| Ridge Strip → Slot mouth | 1.4 | 0.4 | 0.5 | 0.6 | 0.7 | 0.7 |
| Pad Seven → Gorge depot | 3.0 | 0.7 | 1.1 | 1.2 | 1.4 | 1.4 |
| Pad Seven → Millbridge | 0.9 | 0.2 | 0.3 | 0.4 | 0.4 | 0.4 |
| Watch Hill → Needles | 2.9 | 0.7 | 1.1 | 1.2 | 1.3 | 1.4 |
| Watch Hill → North Field | 3.3 | 0.8 | 1.3 | 1.3 | 1.6 | 1.6 |
| Slot mouth → Slot relay | 5.8 | 1.4 | 2.2 | 2.3 | 2.7 | 2.8 |

Fixed-wing aircraft reach the front in 1.5 to 3 minutes from Gull Field, and in about 2 minutes from Ridge Strip. Every site is within 2 minutes of a resupply point for fixed-wing aircraft. Theater missions spawn the crew airborne near their first stage, so the opening transit is short. The long legs come when the crew flies back to rearm.

## Regions

| Region | Where (x, z in km) | Height | What it is for |
| --- | --- | --- | --- |
| **Gull Field** | −4.2, 3.0 | 14 m | The friendly home airfield: a 900 m runway and a helipad. Every mission's first respawn point. |
| **Ridge Strip** | 1.7, 2.65 | 48 m | A forward 620 m airstrip with a helipad. The closest rearm for the east and the Slot. |
| **Pad Seven** | −0.75, 0.95 | 203 m | A forward helipad on the Gorge's west shoulder above Millbridge. The helicopter's base. |
| **Watch Hill** | −2.35, −0.85 | 375 m | A friendly hilltop pad on the range's south slope. Rearm for the west. Also a landing zone for the supply run. |
| **Coastal plain** | south of z 2 | 10–90 m | Rolling farmland, the Coast Road and the sea (Hollow Sound). Safe ground. |
| **Greyspine Range** | z −0.5 to −2.5 | 300–1,020 m | The east–west mountain wall between the friendly coast and the enemy basin. |
| **Kite Pass** | −3.5, −1.25 | 260 m | A saddle in the range carrying the Pass Road, with a radio mast landmark. The low route west. |
| **Long Valley** | −1.2, 4.1 to −0.3, −5.1 | river 12–125 m | A river valley running the length of the map, with the Valley Road along it. Shallow on the plain and in the north. |
| **The Gorge** | z 0.7 to −2.7 | 300 m deep | Where the Long Valley crosses the range: a 160 m-wide inner gorge, 300 m deep, cut into a wide shoulder, with peaks behind. The main navigation challenge for pilots. |
| **Hook Gully** | 1.9, −0.7 to 0.3, 1.25 | 150 m floor | A side gully from the range down to Millbridge. A hidden approach route for enemy groups. |
| **Millbridge** | 0, 1.4 | 55 m | A town of blocky buildings 10–40 m tall in a basin where the valley opens out, with a covered bridge over the river. Cover at street level. |
| **The Slot** | 3.05, 2.15 to 3.8, −3.6 | 230 m deep | A narrow, winding canyon 5.8 km long, 200 m wide at the floor, cut into a mesa. The valley run. |
| **The Table** | 1.5, −3.0 | 360 m | A sheer-sided plateau in the enemy basin, with bunkers on top. |
| **The Needles** | −4.3, −2.95 | 60–160 m pillars | A badlands of 30–40 rock pillars (obstacles) north-west of Kite Pass. Cover that moves relative to you as you circle. |
| **Northern Basin** | north of z −3 | 110–170 m | Enemy ground: the North Road, North Field (an enemy airfield and target) and the Slot relay at the Slot's north end. |

## How the terrain is cover

**Weapon reach sets the scale.** A gunner's rounds reach 480 m and the pilot's 360 m (`src/server/strike.ts`). A target at the bottom of a valley much deeper than that cannot be hit from above the rim at all. So the Gorge is 300 m deep: a gunner 60 m above its shoulder is about 360 m above the river and just in reach.

![Cross-sections](theater/hollow-coast-sections.png)

Measured with the prototype terrain. Each figure is the number of seconds a gunner has a clear line of sight to the target, within 480 m, at trainer speed (44 m/s) unless noted:

| Situation | Seconds in view |
| --- | --- |
| Gorge depot, crossing the Gorge 60 m above the shoulder | 8.4 |
| Gorge depot, flying along the Gorge 60 m above the shoulder | 14.5 |
| Gorge depot, flying inside the Gorge 120 m above the river | 21.3 |
| Gorge depot, Gunship orbit 350 m out, 60 m above the shoulder (36 m/s, one lap) | 0 |
| Table bunker, level pass at 300 m, below the rim | 0 |
| Table bunker, level pass 100 m above the rim | 21.2 |
| Slot floor, crossing 100 m above the rim (Swift, 67 m/s) | 6.9 |
| Slot floor, flying along inside the winding canyon (Swift) | 3.5 at a time |

What this means in play:
- **The Gorge** rewards lining up with it. Flying along it gives about twice the firing time of crossing it, and flying inside gives about 2.5 times as much. A Gunship's usual orbit cannot see the depot at all. Its pilot has to fly a racetrack along the Gorge, or a tight orbit over it.
- **The Table** hides its bunkers from anyone below the rim. Climb above it and the whole top is open.
- **The Slot** winds enough that a target is never in view for long, even from inside. That suits a run through the canyon to a target at its end, not attacks into the canyon.
- **The Needles and Millbridge** are built from obstacles, which the prototype does not model. Pillars and buildings block shots at street or ground level. Vehicles that circle a pillar or drive between buildings come into view and leave it as the aircraft moves. A gunner gets the most time from a slow orbit or a hover. Task 9.6 measures these with the 9.1 obstacle test.

**Turning room.** With assist on, the bank limits give these turn radii at cruise:

| Aircraft | Turn radius |
| --- | --- |
| Gunship | 280 m |
| Trainer and Bulwark | 340 m |
| Bomber | 390 m |
| Swift | 630 m |
| Helicopter | about 30 m |

The Gorge's tightest bend has a radius of 410 m and the Slot's 490 m. The trainer, Bulwark, Gunship and bomber can follow both at cruise. The Swift has to slow down to fly inside them, which is the challenge it was built for. The shoulder above the Gorge is 1.2 to 1.4 km wide, so any aircraft can follow the Gorge from above.

## Target sites

| Site | Where (km) | Cover | The approach that sets the gunner up | The approach that wastes the pass |
| --- | --- | --- | --- | --- |
| **Gorge depot** | 0.39, −1.81 | 300 m gorge walls. AA guns on both shoulders. | Fly along the Gorge, inside it or just above the shoulder. | Crossing it, or orbiting outside it. |
| **Table bunkers** | 1.5, −3.0 | 250 m cliffs. AA on the rim. | Climb above the rim and circle over the top. | Low passes beside the cliffs. |
| **Millbridge yards** | 0.06, 1.35 | Buildings and the covered bridge. Vehicles move between blocks. | A slow orbit or a hover over the town, along the streets. | Fast low passes, which give glimpses down single streets. |
| **Needles battery** | −4.3, −2.95 | Pillars 60–160 m tall. Vehicles circle them. | A tight orbit or a hover above pillar height. | Straight passes, where pillars sweep across the line of fire. |
| **North Field** | −1.9, −4.15 | Hangars and revetments. Open ground with AA. | Runs along the runway's line. | Crossing the runway. |
| **Slot relay** | 3.8, −3.6 | A bowl at the canyon's end. Hidden until the last bend. | Arrive down the Slot below the rim. | Arrive high: in the valley run it gets away. |

## Where each mission happens

| Mission | Task | Placement |
| --- | --- | --- |
| **Theater strike** | 9.8 | **Primary:** the Gorge depot, the Table bunkers and North Field. **Secondary:** the Needles battery and Millbridge yards, with the town enemy-held in this mission. The crew starts airborne south of the range. One load cannot clear it, so rearming at Watch Hill or Ridge Strip is part of the plan. |
| **Valley run** | 9.8 | From the Slot mouth (3.05, 2.15) north through the Slot to the Slot relay. Checkpoints mark the bends. Rising above the rim for about 3 s alerts the relay. |
| **Close air support** | 9.8 | Fort Lowen (−0.6, 2.45) at the valley mouth south of Millbridge. Waves come down the Valley Road through the town, down Hook Gully and over Kite Pass by the Pass Road. Each route stays hidden behind ridges until its last bend. |
| **Search** | 9.8 | Real vehicles hidden among decoys in Millbridge and the Needles. |
| **Convoy escort** | 9.9 | A friendly column from Gull Field along the Coast Road, then up the Valley Road through Millbridge and the Gorge to Camp Ferris (−0.12, −0.65). About 8 km, roughly 13 minutes at 10 m/s. Ambush groups start 2–3 km out: on the Pass Road south of Kite Pass, at the head of Hook Gully, in the north end of the Gorge, and on the plain east of the valley mouth. |
| **Convoy interdiction** | 9.9 | An enemy column from the Slot relay west along the North Road, through a covered bridge where the road crosses the Long Valley, and past the Needles to North Field. About 6 km. |
| **Intercept** | 9.9 | Bombers enter at the north edge at about 600 m, cross the range and head for Gull Field. The crew launches from Gull Field and meets them over the range. |
| **Supply run** | 9.9 | A helicopter from Pad Seven to three landing zones: a bench in the Gorge (0.2, −1.0), a field on the east side of Millbridge, and Watch Hill. Each leg is under 3.5 km, under 2 minutes at the helicopter's 35 m/s. |

## Findings for other tasks

- **AA range.** The plan proposes AA guns with a 1.2 km range (9.4). That is 2.5 to 3.3 times the reach of the player's weapons, so guns would hit crews long before the crews could answer. **About 700 m** keeps AA dangerous but lets a crew suppress it. This is an AI decision in 9.4, so it can change without approval. ADR 34 records it, and 9.4 should adopt it.
- **Helicopter speed.** The helicopter flew at 24 m/s. The owner raised it to about 35 m/s on every map (task 9.5). A full helicopter flight-model pass comes later.
- **Bounds and ceiling.** The theater needs rectangular bounds and a 1,500 m ceiling in `MapDefinition` (9.6, with the leaving-the-map rule from 9.4).
- **Obstacles.** Millbridge, the covered bridge and the Needles depend on the 9.1 obstacle volumes. Their firing windows are measured in 9.6, not here.

## Owner decisions (29 November 2026)

1. **The layout is approved.** The one change: no fog. Distant terrain is drawn in lower-detail tiles instead.
2. **The name is Hollow Coast.**
3. **The helicopter flies at about 35 m/s on every map.** A full helicopter flight-model pass comes later, outside Phase 9.

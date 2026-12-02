# Powered nose gunner implementation

> Archived implementation and emulator evidence from the original nose station. The current Bulwark controls and remaining hardware checks are in the [missions guide](../guides/missions.md#attack-crew) and [headset checklist](../../IMPLEMENTATION_STATUS.md#cockpit-and-crew).

The light tandem variant is playable in **Crew training** and through the arcade **Tandem trainer** unlock. The new station has curved glazing, a padded seat and rear entry ring, a fixed collar, a coupled sight and two visible arcade gun barrels. The raised pilot canopy, long tapered fuselage, twin nacelles and single tail give it a distinct exterior. The Portside Gunship keeps its scope and grip controls, and its gun now moves visibly in the firing station. [Design brief](WW2_NOSE_GUNNER_DESIGN.md) · [Architecture decision](../adr/13-powered-nose-gunner.md) · [Controls](../guides/missions.md#attack-crew)

The fixed collar and moving shell follow the ERCO illustration. The grip photograph informed the wide control bar and central column. The sight photograph informed the compact lens housing. B-25 nose photos informed the sparse framing, low equipment, and views alongside and below the canopy. The A-20 photo informed the separate raised pilot canopy and light twin-engine silhouette. [ERCO silhouette](https://www.ibiblio.org/hyperwar/USN/ref/AirGunnery/imgTurrets2/pT45-1.jpg) · [Grip photo](https://www.ibiblio.org/hyperwar/USN/ref/AirGunnery/imgTurrets2/pT48-3.jpg) · [Sight photo](https://www.ibiblio.org/hyperwar/USN/ref/AirGunnery/imgTurrets2/pT51-3.jpg) · [B-25 interior](https://randallmalmstrom.wordpress.com/wp-content/uploads/2020/05/img_9674-1.jpg) · [B-25 glazing](https://randallmalmstrom.wordpress.com/wp-content/uploads/2020/05/img_9675-1.jpg) · [A-20](https://www.warbirdsresourcegroup.org/URG/images/a20-WRG-0000133.jpg)

## Implementation notes

| Pass | Implementation |
| --- | --- |
| A · Aircraft and blockout | The tandem keeps its progression ID and flight model. The pilot sits higher behind the nose. The gunner has a separate forward seated origin, fixed upper glazing bows, a moving lower cage, a small sight and three reach settings. |
| B · Interaction and ownership | Either hand can drive the yoke. Two hands contribute to one movement command, and a change in grip ownership establishes a fresh neutral pose. Release holds the turret angle. Thumbstick input and desktop mouse or gamepad aiming use the same aim and fire commands. Mark and weapon selection use the existing actions. |
| C · Mechanism and feedback | The exterior shell and barrels follow the multiplayer aim. The local gun and sight follow that same aim while the upper framing and seat stay fixed. Projectiles originate at alternating visible muzzle offsets. Grip highlighting and a short haptic pulse acknowledge the grab. A soft motor sound follows powered movement and a lamp turns amber at the travel limit. |
| D · Device validation | Quest 3 browser emulation covers views and interaction. Physical headset checks are listed below. |
| E · Medium variant | Deferred. The station has separate exterior, interior and yoke assets. The next aircraft can reuse the input and room protocol with its own position offsets and presentation. |

**Superseded in part by [ADR 22](../adr/22-ride-the-turret.md):** in VR the gunner now rides the turret with a level horizon, the yoke bends toward the push instead of twisting, and the Lantern Bomber has a belly ball on the same controls. The first pass used a steady seat and fixed upper glazing. This keeps the horizon and enclosure coherent without moving the player’s view as the turret slews. The lower frame moves through a reduced visual range so it stays clear of the eyes. The acrylic and sight use simple transparent materials. The existing trainer flight model still drives the twin-engine silhouette. Coupled seating, adjustable grip spacing, detailed landing gear art and a broader audio mix are candidates for the physical playtest follow-up.

## Captures

Interior views come from a seated Quest 3 emulator session. Exterior views show the exact aircraft and nose manifest assets at their authored attachment in a review scene.

- [Neutral eye level](../gunner-evidence/neutral.jpg)
- [Down through the glazing](../gunner-evidence/down.jpg)
- [Side view](../gunner-evidence/side.jpg)
- [Yoke and controls from above](../gunner-evidence/yoke.jpg)
- [Rearward seat and entry ring](../gunner-evidence/rear.jpg)
- [Exterior forward quarter](../gunner-evidence/exterior-front.jpg)
- [Exterior side quarter](../gunner-evidence/exterior-side.jpg)

## Verification

- In Quest 3 emulation, moving the left handle with both held increased normalized traverse from 0 to 0.15. Releasing the left handle and moving the right increased elevation by 0.40. With both released, a 28° head turn left both aim values unchanged. The thumbstick then reduced elevation from 0.47 to 0.08.
- An independent pilot connection received the same turret aim, alternating-muzzle projectile events and ammunition decrease while flying a bank and firing the pilot guns. The server regression checks the moving muzzle origins and flight of the rounds directly.
- TypeScript, the production build and 46 Node tests passed. In the software-rendered emulator, a parked window reached 60 FPS at 18 ms p95. During controller testing, sampled windows ran about 35–49 FPS at 29–43 ms p95. Quest performance and comfort still need device measurements.

## Physical headset checks

- On Quest 2 and Quest 3, check the view from neutral, below the horizon, and at both traverse limits. Check stereo glazing, barrel occlusion and sight readability while leaning naturally in the seat.
- Try Near, Standard and Far reach with both hands, either hand, and the thumbstick. Check tracking interruption with trigger held, fresh grip, explicit recenter and seat switching. Confirm the gun stays put when the grip is released.
- Fly a banked approach with a second player. Confirm stable head tracking and compare the pilot’s exterior turret pose with the gunner’s aim. Repeat after reconnecting.
- Record the existing headset timing reports in an active sortie at each headset’s supported refresh rate. Emulated timing reflects the test computer’s rendering workload. [Timing guide](../guides/headset-playtest.md#headset-timing-logs)

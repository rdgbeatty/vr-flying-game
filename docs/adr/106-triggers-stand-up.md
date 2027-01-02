# ADR 106 — Triggers stand up on top of the grip

**What was wrong.** The red trigger stood on the inner side of each grip, so on a right-hand grip it pointed left instead of ahead. It stood there because a trigger in front of the grip is hidden by the hand ([ADR 85](85-gunner-stations.md)).

**Owner decisions, 1 January 2027,** from three rounds of pictures:
- **A red lever over the top of the grip,** not a fighter pilot's stick. Players see most grips from above, so the lever and its pull show over the hand, and a tall stick would block that view.
- **It stands up.** It lies flat and dark until a pull would fire, then its front rises to face the player and lights. The finger pulls it flat. This was chosen from three ways of showing a pull.
- **Words on every trigger,** not pictures. LASER, in the last round, became FIRE or MISSILE, because "LASER" means the beam rather than letting the missile go.

[The pilot's stick](../phase-10-evidence/trigger-stick.jpg) · [Laser scope](../phase-10-evidence/trigger-scope.jpg) · [Glide bomb](../phase-10-evidence/trigger-bomb.jpg)

| Grip | Word | Stands up while |
| --- | --- | --- |
| Pilot's stick, Kestrel gunner's grip | GUNS | the guns have rounds and the mission arms them |
| Bulwark yoke, Portside window gun | GUNS, or CANNON with the cannon loaded | as above, and the airframe is not in the way. The cannon also has to be ready |
| Lantern yoke | GUNS or CANNON, whichever A or X chose | the same |
| Laser scopes | FIRE | the missile would go |
| Glide bomb stick | BOMB | the bomb would go |

**AI decisions.**
- **FIRE, not MISSILE.** Four letters stay readable from the low angle of the scope, and it is the word on the red FIRE buttons.
- **The guns' triggers light too.** They had no sign of being empty or blocked. Under guns that fire, the lever chatters while it is held.
- **Only the trigger is red.** The glide bomb's stick and the pilot's sticks in the Bulwark, Swift and Kestrel were red or orange and are now black. The gunner's grip is amber in every aircraft, as the help text calls it. A stick with no guns has no trigger, which is the Portside pilot's.
- **The glove has a finger on the trigger,** which moves with the lever, and its thumb goes round the back of the grip. The glide bomb's stick is 3 cm shorter and has one trigger for either hand.
- **The crossbar of the laser scopes moved back,** 2 cm on the round ones and 4 cm on the Portside's screen, so that the finger clears it at full push. The Kestrel's well is 1.2 cm deeper, and the Portside's bar slides in when its screen is shut. The trigger leans with the rubber when the handle bends.

What fires, how, and where the hands reach are unchanged. [`trigger.ts`](../../src/scene-assets/trigger.ts) builds the lever and [`fire-trigger.ts`](../../src/client/fire-trigger.ts) moves it. [`fire-trigger.test.ts`](../../tests/fire-trigger.test.ts) checks that it is on top, ahead and ready at the right times, and [`scope-grips.test.ts`](../../tests/scope-grips.test.ts) that the finger clears the crossbar. Whether the words read at a glance, and the frame rate, need [a headset](../../IMPLEMENTATION_STATUS.md#phase-10-headset-playtest).

# Dispatch desk

The hangar desk is an optional VR lobby. Add `?desk` to the address for Arcade or `?practice&desk` for practice, and enter VR. Browser players keep the menu, with or without `?desk`. The menu stays the default in VR until the owner has tried the desk in a headset. [ADR 98](adr/98-two-desks.md) has the decisions and the [plan](dispatch-plan.md) has the protocol. [ADR 89](adr/89-dispatch-lobby.md) describes the desk it replaced.

## What is on it

Everything is taken with the grip or the trigger. A key can also be pushed with the finger. The yellow rail round the player turns the desk.

| Part | What it does |
| --- | --- |
| Toy aircraft | Put one on a place on the map to plan that flight. Let go anywhere else and it goes home. |
| Pilot | In a two-seater, pinch the yellow pilot out of the toy and put them in the other seat. |
| Brass tab on the map | Pull it across to change region. VETERAN appears when it is open. |
| Throttle | All the way forward is ready. Two seconds after everyone is ready the flight starts, and pulling back stops it. |
| Radio | HOST opens the game and CLOSE closes it. The dial or the five wheels find a game, whose aircraft then stands on top, and JOIN joins it. LEAVE leaves. |
| Drawers | One for each aircraft and one for shared items. A card has the item fixed to it while it is for sale, and its description is on the back. |
| Till | Lay an aircraft or a card on the tray and turn the crank. |
| Second desk | Dark until a game opens. The friend sits there, and the sign over it says who they are. |
| Paper slip | Stands behind the map only while the server has something to say, such as a lost connection. |

A guest's toy on the map is a suggestion and shows as a ghost. The host accepts it by moving the crew's toy onto the ghost. B or Y opens the full menu, for settings and progress, and its **Dispatch desk** tile comes back. Tracked hands get the full menu.

## Code

`src/client/lobby/desk/` has the desk, and `src/client/lobby/dispatch/` the hangar, the map's relief and the modelling helpers.

| File | What it has |
| --- | --- |
| `state.ts`, `rules.ts` | What the desk shows, and what a hand's work does. No drawing. |
| `hands.ts` | Taking, sliding, turning, cranking and pushing. No drawing. |
| `dispatch.ts` | The controllers, gloves, sounds and the friend's pose, ten times a second. |
| `desk.ts` | One desk: the rail, throttle, refusals and slip. It owns `table.ts` (map), `goods.ts` (shelves, drawers and till) and `radio.ts`. |
| `second.ts` | The friend's desk, lamp, sign and cable. |

- A hand is the palm's position with the **pointing ray's** direction. A controller's grip space leans back 45 degrees.
- Wrap a part in `moving()` if it moves, hides or changes colour, since `fuse()` joins the rest and drops empty groups.
- A part that is off cannot see a hand. A key therefore stays spent until it is on and the finger has left it.
- Never add a light to the scene.

`tests/desk-rules.test.ts` and `tests/desk-hands.test.ts` need no browser. [`npm run test:gestures:desk`](guides/gestures.md#the-desks-suite) works the real parts with emulated controllers, with two headsets in one room.

## Left before it becomes the default

1. The owner's [headset check](../IMPLEMENTATION_STATUS.md#phase-10-headset-playtest).
2. Frame time on a Quest. One eye draws about 75 calls and 179,000 triangles alone, and 100 calls and 255,000 triangles as a guest. No Quest has measured it.
3. An owner decision to switch.

The logbook and the in-flight intercom are separate work.

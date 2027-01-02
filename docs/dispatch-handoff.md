# Dispatch desk

The hangar desk is the VR lobby. Entering VR opens it, for Arcade and with `?practice`. Browser players keep their menu, and a browser without VR never downloads the desk. In VR the menu is behind B or Y, and is there from the start with tracked hands or with `?desk=off`, which lasts one visit. [ADR 98](adr/98-two-desks.md), [ADR 99](adr/99-back-to-the-desk.md) and [ADR 102](adr/102-touch-to-swap.md) have the decisions and the [plan](dispatch-plan.md) has the protocol. [ADR 89](adr/89-dispatch-lobby.md) describes the desk it replaced.

## What is on it

Everything is taken with the grip or the trigger. A key can also be pushed with the finger. The yellow rail round the player turns the desk, which is open behind them.

| Part | What it does |
| --- | --- |
| Toy aircraft | All six stand in one row with their names. Close a hand on one and let go, and it swaps with the one on the map, which flies back to its stand. Pull it 5 cm and it comes off in the hand: put it on a place on the map to plan that flight, or let go anywhere else and nothing changes. The stand of the one on the map is empty and lit green. In the hand, held with the grip, the trigger fires its guns and A or X drops a bomb, or fires the Kestrel's rockets or the Portside's cannon. Thrown, it flies, comes back to its stand and can be caught on the way, or it crashes and pops back there ([ADR 103](adr/103-toy-throw.md)). That is play, and the friend does not see it. An orange ring is the friend's aircraft, and a price tag means that it is for sale. |
| Pilot | In a two-seater, pinch the yellow pilot out of the toy and put them in the other seat. |
| Rolled charts | The maps that are not on the table stand in a bin beside it: ISLANDS, HOLLOW COAST and, once there is something to fly on it, VETERAN. Lay one over the map and it unrolls. One glows when the next mission is on it. |
| Throttle | All the way forward is ready. Two seconds after everyone is ready the flight starts, and pulling back stops it. While the crew's aircraft is flying without this player its plate says BOARD, and pushing it takes an open seat. In a window that another one took the game from, pushing it brings the game back. |
| Flight card | Stands in a clip by the map after a flight: how it went, the credits and the challenges, with the numbers on the back. It goes when the next flight starts. |
| Radio | HOST opens the game and CLOSE closes it. The dial or the five wheels find a game, whose aircraft then stands on top, and JOIN joins it. LEAVE leaves. Until then the player is in no room, and the plan on the map is theirs alone ([ADR 104](adr/104-rooms-are-for-two.md)). |
| Drawers | Two chests of four: one drawer for each aircraft the player owns, WEAPONS and UPGRADES. A card has the item fixed to it while it is for sale. In the hand it faces the player, and a turn of the wrist shows the description on its back. |
| Till | Under the BUY sign. Lay an aircraft or a card on the tray and turn the crank. |
| Second desk | Dark until a game opens. The friend sits there, and the sign over it says who they are. |
| Paper slip | Stands behind the map only while the server has something to say, such as a lost connection. |

Every flight ends here. Five seconds after a win each player is asked in the cockpit whether to fly on or come back, and the last one back opens the next briefing. Five seconds after a mission is lost or ended, the host's headset brings both players back. **Return to hangar** on the crew screen gives up the seat, and ends the mission if the host is the last one aboard. While a friend is still flying, the plan cannot change and the desk says IN FLIGHT.

A guest's toy on the map is a suggestion and shows as a ghost. The host accepts it by moving the crew's toy onto the ghost. B or Y opens the full menu, for settings and progress, and its **Dispatch desk** tile comes back. Tracked hands get the full menu.

## Code

`src/client/lobby/desk/` has the desk, and `src/client/lobby/dispatch/` the hangar, the map's relief and the modelling helpers.

| File | What it has |
| --- | --- |
| `state.ts`, `rules.ts` | What the desk shows, and what a hand's work does. No drawing. |
| `hands.ts` | Taking, sliding, turning, cranking and pushing. No drawing. |
| `dispatch.ts` | The controllers, gloves, sounds and the friend's pose, ten times a second. |
| `bench.ts` | The woodwork of both desks, with the size of the desk and where everything stands. |
| `desk.ts` | One desk: the rail, throttle, refusals and slip. It owns `table.ts` (map), `charts.ts` (the bin and its rolls), `report.ts` (flight card), `goods.ts` (aircraft, drawers and till) and `radio.ts`. |
| `arms.ts` | The rounds, bombs, rockets and shells of a toy in the hand. |
| `solids.ts` | What stops those and a thrown toy: every opaque part that is drawn ([ADR 105](adr/105-what-is-drawn-is-solid.md)). |
| `throw.ts` | How a thrown toy flies and comes home. |
| `debrief.ts` | What the flight card says. No drawing. |
| `second.ts` | The friend's desk, lamp, sign and cable. |

- A hand is the palm's position with the **pointing ray's** direction. A controller's grip space leans back 45 degrees.
- Wrap a part in `moving()` if it moves, hides or changes colour, since `fuse()` joins the rest and drops empty groups.
- Whatever is slow to make belongs in `prepare()`, which runs while the page loads. In the headset it is a visible pause.
- A part that is off cannot see a hand. A key therefore stays spent until it is on and the finger has left it.
- An opaque part stops shots and thrown toys by itself. Wrap it in `stand()` if it should not, or to give it a simpler shape.
- Keep two faces that overlap a few millimetres apart. In one plane they flicker.
- Never add a light to the scene.

`tests/desk-rules.test.ts` and `tests/desk-hands.test.ts` need no browser. [`npm run test:gestures:desk`](guides/gestures.md#the-desks-suite) works the real parts with emulated controllers, with two headsets in one room.

## Still open

The owner played a whole game from the desk on 1 January and liked it.

1. The owner's [headset check](../IMPLEMENTATION_STATUS.md#phase-10-headset-playtest) of what changed after that, and with two players.
2. Frame time on a Quest. The owner saw no dropped frames on 31 December, but nothing has measured it. With a friend in the room, a view 100 degrees wide draws 97 calls and 225,000 triangles facing the map, against 89 and 217,000 before [ADR 99](adr/99-back-to-the-desk.md). With the desk turned to the till the most is 155 calls and 269,000 triangles, against 145 and 240,000.

The logbook and the in-flight intercom are separate work.

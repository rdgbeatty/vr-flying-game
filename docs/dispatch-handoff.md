# Dispatch desk

A new desk is being built: see the [plan](dispatch-plan.md). This page describes the one that is live.

The hangar desk is an optional lobby. Add `?desk` to the address for Arcade or `?practice&desk` for practice. The existing lobby stays the default until the owner has tried the desk in a headset. [ADR 89](adr/89-dispatch-lobby.md) has the decisions.

## Using it

| Part | What it does |
| --- | --- |
| Left slips | Host, or list the open games and join one. In a room, copy the invite. |
| Plate under the slips | Listed or invite only before hosting. Back while the games are listed. |
| Signs on the map | Choose a mission. The ◀ and ▶ keys turn to the next three. |
| Miniatures | Press one to fly it on the planned mission, or drag it to a sign to choose both. |
| Plate at the front of the map | The goal of the mission, or why a choice was refused. For an aircraft the player does not own, it opens the Hangar shop. |
| Yellow slip on the map | A guest's suggestion. The host presses it to accept, the guest to withdraw. |
| Lamps | A guest presses their own to be ready. In a shared aircraft, any other lamp takes that seat. |
| Key | The host launches. |
| Menu | The full lobby, for settings, the shop and progress. |

Desktop keys 1, 2 and 3 face the slips, map and starter, and dragging the background looks around. In VR, aim a controller, hold its trigger and turn the beam to drag. B or Y swaps the desk and the full menu. The development emulator can supply tracked hands, which open the full menu for fingertip input. The published game does not request hand tracking.

## Code

Everything is in `src/client/lobby/dispatch/`. `model.ts` decides what a press does and what each part says, without drawing. `desk.ts` draws that state, `targets.ts` finds what a pointer hits, and `dispatch.ts` reads the mouse and controllers. `relief-model.ts` and `relief.ts` carve the map, `hangar.ts` holds the building and aircraft, and `print.ts` is the shared picture for lettering. The desk uses the existing room messages.

Two rules keep the cost down. Wrap a part in `moving()` only if it moves or changes, since `fuse()` joins the rest. Never add a light to the scene.

`tests/dispatch.test.ts` covers the model and the map. The browser scenarios `dispatch` (two players) and `dispatch-vr` (an emulated headset, with [IWER](https://github.com/meta-quest/immersive-web-emulation-runtime)) press the real parts.

Run [`npm run test:gestures`](guides/gestures.md) for the seated reach measurements, squeeze and drag comparison, missed drop, carried model and server-confirmed plan. Keep these checks separate from judging comfort on a headset.

## Left before it becomes the default

1. The owner's [headset check](../IMPLEMENTATION_STATUS.md#phase-10-headset-playtest), including frame time. In emulated VR the desk page draws about 125 calls and 400,000 triangles for both eyes together. No Quest has measured it.
2. An owner decision to switch, after which the `?desk` flag and the old home page can be reviewed.

The in-flight intercom is separate work.

# Two desks: build plan

[ADR 98](adr/98-two-desks.md) has the decisions. The desk has been the default in VR since 31 December. Every part is done except the frame time in part 7, and [the guide](dispatch-handoff.md) describes the result.

## Parts

| Part | Who | Needs | Done when |
| --- | --- | --- | --- |
| 1. Room server and session | Codex | – | Node tests cover every rule in [Protocol 46](#protocol-46) |
| 2. Desk rules, no drawing | Codex, same session | 1, and the state type from the architect | Node tests cover the radio, readiness, suggestions and buying |
| 3. Hands: grab, place, turn, push, crank, and the turning desk | Claude | – | Gesture tests show a hit, a miss, the held state and the release for each |
| 4. The room and its objects | Claude | 3 | Matches the approved pictures from the seat, within the draw budget |
| 5. Joining it up: the second player, ghosts, engine start | Claude | 1, 2, 4 | Two emulated headsets host, join, agree, launch and close |
| 6. Two emulated headsets in `tests/desk-gestures.ts`, in place of the browser scenarios `dispatch` and `dispatch-vr` | Claude, since part 3's helpers were there | 5 | Both players launch, and the other browser scenarios still pass |
| 7. Review, headset frame time, release, notes | Claude, then the owner | 6 | Live, headset check written |

Parts 1 and 3 run at the same time in separate worktrees. Codex runs one task at a time. The architect reviews and merges each part before the next one starts.

## Protocol 46

`open-game` and the unlisted room are gone since protocol 47 ([ADR 103](adr/103-rooms-are-for-two.md)).

Client messages:

- `{ type: 'open-game'; open: boolean }`: the host lists or unlists their room, in the briefing only. Opening gives the room a channel. Closing removes the channel and sends any guest away.
- `{ type: 'desk'; figure: DeskFigure }`: a VR player at their desk, about ten times a second.
- `ready` from the host now counts. Browser hosts never send it and still use `launch`.

```ts
/** A VR player at their dispatch desk. The pose is relative to their own seat, facing the window. */
interface DeskFigure { pose: CrewPose; /** The desk's angle, whole degrees. */ turn: number; /** The toy aircraft in their hand. */ held?: Archetype }
```

Server messages:

- `GameListing.channel: string` and `Snapshot.channel?: string`: five digits, unique among open rooms, present only while the room is listed.
- `Snapshot.starting?: true`: everyone is ready, including the host, and the launch is two seconds away or less.
- `Snapshot.desks?: Record<string, DeskFigure>`: by player id, in a briefing with two players. A figure expires like a crew pose.
- `left` gains `closed?: true` for a guest whose host closed the game.

A lone player in an unlisted room may watch the directory and use `join-game`. Joining moves them out, and their abandoned room is deleted at once.

## Looks and sizes

The mock-ups are scratch code in `~/wt/desk-rethink` (`study2.ts` to `study6.ts`) and are not for merging. The approved pictures are in its `page-decision` folder.

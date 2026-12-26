# Dispatch desk integration checkpoint

The game loads this increment with `?desk` or `?practice&desk`. The existing lobby stays the default during verification. The desk runs in the game's world, using the same player rig, live session, aircraft and mission catalog. The Menu tab opens the full lobby. Desktop keys 1, 2 and 3 face the flight slips, map and starter. Drag the background to look around. A controller trigger uses the same targets. Hand tracking falls back to the existing panel.

Start in [Dispatch](../src/client/lobby/dispatch/dispatch.ts). [The model](../src/client/lobby/dispatch/model.ts) holds the draft, unlocks and seat state. Game integration is in [FlightGame](../src/client/game.ts). Look for overlap there when merging the islands worktree. No protocol changes.

## Next checks

1. Run the project typecheck, Node tests, build and preview per AGENTS.md. Open `/?practice&desk` on the preview. Verify hosting via the left slip, dragging the Kestrel to Crew training, then joining via a second browser. Check guest readiness, host launch, cockpit visibility, return to briefing and disconnect. Add browser coverage for the new path.
2. Check the desk in an active [XR session](https://iwsdk.dev/guides/02-testing-experience.html), the browser's headset view. Verify aiming, release and recentering. Measure frame cost and reduce geometry and draw calls before making this the default.
3. Improve the physical directory, guest suggestions, seat selection, feedback for locked choices and the mission-specific geography. The directory, full briefing, settings, shop and seat details currently use the existing pages. The relief is illustrative. The in-flight intercom remains separate work.
4. Run the five browser regressions. Verify remote main before pushing and verify Pages per AGENTS.md. Keep the opt-in until verified.


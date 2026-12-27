# Testing reach and gestures

Run these from the repository root with the [browser dependencies](development.md#browser-tests-on-wsl) installed. Close any IWSDK dev session in this checkout first. The gesture test uses its own local server on port 8218, Chromium and an in-memory room. It needs no USB device, profile or production connection.

```bash
npm run typecheck
npm run test:gestures
# Optional reach check and runtime screenshots
REACH_CM=65 SHOTS=.tmp/gestures npm run test:gestures
```

The test enters an immersive session (XR) on a Quest 3 simulated by [IWER, IWSDK's browser emulator](https://iwsdk.dev/guides/02-testing-experience.html). It checks the session status, waits for seated calibration, then drives the same input devices the game reads. Set `FLIGHT_DEV_PORT` to use a different port. `SHOTS` saves the carried aircraft, hovering fingertip and deflected stick.

## What to test

The [controller's pointing ray](https://iwsdk.dev/concepts/xr-input/) is the line it aims along. The grip is the point the hand holds. They have different origins. A tracked hand also has individual finger joints. Use the input the game actually reads.

| Target from `xr list-targets` | Input and expected result |
| --- | --- |
| `ray/bay-1` to `ray/sign-1` | Point, hold trigger, turn, release. Check `carried/bulwark` moves during the drag. A miss cancels. A drop changes both briefing choices once. |
| `touch/launch` | With hand tracking, the desk opens the full menu. Approach the tile with the index tip from in front. A pinch in free space and a 10 mm hover leave the room in briefing. At 2 mm it launches once. |
| `trigger/assist` | Trigger with the controller grip 9 cm above the switch should miss. At 8 cm it should send one ASSIST request. |
| `grip/stick` | Squeezing 18 cm away and moving closer should miss. Squeeze 16 cm away, move right and forward, check the stick and the outgoing roll and pitch. Release to centre. |
| `grip/throttle` | Squeeze with the left hand, move 8 cm, release and move the hand back. The rendered lever and commanded power should stay where released. |

The desk currently starts a drag when the pointing direction changes by about 6.3° while the trigger is down. A straight translation alone doesn't start one. A drop tests the **ray's** distance to a sign's centre (under 13.5 cm), independent of where the miniature is drawn. The regression tries 15 cm and 12 cm. Update these expectations when the interaction design changes.

**Read the reach report separately from the hit test.** Distances use a fixed seated head and assumed shoulders 18 cm to either side and 20 cm below the eyes. `REACH_CM` checks the tested fingertip, switch and lever centres against the corresponding shoulder. It leaves ray targets unrestricted. The dimensions are a repeatable comparison for layout changes. They do not model arm articulation, obstructions, tracking quality or individual comfort. Keep the [physical headset checks](../../IMPLEMENTATION_STATUS.md#phase-10-headset-playtest).

### Seated baseline, 27 December 2026

In the default practice layout the centre miniature was 53.8 cm from either shoulder. The centre sign was 110.3 cm away, and the two side signs were each 100.3 cm from the nearer shoulder. Replacing the ray with a direct drag would put all three destinations outside a 65 cm reach in this setup.

| Runtime screenshot | Measurement from the run |
| --- | --- |
| [Bulwark held over the range](../phase-10-evidence/gesture-carry.png) | The 12 cm beam offset still previews the mission. The miniature sits closer to the player than the sign. |
| [Left fingertip over Launch](../phase-10-evidence/gesture-hover.png) | 51.3 cm from the left shoulder to the tile centre. At 10 mm the tile is highlighted and the game is still in briefing. |
| [Bulwark pilot moving the stick](../phase-10-evidence/gesture-deflection.png) | 57.8 cm from right shoulder to centred stick. The left shoulder to ASSIST and throttle distances were 56.1 and 54.0 cm. |

## Drive a hand interactively

Start the managed browser in a terminal. This example starts headless on WSL. Use the existing mode if a managed session is already running.

```bash
IWSDK_GPU=swiftshader npx @iwsdk/cli dev up --ai-mode agent --foreground
```

In another terminal run `npx @iwsdk/cli dev status`. Wait for `browserCommandReady: true`. From the home page, try opening Settings.

```bash
npx @iwsdk/cli browser interact --input-json '{"steps":[{"action":"click","locator":{"role":"button","name":"Enter VR"}}]}'
npx @iwsdk/cli xr status
npx @iwsdk/cli xr set-input-mode --input-json '{"mode":"hand"}'
npx @iwsdk/cli xr list-targets
npx @iwsdk/cli xr run-sequence --input-json '{"device":"hand-left","body":"fixed","gaze":"fixed","steps":[{"target":"touch/settings","press":{"depth":0.008,"hold":0.18}}]}'
npx @iwsdk/cli xr list-targets
npx @iwsdk/cli browser screenshot
npx @iwsdk/cli xr exit
```

Confirm the session is active, visible and emulated, with `hand-tracking` enabled. After the press look for `touch/recenter` and `touch/back` in the new list and Settings in the runtime screenshot. A completed sequence only confirms the motion. Stop the server you started with Ctrl+C. On a Windows-mounted checkout, restart after edits if reload still shows the old code.

### Try a controller grab

In a fresh session, launch a local game as pilot, open Diagnostics and enter VR. Check `xr status` first. With the default head at (0, 1.6, 0) and the stick on the right, the following moves the controller near the stick, squeezes, moves 9 cm right and releases. Check roll increases and then returns to zero. For a different seat, get the current `grip/stick` point from `xr list-targets`. Use the automated test for precise distances because `set-transform` places the ray origin.

```bash
npx @iwsdk/cli xr set-input-mode --input-json '{"mode":"controller"}'
npx @iwsdk/cli xr list-targets
npx @iwsdk/cli xr set-transform --input-json '{"device":"controller-right","position":{"x":0.25,"y":1.18,"z":-0.53}}'
npx @iwsdk/cli xr set-gamepad-state --input-json '{"device":"controller-right","buttons":[{"index":1,"value":1}]}'
npx @iwsdk/cli xr animate-to --input-json '{"device":"controller-right","position":{"x":0.34,"y":1.18,"z":-0.53},"duration":0.4}'
npx @iwsdk/cli browser screenshot
npx @iwsdk/cli xr set-gamepad-state --input-json '{"device":"controller-right","buttons":[{"index":1,"value":0}]}'
```

For a desk drag, use `xr look-at` with the position of a `ray/bay-*` target, hold button 0 (trigger), aim at a sign, check the `carried/` entry and release button 0. Verify the briefing changes. The automated scenario starts on `?practice&desk` for this purpose.

## Add a case

1. Find the target again after changing seat, menu, handedness or recentering. Positions are in metres from the XR origin, +X right, +Y up, −Z forward. For a new part, register a reader with [`gestureTargets`](../../src/client/gesture-targets.ts) inside an `import.meta.env.DEV` guard. Supply the actual control object or its local hit point. For a touch surface also supply its outward normal.
2. Use [`tests/xr.ts`](../../tests/xr.ts) in [the scenario](../../tests/gestures.ts). `xr.grip` compensates for the controller profile's offset and checks the delivered WebXR pose to 1 mm. `xr.hand` runs hand sequences without stepping or leaning toward unreachable targets. Use `anchor: 'index-tip'` for touch and `anchor: 'grasp'` with `pinch` for a pinch. Use `xr.button` for a controller squeeze or trigger.
3. Check a miss, contact, movement while held, and release. Observe fresh commands, server snapshots or changes to the rendered parts. Record which hand, the distances and the result. For a visual claim keep a runtime screenshot.

## Why other tests can pass

The model tests call actions directly. The built-game `dispatch-vr` regression turns a controller ray from a fixed position. The SDK normally discovers its own interaction components, while this game tests canvas rectangles, ray boxes and grip distances itself. The [development adapter](../adr/94-gesture-testing.md) makes these positions available on demand. Production does not request hand tracking, and the cockpit rejects estimated grip poses outside the development emulator. The gesture test exercises the existing fallback and controls without enabling bare-hand desk grabs or changing headset permissions.

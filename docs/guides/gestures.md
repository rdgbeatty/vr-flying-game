# Testing reach and gestures

**No physical headset is required.** Both the automated test and the interactive examples below run in Chromium. Leave the Quest switched off. They need no USB, ADB, headset pairing or credentials. The separate [Quest GPU probe](quest-probe.md) measures hardware performance.

## Agent quick start

From the repository root, use [Node 22.12+ on the 22 line and npm 11](../../README.md#run-locally-on-desktop). On a fresh Linux or WSL checkout, install the dependencies and browser once in the same environment that will run the test. Agent shells often skip the nvm setup in `.bashrc`, so select the version in `.nvmrc` first. Repeat that line in each new shell.

```bash
source ~/.nvm/nvm.sh && nvm use
ONNXRUNTIME_NODE_INSTALL_CUDA=skip npm ci
npx playwright install chromium
```

For the automated run, use a checkout with no other IWSDK dev session running. The runner starts and stops its own IWSDK server on loopback port 8218, in-memory room and headless Chromium with software rendering. Skip the build, preview server and managed browser setup. If your environment sets `VITE_FLIGHT_SOCKET_URL`, prefix the test command with `VITE_FLIGHT_SOCKET_URL=` to keep the room local.

```bash
npm run typecheck
npm run test:gestures
# Alternative with a reach limit and runtime screenshots
REACH_CM=65 SHOTS=.tmp/gestures npm run test:gestures
# The pilot's stick with 50% expo saved
EXPO=0.5 npm run test:gestures
# The Bulwark gunner's fittings
REACH_CM=65 SHOTS=.tmp/gunner npm run test:gestures:gunner
```

The test enters an immersive session (XR) on a Quest 3 simulated by [IWER, IWSDK's browser emulator](https://iwsdk.dev/guides/02-testing-experience.html). It checks the session status, waits for seated calibration, then drives the same input devices the game reads. Set `FLIGHT_DEV_PORT` to use a different port. `SHOTS` saves the carried aircraft, hovering fingertip and deflected stick.

A passing run exits with code 0 and prints `Desk passed`, `Hand tracking passed` and `Cockpit passed`. The screenshots are `carry.png`, `hover.png` and `deflection.png`. Use different directories for before and after runs. Allow about 90 seconds on WSL. Run this suite explicitly. Neither `npm test` nor `npm run test:browser` runs it.

## What to test

The [controller's pointing ray](https://iwsdk.dev/concepts/xr-input/) is the line it aims along. The grip is the point the hand holds. They have different origins. A tracked hand also has individual finger joints. Use the input the game actually reads.

| Target from `xr list-targets` | Input and expected result |
| --- | --- |
| `ray/bay-1` to `ray/sign-1` | Point, hold trigger, turn, release. Check `carried/bulwark` moves during the drag. A miss cancels. A drop changes both briefing choices once. |
| `touch/launch` | With hand tracking, the desk opens the full menu. Approach the tile with the index tip from in front. A pinch in free space and a 10 mm hover leave the room in briefing. At 2 mm it launches once. |
| `trigger/assist` | Trigger with the controller grip 9 cm above the switch should miss. At 8 cm it should send one ASSIST request. |
| `grip/stick` | Squeezing 18 cm away and moving closer should miss. Squeeze 16 cm away, move right and back, check the stick and the outgoing roll and pitch. Release to centre. |
| `grip/throttle` | Squeeze with the left hand, move 8 cm, release and move the hand back. The rendered lever and commanded power should stay where released. |

The desk currently starts a drag when the pointing direction changes by about 6.3° while the trigger is down. A straight translation alone doesn't start one. A drop tests the **ray's** distance to a sign's centre (under 13.5 cm), independent of where the miniature is drawn. The regression tries 15 cm and 12 cm. Update these expectations when the interaction design changes.

**Read the reach report separately from the hit test.** Distances use a fixed seated head and assumed shoulders 18 cm to either side and 20 cm below the eyes. `REACH_CM` checks the tested fingertip, switch and lever centres against the corresponding shoulder. It leaves ray targets unrestricted. The dimensions are a repeatable comparison for layout changes. They do not model arm articulation, obstructions, tracking quality or individual comfort. Keep the [physical headset checks](../../IMPLEMENTATION_STATUS.md#phase-10-headset-playtest).

### What is not covered yet

The first suite covers the desk, the Launch tile and the Bulwark pilot's stick, throttle and ASSIST switch. The second covers the Bulwark gunner's yoke, laser scope, Seeker and glide bomb station, and the third the Kestrel's and the Portside's gunners. The Lantern's ball, the other pilots' seats and flying a helicopter are untested here.

### Seated baseline, 27 December 2026

In the default practice layout the centre miniature was 53.8 cm from either shoulder. The centre sign was 110.3 cm away, and the two side signs were each 100.3 cm from the nearer shoulder. Replacing the ray with a direct drag would put all three destinations outside a 65 cm reach in this setup.

| Runtime screenshot | Measurement from the run |
| --- | --- |
| [Bulwark held over the range](../phase-10-evidence/gesture-carry.png) | The 12 cm beam offset still previews the mission. The miniature sits closer to the player than the sign. |
| [Left fingertip over Launch](../phase-10-evidence/gesture-hover.png) | 51.3 cm from the left shoulder to the tile centre. At 10 mm the tile is highlighted and the game is still in briefing. |
| [Bulwark pilot moving the stick](../phase-10-evidence/gesture-deflection.png) | 57.8 cm from right shoulder to centred stick. The left shoulder to ASSIST and throttle distances were 56.1 and 54.0 cm. |

## The Bulwark gunner's suite

[`tests/gunner-gestures.ts`](../../tests/gunner-gestures.ts) plays six solo games, three at a time, each in its own browser, with the aircraft held still over the range. Allow about four minutes. `CASES=hands,bomb` plays only those. Don't run it beside another gesture suite, because a checkout can host only one IWSDK server.

| Case | What it answers |
| --- | --- |
| `hands` | How far each control is from the shoulder that uses it. Which control a hand catches 8 cm out from a handle on six sides. Whether a squeeze misses at 10.5 cm and catches at 9.5 cm. |
| `buttons` | Whether a finger at the Seeker's FIRE or DROP LOCK, or the bomb's FIRE, presses that one and not its neighbour, with either hand. |
| `swap` | Whether a Seeker's lock holds while the guns turn away and fire, DROP LOCK and FIRE, a Seeker and a bomb with everything open, whether the scope and the Seeker put each other away, and whether the zoom keys answer. Then the same reach with **Stick on left**. |
| `bomb` | A small pull that springs back, the headpiece and the sill moving together from either handle, putting them away, FIRE, one launch for one press straight along the nose, steering by the picture, and turning and firing the turret with the other hand in flight. |
| `visor` | Pulling the headpiece to the face, the reach of the controls in the bomb, launching and steering from there, and coming back by the SEAT handle in flight with the stick still in hand. |
| `again` | Coming out by a push, leaning in and back, launching from inside, and coming back when the bomb bursts. |

`near/right/station-handle` and `held/right/station-handle` in the target list name what a hand would take or press where it is, and what it holds. Use them to find out which of two close controls wins. [The measurements](../adr/85-gunner-stations.md#what-the-emulator-measured) are in ADR 85.

`xr.twist()` turns a hand about the way it points, and `xr.press()` presses A or X. The bomb lands after 20 seconds at most, and a screenshot takes the page a moment, so level the bomb off before a long check and wait for a lock again after a picture.

To add a gunner case, start from `board()` in [`tests/gunner-seat.ts`](../../tests/gunner-seat.ts) and pass the case to `run()`. `SHOT_SCALE=1` makes the screenshots sharp enough to read. The emulator draws its own controllers over them, which the game does not.

## The Kestrel's and the Portside's suite

`npm run test:gestures:cabins` runs [`tests/cabin-gestures.ts`](../../tests/cabin-gestures.ts), nine solo games in the same way. Allow about three and a half minutes.

| Case | What it answers |
| --- | --- |
| `scope`, `screen` | How far the controls of the Kestrel's scope and the Portside's screen are, whether a handle misses at 10.5 cm and catches at 9.5 cm, a small pull that springs back, and putting them away. The Kestrel's handle may not move to a side as it rises. |
| `beam`, `ball` | Steering the beam and launching with one hand while the other fires the guns. |
| `seeker` | The Seeker shutting the scope, a lock that holds while the guns turn away and fire, FIRE and DROP LOCK. |
| `gun` | Swinging the window gun with one hand and with two, and that nothing jumps as a hand joins or lets go. |
| `cannon` | A short pull that does nothing, loading, one shell from a trigger while the guns stay quiet, no change from A, and the guns again. |
| `kestrelLeft`, `portsideLeft` | The same reach and the same hauls with **Stick on left**. |

Don't edit anything under `src` while a suite plays. The page reloads and the case fails.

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

Reload to get a fresh session, then start a game as pilot of the Trainer and enter VR.

```bash
npx @iwsdk/cli browser reload
npx @iwsdk/cli browser interact --input-json '{"steps":[{"action":"click","locator":{"role":"button","name":"Start game"}}]}'
npx @iwsdk/cli browser interact --input-json '{"steps":[{"action":"click","locator":{"role":"button","name":"Launch"}}]}'
npx @iwsdk/cli browser interact --input-json '{"steps":[{"action":"click","locator":{"role":"button","name":"Enter VR"}}]}'
npx @iwsdk/cli xr status
```

If a click cannot find its button, the page is still loading. Check `browser snapshot` and try again. With the default head at (0, 1.6, 0) and the stick on the right, the following moves the controller near the stick, squeezes, moves 9 cm right and releases. For a different seat, get the current `grip/stick` point from `xr list-targets`. Use the automated test for precise distances because `set-transform` places the ray origin.

```bash
npx @iwsdk/cli xr set-input-mode --input-json '{"mode":"controller"}'
npx @iwsdk/cli xr list-targets
npx @iwsdk/cli xr set-transform --input-json '{"device":"controller-right","position":{"x":0.25,"y":1.18,"z":-0.53}}'
npx @iwsdk/cli xr set-gamepad-state --input-json '{"device":"controller-right","buttons":[{"index":1,"value":1}]}'
npx @iwsdk/cli xr animate-to --input-json '{"device":"controller-right","position":{"x":0.34,"y":1.18,"z":-0.53},"duration":0.4}'
npx @iwsdk/cli xr list-targets
npx @iwsdk/cli browser screenshot
npx @iwsdk/cli xr set-gamepad-state --input-json '{"device":"controller-right","buttons":[{"index":1,"value":0}]}'
npx @iwsdk/cli xr list-targets
```

`grip/stick` should move from x 0.25 to about 0.305 while held and return to 0.25 after release. The attitude indicator in the screenshot should show a bank. The desktop **Diagnostics** numbers do not appear in VR screenshots, so use the automated test to check commanded roll and pitch. The aircraft keeps flying between commands. Reload if it crashes.

### Try a desk drag

The desk only loads with `?desk` in the URL, and `browser interact` cannot open a URL. Stop the server and start it again with `--allow-browser-automation`.

```bash
IWSDK_GPU=swiftshader npx @iwsdk/cli dev up --ai-mode agent --foreground --allow-browser-automation
```

Save this as `.tmp/open-desk.mjs`. Git ignores that directory, and the script must be inside the checkout.

```js
export default async ({ frame }) => {
  await frame.goto(new URL('/?practice&desk', frame.url()).href);
  await frame.locator('#lobby.dispatch').waitFor();
};
```

Run it with `npx @iwsdk/cli browser run .tmp/open-desk.mjs`, then click Enter VR as above. The controller only needs to turn. Take each position from `xr list-targets`.

1. Put `controller-right` at (0.14, 1.4, -0.1) with `xr set-transform`.
2. Use `xr look-at` on `ray/slip-0`, then press and release button 0 (trigger) to host a game.
3. Look at `ray/bay-1` and press button 0. Look at `ray/brief` and check that `carried/bulwark` is listed.
4. Look at `ray/sign-1`. Check that `carried/bulwark` has moved, then release button 0.
5. Check that `carried/bulwark` is gone. A screenshot should show the Bulwark on the ramp and **Free play range** selected in red.

## Add a case

Start in [`exercise()` in tests/gestures.ts](../../tests/gestures.ts). It runs one continuous trip from the practice desk to the Bulwark pilot seat. Insert desk checks before `xr.mode('hand')`, menu checks before pressing Launch, and cockpit checks after `fresh` is defined. Restore any menu, hand, held button or setting the next check depends on. Use a fresh page and a separate setup for a different starting seat or mission.

### Example — press Mission and return

Insert this block immediately before `const launch = await xr.target('touch/launch')`. It checks that the game shows the place picker, that Done returns to the briefing, and that navigation leaves the plan alone.

```ts
const plansBefore = count('plan');
await xr.hand('left', [{ target: 'touch/mission', press: { depth: .008, hold: .18 } }]);
await xr.target('touch/place-islands');
await xr.hand('left', [{ target: 'touch/done', press: { depth: .008, hold: .18 } }]);
await xr.target('touch/launch');
assert.equal(count('plan'), plansBefore);
```

Run typecheck and the gesture suite again. A successful input command tells you the emulator moved. The target lookups and message count are what verify the game responded.

### Choose the input and evidence

| Helper | How to use it |
| --- | --- |
| `xr.list()`, `xr.target(name)` | List live positions or get one by name. A missing target reports the available names. Query again after recentering or changing menu, seat or handedness. |
| `xr.aim(side, point)`, `xr.button(side, 'trigger', down)` | Turn the beam. Aim before pressing, keep the trigger down through the move, then release. Check `carried/` movement and the server's plan. |
| `xr.grip(side, point)`, `xr.button(side, 'squeeze', down)` | Move the controller grip. The helper compensates for the ray offset and checks the delivered pose to 1 mm. Start with the button released. Test a fresh squeeze just outside and just inside the grab radius. |
| `xr.hand(side, steps)`, `xr.pose(side, 'index-tip')` | Use `press` for a complete poke. To test a boundary use `anchor: 'index-tip'` with `offset: { normal: gap }`. Use `anchor: 'grasp'` with `pinch` for a pinch. Head and body stay fixed. |
| `reach(name, point, side)` | Include a direct control in the optional reach check. Omitting the side only prints distances. |
| `fresh()`, and `count(type)`, `latest`, `wait(label, predicate)` from [`trace(page)`](../../tests/gesture-run.ts) | Read a new pilot command, count outgoing requests, inspect the latest server snapshot, or wait for a response. Record a count before a gesture and check its change to catch double activations. |

The [driver](../../tests/xr.ts) uses metres from the XR origin. Positive X points right, positive Y up and negative Z forward. Use `offset(point, dx, dy, dz)` for a displacement. Use a panel's normal for distance from a tilted surface. The [menu](../../src/client/immersive-menu.ts) arms a fingertip in front of the tile, over 25 mm and under 300 mm away. Start at 60 mm, stop short at 10 mm, press to 2 mm, withdraw past 25 mm and try again. Holding contact should produce only one press.

For a grab, check what happens when squeezing outside and moving inside, then release and grab again inside. Measure the rendered part **while held**, then move the released hand away. Check whether the part returns or stays in place as designed. The [cockpit input code](../../src/client/input.ts) defines each radius. Check both the command and the visible part so an animation alone cannot pass the test.

### Make a new control discoverable

Register a reader once when constructing the view. For a handle whose origin is the grip centre, follow [the cockpit](../../src/client/cockpit.ts).

```ts
import { gestureTargets } from './gesture-targets.ts'; // from src/client/

// Inside the constructor, after creating the handle
if (import.meta.env.DEV) gestureTargets(handle, add => add('grip/example'));
```

Use a unique name, the actual rendered node and its local hit point. For an offset touch surface pass `add('touch/example', localPoint, outwardNormal)`. The [resolver](../../src/client/gesture-targets.ts) visits visible nodes and transforms local points and directions on demand. Skip disabled controls in the reader. The [desk](../../src/client/lobby/dispatch/targets.ts) and menu already expose their hit boxes and actionable tiles. Registration only lets agents locate a part. The game's input code still determines what happens.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| `bad option: --experimental-strip-types` | The shell is using the system Node. Run `source ~/.nvm/nvm.sh && nvm use` in the same command as the npm script. |
| Chromium missing, shared library error or WebGL failure | Install Chromium in the same OS as Node and follow [the WSL notes](development.md#browser-tests-on-wsl). The automated runner already uses SwiftShader. |
| Busy port or blocked socket | Set `FLIGHT_DEV_PORT=8219` for a port conflict. A sandbox denying local sockets needs permission to start the loopback test server. Connecting a headset won't help. |
| Empty target list or hand is not live | For the managed CLI, check `dev status` and `xr status` in that order. Enter VR through the game and select hand mode. Confirm the correct screen and visible session. The automated runner checks its own session directly. |
| Desk disappears after switching to hands | Expected today. The fallback opens the full menu. Test the desk with controllers and the tiles with fingertips. |
| Button or touch ignored | Release first, let XR frames pass, then approach again. Use `await xr.frames()` for frame sampling and `wait` for server responses. A pinch and a poke use different inputs. |
| Aircraft reset or unexpected power change | `fresh()` checks the aircraft generation. The range starts low. A sustained forward stick push can crash the plane and restore starting power during the next test. Keep the climb in the existing case or isolate the maneuver. |
| Timeout or page closed | Run without other software-rendered tests competing for the CPU. The runner closes the page after 150 seconds. Inspect the last passing stage and the screenshots that were written. |

In the handoff record the command, input type and side, target name, miss and hit distances, behavior during movement and release, and any remaining headset checks. Include a runtime screenshot for visible changes.

## Why other tests can pass

The model tests call actions directly. The built-game `dispatch-vr` regression turns a controller ray from a fixed position. The SDK normally discovers its own interaction components, while this game tests canvas rectangles, ray boxes and grip distances itself. The [development adapter](../adr/94-gesture-testing.md) makes these positions available on demand. Production does not request hand tracking, and the cockpit rejects estimated grip poses outside the development emulator. The gesture test exercises the existing fallback and controls without enabling bare-hand desk grabs or changing headset permissions.

# Quest GPU test runbook

Use this to run a controlled GPU test on the owner's Quest over USB. The agent can launch new code, collect timings and repeat while the headset rests on a desk. The built-in test varies a shader in the Flight Sandbox lobby. For a game optimization, first check [what the test exercises](#testing-a-game-change).

## Agent quick start

1. **Check readiness.** If the owner says the headset is ready for this session, proceed. Otherwise share [Owner setup](#owner-setup). The Quest should be standalone and connected by USB, with casting off. For a [timed desk test](#timed-desk-tests) leave **Proximity Sensor** on and let the unworn Quest sleep. For manual sessions turn it off in Developer Hub. Read [Launch traps](#launch-traps) before the first launch.
2. **Use WSL from the repository root.** Use Linux Node 22.12+ on the 22 line and npm 11 with Windows Developer Hub. On a fresh checkout [install dependencies](../../README.md#run-locally-on-desktop) with `ONNXRUNTIME_NODE_INSTALL_CUDA=skip npm ci`. Leave port 8721 free. The runner handles IWSDK, serving, pairing, launching and logging. Skip the normal build, dev server, deployment and manual browser steps.
3. **Run the following in order.** With multiple devices use the [serial-specific commands](#usb-and-device-selection) instead. Stop at the first failure and use [Recovery](#recovery).

```sh
npm run typecheck &&
npm run quest:probe -- --check &&
npm run quest:probe -- --desk --desk-minutes 7
```

The check verifies device selection through Android Debug Bridge (ADB). Expect `One authorized Quest selected. No session launched.` The last command allows seven minutes for the roughly five-minute calibration. In the dark, with the owner's approval, add `--allow-3dof`. Omit all desk options for a manual session.

4. **Stay with the same process.** Budget about five minutes for a typical session. Allow extra time for a cold start. Poll the original terminal if it yields. A quiet two-minute measurement is normal. Handle browser permission prompts in a lit, tracked session with manual setup.
5. **Read the exact `Report:` file** and [verify the outcome](#read-the-report). For another iteration, edit the working tree and rerun the commands after cleanup. When finished, [restore the headset](#finish-and-restore).

## Timed desk tests

Use a stationary, **unworn** headset with its tracking cameras clear and room for ventilation. Keep it on the desk until the test is over. With USB debugging already authorized and the normal proximity sensor on, choose one command after the USB check.

**Choose the window.** When you know roughly how long the test will take, use that duration plus a margin. Count every wake, dialog, browser launch, warmup and measurement from the first wake onward. Server setup happens before the timer starts. Round up to whole minutes and allow extra time for slow launches. For an uncertain duration, use the rolling five-minute timer.

| Situation | Command |
| --- | --- |
| Short run, default five-minute fixed window | `npm run quest:probe -- --desk` |
| Expected five minutes plus two minutes of margin, in the dark | `npm run quest:probe -- --desk --desk-minutes 7 --allow-3dof` |
| Expected ten minutes plus two minutes of margin | `npm run quest:probe -- --desk --desk-minutes 12 --coast` |
| Uncertain duration, multiple launches | `npm run quest:probe -- --desk --desk-rolling --aircraft helicopter,bulwark` |

- **Fixed.** `--desk` defaults to five minutes. `--desk-minutes N` accepts whole minutes from 1 through 30. One timer covers all launches and never renews. After a crash the remaining window can be as long as the requested duration.
- **Rolling.** Use `--desk-rolling` instead of `--desk-minutes`. After two minutes, the next launch milestone or validated frame report refreshes the timer to five minutes. A stalled process cannot keep it alive. The Quest releases the override within five minutes of the last request even if the computer stops responding.
- **Both.** Keep `--desk` in the command. The 30-minute ceiling applies to the whole invocation, including rolling mode. The runner shortens the last refresh to fit. Split longer suites into separate runs and allow the headset to cool between them. The runner rejects a window too short for the scheduled warmups and measurements alone. You still need to budget launch time.

**Proximity.** The Quest normally sleeps after 15 seconds off the head. The runner checks for an unworn headset with normal sensing, verifies each timed override on the Quest and releases its override early at cleanup. If another tool changes proximity control, the runner stops on detecting the change and leaves the other override alone.

**Tracking.** [Meta describes two modes](https://www.meta.com/en-gb/help/quest/598701621088668/). With 6DoF the headset tracks both rotation and position. With 3DoF it tracks rotation alone. The Quest can report 3DoF while its **Finding position in room** dialog still has focus. The browser needs to start an [immersive XR session](https://iwsdk.dev/guides/02-testing-experience.html), drawing both eye views, before the probe can set a fixed camera. The system dialog comes first.

`--allow-3dof` requires `--desk`. On each wake, if the Quest reports darkness and that specific dialog, the runner checks the focused Guardian window and reads the English button label and its current bounds. It verifies the window again before tapping once. It waits for Guardian to confirm rotation-only mode and the dialog to close. A different prompt, missing confirmation or changed layout can stop the test. The runner leaves Travel Mode, tracking settings and boundary settings alone. **Room boundaries are unavailable while using 3DoF.** Keep the headset off your head. For a permission prompt, stop this run and grant access in a lit, tracked session. Before playing again, confirm normal tracking and boundaries in a lit room.

**Reports.** `deskMs` is the initial timeout, `deskLimitMs` the overall limit, `deskRolling` the mode flag and `deskRefreshesMs` the confirmed refresh durations in order. All durations are milliseconds. Check `runs[].tracking` for the launch mode and compare runs with matching modes. The same visibility, draw, frame and GPU checks apply. These tests measure rendering. They cannot validate physical tracking or how an interaction feels.

## What to expect

The runner copies the current source into a temporary app, starts IWSDK with `--no-open --native-xr-control`, pairs the Quest, and forwards `http://127.0.0.1:8721` over USB. Keep that origin fixed. The pairing token and test ID can change. Keep pairing URLs and device serials private.

For each [native launch](https://github.com/meta/immersive-web-sdk/blob/41fb5b628b7bac0a45e6115df04a5c1fd59d3b7e/packages/core/agent-guidance/claude/.claude/skills/iwsdk-native-xr-test/SKILL.md) it waits for a fresh physical page or tab generation and a visible [immersive XR session](https://iwsdk.dev/guides/02-testing-experience.html), where the browser renders both eye views. It sets a fixed headset pose. **Skip the managed-browser readiness check.** `browserCommandReady: false` is normal here. The runner checks the physical target's `commandReady` and `xr status` itself.

Expect `Starting a private IWSDK copy`, then `Launching`, `Warming up`, `Measuring visible frames` and a summary for each row. Each launch gets a new build ID and a six-second warmup.

| Launch | Shader iterations | Measurement | What it checks |
| --- | ---: | ---: | --- |
| A | 1 | 120 s | Continuous rendering off the owner's head |
| B | 32 | 20 s | A fresh, heavier shader reaches the Quest |
| A repeat | 1 | 20 s | GPU time returns near the first baseline |

## Read the report

Use the path printed by this invocation, including on failure. Reports are local, ignored files under `.iwsdk/diagnostics/`. A failed preflight can exit before creating one. Replace `REPORT_PATH` below with the full path after `Report:`.

```sh
node - "REPORT_PATH" <<'NODE'
const r = JSON.parse(require('node:fs').readFileSync(process.argv[2], 'utf8'))
const { smoke, completed, signal, cleanupErrors } = r
console.log({ smoke, completed, signal, cleanupErrors })
console.table(r.runs.map(({ build, iterations, summary }) => ({ build, iterations, ...summary })))
NODE
```

- **Physical run completed** means a `quest-probe-*.json` with `smoke: false`, `completed: true`, three distinct builds in order `1, 32, 1` and three summaries. Check `cleanupErrors` separately. It should be empty.
- **GPU calibration passed** when `signal` reads `App GPU time responded to the shader and returned near baseline`. Exit code zero alone only tells you the runner finished successfully.
- **Report back** with the file path, tested change, three `medianAppMs` values, `gpuSamples`, `callbackFps`, refresh rate, buffer size, median GPU clocks, power limits, signal and any cleanup issues. Label partial runs and inconclusive results explicitly.

Use `runs[].summary` for comparisons. It matches headset timestamps to measurement windows and excludes transitions. The [VrApi log](https://developers.meta.com/vr/documentation/native/android/ts-logcat-stats/) supplies application GPU milliseconds in `App=`. The raw `metrics` array also includes time outside the trials. FPS can stay capped while GPU cost changes substantially.

| Other result | Next action |
| --- | --- |
| `incomplete` | Use the terminal error and last completed trial to locate the interruption. Fix it and rerun all three. |
| `insufficient GPU samples` | Check `runtimeLines` and `gpuSamples`. A trial needs at least five positive `App` readings and at least one per two seconds on average. Zero lines suggests checking the ADB log stream. Lines with missing or zero `App` cannot establish GPU cost. |
| `inconclusive under changing or unknown device conditions` | Check matching refresh rate, buffer dimensions and median GPU MHz, and look for `powerLimited`. Let the device cool if needed and repeat under stable conditions. |
| `no clear reversible GPU response` | Check the two light medians. They must agree within the larger of 0.25 ms and 15% of their mean. Heavy must exceed both by more than that margin. Repeat before drawing a conclusion. |
| `emulation only` | This is a [headset-free check](#headset-free-check). Check `completed` and cleanup separately. |

## Recovery

### USB and device selection

WSL uses **Windows ADB** from Developer Hub. The runner searches for it automatically. If discovery fails or several devices are connected, use the path verified on this PC, adjusting it if Developer Hub moved.

```sh
export FLIGHT_ADB='/mnt/c/Program Files/Meta VR Developer Hub/resources/bin/adb.exe'
"$FLIGHT_ADB" devices -l
```

Look for a Quest model in state `device`. For `unauthorized` have the owner approve USB debugging. For no device, check the data cable and Developer Hub. If several devices appear, use the owner's intended Quest. Replace `QUEST_SERIAL` with its first-column value and keep the same selection for both commands.

```sh
serial='QUEST_SERIAL'
npm run typecheck &&
npm run quest:probe -- --check --serial "$serial" &&
npm run quest:probe -- --serial "$serial" --desk --desk-minutes 7
```

### Launch and measurement failures

| Symptom | Action |
| --- | --- |
| `cmd.exe` or `adb.exe` cannot run, or IWSDK reports `EPERM` on a local socket | Use a WSL shell with Windows interop and permission to run subprocesses, bind loopback and use local sockets. In a sandbox request the required execution permission for the failed command. |
| Port 8721 busy or ADB reverse fails | Check for a still-running probe. Wait for it or [clean up a known stale test](#finish-and-restore). The runner refuses to replace an existing mapping. |
| Slow first `Launching A` | IWSDK can take time to prepare modules on WSL. Startup has a 90 s budget and each native launch waits up to 150 s for visible VR. The runner retries read-only queries. Keep polling, without launching a second copy. |
| Blank headset, permission dialog or `No visible native session` | Check USB and Windows localhost access below. If the owner needs to clear a prompt, use a lit, tracked session with manual setup. Confirm cleanup before retrying. |
| Multiple new pages or wrong build/runtime | Close duplicate probe tabs, verify the selected Quest and start a fresh run. Avoid manually opening the paired URL or sending extra enter-VR commands. |
| Lost visibility, missing frames, changed refresh or buffer, or gap in heartbeats | Discard the interrupted comparison. A gap over three seconds between samples fails validation. On Quest check proximity, tracking, USB and foreground visibility. For `--smoke`, retry after cleanup with the host idle. A smoke failure alone says nothing about the USB connection. |

**If launch still fails**, while the server is running, check Windows can reach the WSL server with `curl.exe -sS -o NUL -w '%{http_code}\n' http://127.0.0.1:8721/` (expect 200). The USB route should show `tcp:8721 tcp:8721` in `"$FLIGHT_ADB" -s "$serial" reverse --list` using the values above.

The private server lives in `$TMPDIR/flight-quest-*/app` (normally `/tmp/flight-quest-*/app`). The repository's own IWSDK status may show stopped. If needed, identify the current probe directory and run `npx @iwsdk/cli dev status` and `npx @iwsdk/cli runtime targets --raw` **from its app directory**. Look for the selected physical Quest and a fresh, command-ready app page. During measurement `wc -l ../beats.jsonl` should increase roughly once a second and reset between trials.

### Launch traps

These were found on 25 and 26 December 2026 with Quest Browser 158 and a standalone WebXR page, outside this runner. The page used the same broadcast as `launch` in [device.ts](../../scripts/quest-probe/device.ts). The causes marked *likely* fit every attempt that day but were not isolated.

| What you see | Cause | What to do |
| --- | --- | --- |
| The page never loads and the log shows no metrics | The headset was asleep. `KEYCODE_WAKEUP` woke it for under 20 seconds. | Use `--desk` for a [timed desk test](#timed-desk-tests) or have the owner turn **Proximity Sensor** off in Developer Hub for a manual session. |
| The launch is accepted, but the server gets no connection, even for an ordinary tab | Quest Browser was stuck. Nothing showed in the headset. | Test the USB route first. If it works, [check the tabs and restart Quest Browser](#restart-quest-browser). |
| **Enter VR** is enabled but repeatedly fails on an awake headset | Quest Browser can report VR support while its VR runtime fails to start. | Check the page is in focus and there is no permission or boundary prompt. If the browser reports a runtime initialization failure, [restart Quest Browser](#restart-quest-browser). |
| The page loads and asks for VR at once, but VR never starts, and the log shows only one `START` of `WebVRActivity` where a good launch shows two | The "Finding position in room" dialog was still open. The headset dropped the request and told nobody. | Wait for the dialog to close and for `6DoF` or the [confirmed rotation-only mode](#timed-desk-tests) before launching. |
| The page loads, but VR never starts, with no dialog open | *Likely:* the headset calls itself idle 60 seconds after it wakes or is last moved (`dumpsys vrpowermanager` shows `Device idle state: Idle`). VR started 30 seconds after the last movement, and never after about 100 seconds. | The runner puts it to sleep and wakes it just before each launch, which restarts that minute. By hand, send `KEYCODE_SLEEP`, then `KEYCODE_WAKEUP`, and launch at once. |
| The launch is accepted and the USB route works, but even an ordinary tab fails to load | The Quest dialog (`GuardianDialogActivity`) covers the browser. The log says `3DoF`. | In a lit room, wait. On 26 December tracking returned by itself 20 to 75 seconds after waking. Other wakes repeated `VioInitialization: Skipping: Device is static`. The runner waits 45 seconds and retries up to twice. If that fails, move the headset for a few seconds before the next run. For `Images too dark`, add light or use [timed desk tests](#timed-desk-tests). Leave boundary settings alone. |
| The page loads, never asks for VR, and the browser log says `no navigation - no activation` right after `forceExitVR` | *Likely:* an old test tab still held the VR session, left over from a launch that the dialog blocked. | Close leftover test tabs before you launch again. Each test page now closes itself when its session ends, but one that never reached VR stays open. |
| `The page is not visible`, or timers run about once a second | Each browser restart reopens old windows. Only some can show at once, so the new one was hidden. | Close old test windows and tabs before you launch. |
| `The requested session requires user activation` | The page asked for VR before the browser offered it. | Wait for `sessiongranted` on `navigator.xr`, call `requestSession` in that handler, and only then build the scene. |
| An old test page starts, or takes the VR session | Every launch opens a tab. Restored tabs run again when the server is up. | Give each run an ID, and have the server answer old IDs with a page that only calls `window.close()`. |
| A second page opened from inside VR gets no session | Quest Browser did not pass the session on. | Measure every variant in one page and one session. Mirror the order to cancel drift. |

**Check the state before launching.** Expect `Awake`, `HEADSET_MOUNTED` and a recent `Not idle` line. These use the [ADB and serial variables](#usb-and-device-selection).

```sh
"$FLIGHT_ADB" -s "$serial" shell "dumpsys power | grep mWakefulness=; dumpsys vrpowermanager | grep -E '^ *State|setActivityMonitorState' | head -4"
```

**Test the USB route without the browser.** With the server and route up, this should print `HTTP/1.1 200 OK`.

```sh
"$FLIGHT_ADB" -s "$serial" shell "(printf 'GET / HTTP/1.0\r\n\r\n'; sleep 2) | toybox nc 127.0.0.1 8721 | head -1"
```

Four habits prevent most of the trouble:

- **Capture the game canvas.** A Quest `screencap` captured the owner's room through the passthrough cameras. Use the game's own canvas for screenshots. Ask before testing a new headset capture method and delete any picture that shows the room.
- **Launch once.** If it fails, find out why before launching again. Repeated launches left the owner with several browser windows full of test tabs.
- **Save metrics as they arrive**, and clean up on `SIGTERM`. A shell time limit killed one run, which lost its GPU readings and left the USB route open. The headset's own log had already rolled over.
- **Watch the heat.** Staying awake on the charger took the battery from 30 to 44 °C in about 30 minutes. Let the headset sleep between sessions.

A later run on 26 December followed these steps and worked on its first launch, about 80 seconds after the headset last moved.

That evening three attempts failed, two on the dialog and the leftover tab described above and one because the headset lay still and never found its position. The owner then moved the headset, and Quest Browser had been restarted. The next run measured three aircraft in three launches, and every test page closed itself. A later run measured its first aircraft after the owner moved the headset, then found no position after the sleep before the second. For several aircraft, someone may need to move it before each launch.

Compare GPU times only with their clock. In one run the headset raised its GPU from 456 to 640 MHz to hold 72 fps, so frame rate alone hid a scene that was too heavy.

### Restart Quest Browser

On 26 December 2026, Quest Browser 158 on a Quest 3 reported support for `immersive-vr` but rejected even a request with no optional features. The page saw `NotSupportedError`. The browser's DevTools log said “Something went wrong initializing the session in the runtime”. The headset was awake, the game had focus and no prompt appeared. Restarting just the browser restored VR on the same production build. We counted 151 visible frames at the dispatch desk and 217 in the normal lobby.

**When to restart without asking.** During an authorized headset check, agents may restart Quest Browser if every open tab in every window is Flight Sandbox. If any tab is unrelated or you cannot verify the full list, ask the owner first. A force-stop affects all windows.

1. Use the [selected Quest](#usb-and-device-selection). Check all browser tabs immediately before restarting. With Windows ADB, forward the browser's DevTools socket to a free local port. Inspect all `page` targets from `/json/list`, including background pages. Match the exact origin `https://flight.ryanbeatty.net` or a verified local Flight Sandbox server. Treat an empty, incomplete or prefiltered list as unverified.

   ```sh
   "$FLIGHT_ADB" -s "$serial" forward --no-rebind tcp:19282 localabstract:chrome_devtools_remote
   ```

   If the forward succeeded, check the counts below. For a local test, add the verified origin to `games`. Remove only the forward you created, even if the check fails.

   ```sh
   curl.exe --noproxy "*" -fsS http://127.0.0.1:19282/json/list | node -e '
     const pages = JSON.parse(require("node:fs").readFileSync(0, "utf8")).filter(t => t.type === "page");
     const games = new Set(["https://flight.ryanbeatty.net"]);
     const game = pages.filter(t => URL.canParse(t.url) && games.has(new URL(t.url).origin));
     console.log({ pages: pages.length, game: game.length, other: pages.length - game.length });
   '
   "$FLIGHT_ADB" -s "$serial" forward --remove tcp:19282
   ```

2. If all tabs are verified game tabs or the owner approved the restart, stop the browser. For a production check, reopen the affected URL using the broadcast below. Use `https://flight.ryanbeatty.net/` for the normal lobby. For a probe, let the old runner finish cleanup and use a fresh run to reopen the test instead of replaying a pairing URL.

   ```sh
   "$FLIGHT_ADB" -s "$serial" shell am force-stop com.oculus.browser
   ```

   ```sh
   "$FLIGHT_ADB" -s "$serial" shell am broadcast \
     -n com.oculus.vrshell/.ShellControlBroadcastReceiver \
     -a com.oculus.vrshell.intent.action.LAUNCH -d apk://com.oculus.browser \
     -e uri 'https://flight.ryanbeatty.net/?desk'
   ```

3. In the reopened game press **Enter VR** and confirm the session is visible and frames advance. For a probe, use the runner's native session and heartbeat checks. If startup still fails, collect the fresh browser error before another restart.

## Finish and restore

**Agent** — On success, error or Ctrl+C, let the runner finish. It attempts to exit the test session, stop the log reader, remove its USB route and stop its private server. Confirm `cleanupErrors: []` before the next run. If cleanup failed or the process was killed, address only resources belonging to that probe.

- With `--desk` the runner also releases its own override. After an interruption, allow the fixed window from the first wake or up to five minutes from the last rolling refresh, plus normal sleep time. Check the first lines of `"$FLIGHT_ADB" -s "$serial" shell dumpsys vrpowermanager`. Expect `Virtual proximity state: DISABLED` (override off), `MountWakeLock count: 0` and eventually `State: STANDBY`. If another tool owns an override, leave it alone. [Meta documents the two proximity broadcasts](https://developers.meta.com/vr/documentation/unity/meta-xr-operator/quest/). The duration in milliseconds comes from the installed Developer Hub and was verified on this Quest 3.
- **After a crash**, if the headset stays dark when picked up, press the power button briefly to wake it. On this Quest, automatic timeout alone left `ProxDonDetector` reporting `Enabled: false` in standby. One normal wake restored `Enabled: true` and the usual off-head sleep behavior. A completed run restored the listener immediately.
- For a surviving server, use the specific temporary app path printed in the cleanup error or verified above. In that directory run `npx @iwsdk/cli dev status`, then `npx @iwsdk/cli dev down` if running. Verify it stopped.
- For a leftover route, use the [ADB and serial variables](#usb-and-device-selection) and inspect `"$FLIGHT_ADB" -s "$serial" reverse --list`. Only if this test created the stale mapping, run `"$FLIGHT_ADB" -s "$serial" reverse --remove tcp:8721` and check the list again. Never remove all routes.
- Tell the owner when the last iteration is done and the USB connection is no longer needed.

**Owner** — Close leftover test tabs. If you manually turned **Proximity Sensor** off in Developer Hub, turn it back on before unplugging. Disconnect USB. In the phone app return to the same headset's **Headset Settings → Developer Mode** and switch it off. Restore MTP Notification if you changed it. The next play session uses the normal game URL.

## Headset-free check

For work on the harness or when the Quest is unavailable, use Playwright Chromium with [IWER](https://iwsdk.dev/guides/02-testing-experience.html), IWSDK's browser-based headset emulator. If needed run `npx playwright install chromium` and see [WSL browser dependencies](development.md#browser-tests-on-wsl).

```sh
npm run typecheck &&
node --experimental-strip-types --test tests/quest-probe.test.ts &&
npm run quest:probe -- --smoke
```

Expect three abbreviated measurements of at least two seconds each, `quest-smoke-*.json`, `completed: true`, `cleanupErrors: []` and `emulation only`. This checks changing code, frame reporting and shutdown. USB, native relaunch, off-head sleep and GPU timings require a real Quest.

## Testing a game change

Each invocation copies the current source, including uncommitted edits. Record the revision and local changes with each report. Edit the checkout between runs. The three launches within a run vary only the shader workload. Repeating the default probe will not exercise a mission or compare two revisions automatically.

- [run.ts](../../scripts/quest-probe/run.ts) defines the trial order, durations and `workload()`. [plugin.ts](../../scripts/quest-probe/plugin.ts) serves each new build and records its frame reports.
- [page.ts](../../scripts/quest-probe/page.ts) starts the game in the lobby and adds the shader pass. For a flight comparison, first arrange the same mission, flight path and view for both variants. Hold the synthetic shader cost constant or replace the pass and its draw check with the work under test.
- [device.ts](../../scripts/quest-probe/device.ts) handles USB and targeting. [measure.ts](../../scripts/quest-probe/measure.ts) validates samples and scores this specific calibration. Adapt the scoring and [tests](../../tests/quest-probe.test.ts) to the proposed comparison. Repeat matched trials before claiming an improvement.

## Owner setup

If Developer Hub is already installed and your account is set up, skip those installation steps. For each session, check Developer Mode, USB debugging and the proximity switch. The agent handles IWSDK.

1. In the [Meta developer dashboard](https://developers.meta.com/vr/manage/organizations/create/) create or join a developer organization and [verify your account](https://developers.meta.com/vr/manage/verify/) if needed. Meta requires an eligible adult account. Use the account paired with your Quest. [Meta's device setup](https://developers.meta.com/vr/documentation/native/android/mobile-device-setup/)
2. Power on the Quest. In the **Meta Horizon** phone app tap the headset icon, choose the connected headset, open **Headset Settings → Developer Mode** and switch it on.
3. Install [Meta VR Developer Hub for Windows](https://developers.meta.com/vr/downloads/package/meta-vr-developer-hub-for-windows/) on the PC. It includes Android Debug Bridge (ADB), the utility the PC uses to talk to the headset. Keep the headset running standalone. Connect it with a USB-C data cable. Approve the **USB debugging** prompt for this PC. A file-access prompt is separate. If the debugging prompt is missing, check **Settings → Developer → MTP Notification** and reconnect. Meta's device setup guide links the Windows ADB driver.
4. Keep casting off and USB connected. Set the Quest down with clear cameras and ventilation. For [timed desk tests](#timed-desk-tests) leave **Proximity Sensor** on and let it sleep. For manual sessions, select the Quest in [Developer Hub's Device Manager](https://developers.meta.com/vr/documentation/native/android/ts-mqdh-basic-usage/), temporarily turn **Proximity Sensor** off under **Device Actions** and keep the hub open.
5. Tell the agent the Quest is ready and which setup you chose. Use a lit room and manual setup for the first browser permission grant. Approve permissions yourself and set the headset down. Leave the headset off your head during measurements. The agent sets the test view.

No headset app, published URL, wireless debugging or game login is needed. When the agent confirms testing is complete, [restore the headset](#finish-and-restore).

## Quest 3 results

### Fixed and rolling timers, 27 December 2026

The Quest accepted a six-minute request and released it on early cleanup. With two 20-second requests eight seconds apart, it stayed mounted past the original deadline, kept one wake lock and released it 20 seconds after the second request. The rolling timer code then refreshed a five-minute override on progress after two minutes. Cleanup released the single wake lock, restored the physical sensor and left the headset in standby. These were timer checks without a browser launch. Automated tests with a simulated clock covered the 30-minute ceiling and shortened final refresh.

### Dark-room desk test, 27 December 2026

On a stationary Quest 3 with the lights off, the system logged `Images too dark` and kept the Guardian dialog in front for at least 70 seconds. Selecting **Continue without tracking** allowed a 20-second trial to render 1,440 visible frames. Sleeping and waking the headset brought the dialog back. With the controlling command already finished, the headset released a five-minute override after 300 seconds, including time across sleep and wake cycles.

The full `--desk --allow-3dof` calibration on Quest Browser 158 used one timer. All three launches reported 3DoF and visible native frames at 72 Hz, 1377 × 1443, with a median GPU clock of 456 MHz and no power limiting.

| Shader | Frames | Callback FPS | GPU samples | Median App GPU time |
| --- | ---: | ---: | ---: | ---: |
| Light | 8,701 | 71.9 | 120 | 1.895 ms |
| Heavy | 1,438 | 71.9 | 19 | 4.62 ms |
| Light repeat | 1,512 | 72.0 | 20 | 1.86 ms |

Cleanup released the override at 276 seconds. The headset slept 15 seconds later. At the next simulated mount, Guardian resumed and requested tracking. At unmount the system reported the rotation-only flag and both Guardian pause flags clear. The room remained dark, so reacquisition of a physical position was not tested. [Decision](../adr/93-quest-desk-tests.md)

### Lit-room calibration, 20 December 2026

On 20 December 2026, Quest Browser 158.0.0.43.14.1137530722 ran the probe over USB with Windows Developer Hub and IWSDK 1.1.0 in WSL. The owner approved the first successful immersive launch. Five subsequent launches entered VR without another reported prompt. Each launch changed the test ID in the URL. Restarting IWSDK for the second session also changed the pairing token. Keep the [origin](https://developer.mozilla.org/en-US/docs/Glossary/Origin) stable at `http://127.0.0.1:8721`. Changing the hostname, port or scheme changes the origin. The [duration of a grant](https://www.w3.org/TR/permissions/) depends on the browser. Persistence across headset reboots was not tested.

| Session | Workload | Seconds | Game frames | Callback FPS | GPU samples | Median App GPU time |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 1 | Light | 121 | 8,704 | 71.9 | 120 | 1.77 ms |
| 1 | Heavy | 21 | 1,511 | 72.0 | 20 | 4.56 ms |
| 1 | Light repeat | 20 | 1,440 | 72.0 | 19 | 1.77 ms |
| 2 | Light | 120 | 8,633 | 71.9 | 119 | 1.77 ms |
| 2 | Heavy | 20 | 1,440 | 72.0 | 19 | 4.58 ms |
| 2 | Light repeat | 20 | 1,441 | 72.0 | 19 | 1.77 ms |

All six launches reported 72 Hz and a 1377 × 1443 layer. Five of the 316 GPU readings were at 545 MHz. Restricting the comparison to 456 MHz left every median unchanged. The heavier shader added 2.79 and 2.81 ms even though callback FPS barely changed. These numbers measure a deliberate change to the lobby shader workload. Measuring an actual component in flight still requires a matched flight path and view.

## Hollow Coast flight tests

Follow the same owner setup, typecheck, USB check and cleanup steps above. Replace the calibration command with one of these. Run one at a time and inspect cleanup before starting another.

```sh
npm run quest:probe -- --coast
npm run quest:probe -- --detail
npm run quest:probe -- --gauges
```

All three commands replay a server-generated Hollow Coast free-flight snapshot without a network connection in the private copy. The Bulwark pilot is over Millbridge at (−330, 230, 1960) m with the nose pitched down 0.18 radians and the test headset pitched down 0.26 radians. There is no synthetic shader pass. The stationary map is marked dirty so that the usual in-view redraw and upload path runs at flight cadence. This measures steady rendering, excluding terrain loading, combat, network traffic and simulation.

- `--coast` launches twice, reversing the order. Foveation goes from 0 to 1. Near and far remove tiles by grid spacing (16–64 m and 128–256 m respectively), leaving open sea and scenery. The map can be absent or frozen. Instrument faces include the annunciator and glare shield. Woods and the entire local cockpit are separate tests. Hiding the cockpit still runs game logic and can reveal more terrain.
- `--detail` repeats three changes in opposite order in one launch, including the frozen map. Maneuver drives bank and altitude on the gauges alone. Coarse disables 16 and 32 m refinement, keeping ground coverage with 64 m cells. This changes visible quality.
- `--gauges` isolates bank, altitude, map redraws without uploads and both moving instruments with a frozen map. All other conditions keep the usual forced map redraw cadence.
- Each phase lasts 15 one-second heartbeats. Use `runs[].windows`, or call `flightWindows` from [measure.ts](../../scripts/quest-probe/measure.ts) with the beats, metrics and ordered mode names. Ignore the final completion marker. The first three seconds and the runtime reading crossing that boundary are excluded. Check completion, cleanup, visibility, refresh, buffer, layer foveation readback, uploads per second, power limits, GPU MHz and sample counts. Compare `stale` (sum of the runtime Stale counter) across equal numbers of runtime lines. Use `matchedMs` only across equal clocks with enough samples. Compare repeated changes against the spread of the full-scene controls. The combined launch summary mixes all conditions and cannot score a change.

[Quest 3 pilot-view results and graphs](../quest-evidence/README.md)

## Motion and display tests

Follow the [USB preflight](#agent-quick-start) above. Run the following independently or combine suite names with commas. Let each command finish and verify cleanup. Allow about 25 minutes for the complete set, including launch time.

```sh
npm run quest:probe -- --suite look
npm run quest:probe -- --suite displays
npm run quest:probe -- --suite motion,combat,scenery,terrain
npm run quest:probe -- --suite combined
npm run quest:probe -- --aircraft fortress,bomber,helicopter
npm run quest:probe -- --aircraft helicopter --trace
```

The runner uses two launches for displays in opposite orders. Each other suite reverses its changes within the same launch. Compare full-scene controls within a suite. The first three seconds after a change are excluded. For each report, verify both the command's completion and the actual counters. A completed launch alone doesn't establish an effect.

- **Look** measures the visual pass ([ADR 87](../adr/87-visual-pass.md)) over Millbridge in one launch of about four minutes. Moving-shadow draws the cockpit's shadow again every frame, as in a turn. Hard-shadow and no-shadow are the other two **Cockpit shadows** settings. No-woods hides the trees, and no-seat hides the cockpit, the cabin and the aircraft.
- **`--aircraft`** takes archetype names from [aircraft.ts](../../src/shared/aircraft.ts) and measures each from its pilot's seat, in a launch of its own. Use it alone, without a suite. Full, moving-shadow and no-seat hold still over Millbridge as in look. Combat plays the recorded approach to the Table bunkers in that aircraft, with its events and flak.
- **`--trace`** goes with `--aircraft` and finds what late frames have in common. It records every frame's time, and the pictures, shaders, sounds and battle events in it. Combat-map replays the same battle without sending the map. Combat-fly adds steady rolling and climbing to the instruments. Then run `node --experimental-strip-types scripts/quest-probe/late-frames.ts REPORT_PATH`. The battle is the same every time, so also compare the same moment in two windows.
- **Displays** varies altitude by ±30 m independently of the view. Needle skips the readout. Paint updates the canvas without requesting texture uploads. Upload resends the unchanged texture at each instrument update. Atlas selects three digits from a prepainted texture. Airspeed varies by ±22 m/s around 50 m/s. Half-map halves both canvas dimensions. Slow-map leaves the dimensions intact and limits refresh to 2 Hz.
- **Motion** keeps the plane fixed. Turn looks about 99° to one side and back every two seconds. Scan sweeps between ±96° every 2.4 seconds. The player rig rotates around the eye after the normal seat placement. The headset stays on the desk. A static map and maximum foveation are separate scan variants. Batched merges six instrument housings and rims by material. No-panel hides the pilot dashboard with its instruments.
- **Combat** plays back a prescribed 46 m/s approach to the Table bunkers. A real Room steps 30 times/s with gun bursts and anti-aircraft fire. The headset consumes the recorded states at 20 Hz. Full retains the same targets, damage and aircraft state but suppresses the event list and flak. Combat restores those effects. Compare turns and scans to combat facing forward. The static scan suppresses map refreshes. The foveated scan uses the normal map.
- **Scenery** moves the aircraft along open water, a wooded valley and the Slot canyon. Bare hides the trees. High repeats the valley at 1,100 m above sea level. Scenery overrides the rendered aircraft pose. It doesn't simulate flight dynamics. Terrain compares the same low routes with 550/900 m, 250/550 m and 0/0 m near refinement thresholds. The last option retains a 64 m near grid. The normal relief and hysteresis rules still apply.
- **Combined** compares both moving gauges with a three-digit atlas at a fixed view and while scanning. The camera stays at Millbridge. Delayed uses the map's pending-upload path to upload one frame after drawing. Frequent requests a 2D canvas with `willReadFrequently`. Both retain the original resolution and redraw cadence.

Export one or more completed physical reports in command order. This checks continuity and cleanup and prints one row per settled window.

```sh
node --experimental-strip-types scripts/quest-probe/export.ts REPORT_PATH [MORE_REPORTS...] > measurements.csv
```

In the CSV, uploads and redraws for the map are rates per second. Instrument uploads, changes, eye frames, gaps and crossings are totals over the window. The `events` counter counts incoming events before the control suppresses them. `moving` counts rendered frames with measured yaw speed above 90°/s. `gaps` counts intervals over 20 ms between render completions. `movingGaps` is their intersection. These intervals include browser scheduling. The headset's Stale counter is an independent measure. Compare Stale per runtime line. A gap can span more than one refresh.

`lost` and `found` are exits and entries of a fixed world point in the left eye projection. Use the Millbridge reference point in motion and combined, and the Table bunker site in combat. Ignore these columns for the other routes. These tests do not check occlusion, pilot attention, targeting lock or physical head tracking. Actual target identification requires a human playtest.

[Quest 3 motion and display results](../quest-evidence/follow-up.md)

## Production readouts, refresh rates and stalls

Use the same USB preflight as above. The displays and combined suites recreate the earlier canvas gauges in the disposable app as historical controls. The matrix suite uses the current game readouts and map.

```sh
npm run quest:probe -- --suite matrix
```

The matrix uses four launches. In order they request 72 Hz Balanced, 90 Hz Balanced, 90 Hz Full and 72 Hz Full. Check actual `hz`, `width` and `height` in each report. An unsupported request can fall back. Full in this suite's mode column means the steady Millbridge control, independent of the launch resolution. Both means changing altitude and airspeed. Each launch also includes gauge and canyon searches plus forward, quick look and search passes over the Table under fire. The replay switches between free flight and the attack. Exclude the first three seconds of each phase for comparisons and inspect those seconds separately for startup stalls.

The plates suite behind the older results held back the weapons plate's and the waypoint label's canvases. Neither is a canvas now ([ADR 92](../adr/92-less-work-each-frame.md)), so it is gone.

Use the CSV export above. `misses` counts render intervals longer than 1.5 refresh periods. `severe` counts intervals of at least 50 ms. For the worst interval in a window, `before`, `work` and `after` are milliseconds from the previous render completion until game update, inside game update, and from its end until the next render completion. The first part includes scheduling, the probe's snapshot injection and earlier engine work. These are wall times. They cannot by themselves identify a GPU stall or a garbage collection. That suite also recorded the largest delay between 10 ms timer callbacks, the longest browser long task if supported, and the slowest replay injection in the same heartbeat. Check adjacent heartbeats when a stall crosses a reporting boundary.

[Production results and per-window CSVs](../quest-evidence/release.md)

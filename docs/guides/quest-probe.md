# Quest GPU test runbook

Use this to run a controlled GPU test on the owner's Quest over USB. The agent can launch new code, collect timings and repeat while the headset rests on a desk. The built-in test varies a shader in the Flight Sandbox lobby. For a game optimization, first check [what the test exercises](#testing-a-game-change).

## Agent quick start

1. **Check readiness.** If the owner says the headset is ready for this session, proceed. Otherwise share [Owner setup](#owner-setup). The Quest should be awake, standalone and connected by USB, with casting off and **Proximity Sensor** temporarily off. The owner can leave it on the desk and stay nearby for a possible permission prompt.
2. **Use WSL from the repository root.** Use Linux Node 22.12+ on the 22 line and npm 11 with Windows Developer Hub. On a fresh checkout [install dependencies](../../README.md#run-locally-on-desktop) with `ONNXRUNTIME_NODE_INSTALL_CUDA=skip npm ci`. Leave port 8721 free. The runner handles IWSDK, serving, pairing, launching and logging. Skip the normal build, dev server, deployment and manual browser steps.
3. **Run the following in order.** With multiple devices use the [serial-specific commands](#usb-and-device-selection) instead. Stop at the first failure and use [Recovery](#recovery).

```sh
npm run typecheck &&
npm run quest:probe -- --check &&
npm run quest:probe
```

The check verifies device selection through Android Debug Bridge (ADB). Expect `One authorized Quest selected. No session launched.` The last command then starts the physical test.

4. **Stay with the same process.** Budget about five minutes for a typical session. Allow extra time for a cold start or permission prompt. Poll the original terminal if it yields. A quiet two-minute measurement is normal. If the owner sees a permission prompt, have them approve it and set the headset down **while the runner waits**.
5. **Read the exact `Report:` file** and [verify the outcome](#read-the-report). For another iteration, edit the working tree and rerun the commands after cleanup. When finished, [restore the headset](#finish-and-restore).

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
npm run quest:probe -- --serial "$serial"
```

### Launch and measurement failures

| Symptom | Action |
| --- | --- |
| `cmd.exe` or `adb.exe` cannot run, or IWSDK reports `EPERM` on a local socket | Use a WSL shell with Windows interop and permission to run subprocesses, bind loopback and use local sockets. In a sandbox request the required execution permission for the failed command. |
| Port 8721 busy or ADB reverse fails | Check for a still-running probe. Wait for it or [clean up a known stale test](#finish-and-restore). The runner refuses to replace an existing mapping. |
| Slow first `Launching A` | IWSDK can take time to prepare modules on WSL. Startup has a 90 s budget and each native launch waits up to 150 s for visible VR. The runner retries read-only queries. Keep polling, without launching a second copy. |
| Blank headset, permission dialog or `No visible native session` | While waiting, ask the owner to clear any boundary or VR permission prompt. Check USB and Windows localhost access below. Let the current attempt continue. On timeout, confirm cleanup before retrying. |
| Multiple new pages or wrong build/runtime | Close duplicate probe tabs, verify the selected Quest and start a fresh run. Avoid manually opening the paired URL or sending extra enter-VR commands. |
| Lost visibility, missing frames, changed refresh or buffer, or gap in heartbeats | Discard the interrupted comparison. A gap over three seconds between samples fails validation. On Quest check proximity, tracking, USB and foreground visibility. For `--smoke`, retry after cleanup with the host idle. A smoke failure alone says nothing about the USB connection. |

**If launch still fails**, while the server is running, check Windows can reach the WSL server with `curl.exe -sS -o NUL -w '%{http_code}\n' http://127.0.0.1:8721/` (expect 200). The USB route should show `tcp:8721 tcp:8721` in `"$FLIGHT_ADB" -s "$serial" reverse --list` using the values above.

The private server lives in `$TMPDIR/flight-quest-*/app` (normally `/tmp/flight-quest-*/app`). The repository's own IWSDK status may show stopped. If needed, identify the current probe directory and run `npx @iwsdk/cli dev status` and `npx @iwsdk/cli runtime targets --raw` **from its app directory**. Look for the selected physical Quest and a fresh, command-ready app page. During measurement `wc -l ../beats.jsonl` should increase roughly once a second and reset between trials.

## Finish and restore

**Agent** — On success, error or Ctrl+C, let the runner finish. It attempts to exit the test session, stop the log reader, remove its USB route and stop its private server. Confirm `cleanupErrors: []` before the next run. If cleanup failed or the process was killed, address only resources belonging to that probe.

- For a surviving server, use the specific temporary app path printed in the cleanup error or verified above. In that directory run `npx @iwsdk/cli dev status`, then `npx @iwsdk/cli dev down` if running. Verify it stopped.
- For a leftover route, use the [ADB and serial variables](#usb-and-device-selection) and inspect `"$FLIGHT_ADB" -s "$serial" reverse --list`. Only if this test created the stale mapping, run `"$FLIGHT_ADB" -s "$serial" reverse --remove tcp:8721` and check the list again. Never remove all routes.
- Tell the owner when the last iteration is done and the USB connection is no longer needed.

**Owner** — Close leftover test tabs. In Developer Hub turn **Proximity Sensor** back on before unplugging. Disconnect USB. In the phone app return to the same headset's **Headset Settings → Developer Mode** and switch it off. Restore MTP Notification if you changed it. The next play session uses the normal game URL.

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
4. In [Developer Hub's Device Manager](https://developers.meta.com/vr/documentation/native/android/ts-mqdh-basic-usage/) select the Quest. Under **Device Actions** temporarily turn **Proximity Sensor** off. Keep the hub open, casting off and the USB cable connected. Set the headset down in a lit space with clear tracking cameras and ventilation.
5. Tell the agent the Quest is ready. Stay nearby in case Quest Browser asks for immersive access. Approve permissions yourself, then put the headset back down. The runner will keep waiting while you do this. Leave the headset off your head during measurements. The agent sets the test view.

No headset app, published URL, wireless debugging or game login is needed. When the agent confirms testing is complete, [restore the headset](#finish-and-restore).

## Quest 3 results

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

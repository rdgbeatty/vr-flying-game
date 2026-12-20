# Can a Quest run unattended GPU tests?

This is a local feasibility check. It asks whether the headset keeps rendering off the owner's head, whether the PC can relaunch with changed shader code, and whether the runtime reports a corresponding change in application GPU time. It uses the Flight Sandbox lobby and a stationary shader pass. Save game optimization decisions for a controlled flight.

## Owner setup

1. In the [Meta developer dashboard](https://developers.meta.com/vr/manage/organizations/create/) create or join a developer organization and [verify your account](https://developers.meta.com/vr/manage/verify/) if needed. Meta requires an eligible adult account. Use the account paired with your Quest. [Meta's device setup](https://developers.meta.com/vr/documentation/native/android/mobile-device-setup/)
2. Power on the Quest. In the **Meta Horizon** phone app tap the headset icon, choose the connected headset, open **Headset Settings → Developer Mode** and switch it on.
3. Install [Meta VR Developer Hub for Windows](https://developers.meta.com/vr/downloads/package/meta-vr-developer-hub-for-windows/) on the PC. It includes Android Debug Bridge (ADB), the utility the PC uses to talk to the headset. Keep the headset running standalone. Connect it with a USB-C data cable. Approve the **USB debugging** prompt for this PC. A file-access prompt is separate. If the debugging prompt is missing, check **Settings → Developer → MTP Notification** and reconnect. Meta's device setup guide links the Windows ADB driver.
4. In [Developer Hub's Device Manager](https://developers.meta.com/vr/documentation/native/android/ts-mqdh-basic-usage/) select the Quest. Under **Device Actions** temporarily turn **Proximity Sensor** off. Keep the hub open, casting off and the USB cable connected. Set the headset down in a lit space with clear tracking cameras and ventilation.
5. Tell the agent the Quest is ready. Stay nearby in case Quest Browser asks for immersive access. Approve permissions yourself, then put the headset back down. If permission interrupts the first launch, stop that attempt and rerun. Leave the headset off your head during measurements. The agent controls the view and controllers.

The agent runs IWSDK from the existing project dependencies. No headset app, published URL, wireless debugging or game login is needed.

## Agent run

Use a machine with a local checkout, Node dependencies and access to the authorized USB device. On WSL use Windows ADB and check Windows can reach WSL localhost. The runner searches common Developer Hub paths. If needed set `FLIGHT_ADB` to the absolute executable path from Developer Hub settings, using a WSL path such as `/mnt/c/Program Files/Meta VR Developer Hub/resources/bin/adb.exe`.

```sh
npm run typecheck
npm run quest:probe -- --check
npm run quest:probe
```

The check verifies the ADB connection without launching a page. If there are several devices, add `--serial SERIAL` after the npm separator for the owner's chosen Quest. The runner refuses ambiguous selection and will not replace another reverse route. Leave port 8721 free. The first launch may take a minute or two. Use Ctrl+C to cancel and let cleanup finish.

The runner copies the app into a temporary directory, starts an isolated IWSDK dev server, pairs a loopback URL and uses the [IWSDK native Quest launch sequence](https://github.com/meta/immersive-web-sdk/blob/41fb5b628b7bac0a45e6115df04a5c1fd59d3b7e/packages/core/agent-guidance/claude/.claude/skills/iwsdk-native-xr-test/SKILL.md). Each launch must yield a new physical page or generation with an active, visible [immersive XR session](https://iwsdk.dev/guides/02-testing-experience.html), where the headset browser renders both eye views. The agent sets a single test pose. The page fetches a fresh module containing its unique build ID and fragment shader, then returns one sample per second.

| Launch | Shader iterations | Measured time after warmup |
| --- | ---: | ---: |
| A | 1 | 120 seconds |
| B | 32 | 20 seconds |
| A repeat | 1 | 20 seconds |

The local check `npm run quest:probe -- --smoke` runs three abbreviated launches in Playwright with IWER, the SDK's browser-based headset emulator. It exercises the page, changing code, frame reporting and shutdown. It skips ADB, physical targeting, off-head sleep and native relaunch. Emulated frame rates do not predict Quest performance.

## Interpret the report

The runner prints a report path under `.iwsdk/diagnostics/quest-*.json`. Review `completed`, the individual runs and `signal` separately. A first run with two uninterrupted minutes of visible frames is evidence for off-head operation if the owner left the headset on the desk. Three runs with distinct build IDs and the expected workloads test automated relaunch. Missing frames, a hidden page, a mismatched module, or a refresh or buffer change within a measured interval invalidates the run. A failed launch leaves partial results.

The PC reads the [VrApi log statistics](https://developers.meta.com/vr/documentation/native/android/ts-logcat-stats/) and retains numeric fields only. Headset timestamps match each sample to the correct window. Compare median `App` milliseconds, clock frequencies, repeated frames and callback rates. This is a rough calibration check. The two light medians must agree within 15% of their mean or 0.25 ms, whichever is larger, and the heavy result must exceed both by that margin. Clock changes, power limits or sparse data can leave the GPU result inconclusive even when all launches worked. A usable signal in this experiment still needs repeated trials before drawing performance conclusions.

## Finish and restore

The runner attempts to end the active test session, stop its log reader, remove its reverse route and stop its own IWSDK server on success, failure and Ctrl+C. Check `cleanupErrors`. If an abrupt process kill prevented cleanup, close the test tab. Inspect `adb -s SERIAL reverse --list` and remove only the probe's mapping with `adb -s SERIAL reverse --remove tcp:8721`. Run `npx @iwsdk/cli dev down` from the probe's temporary app directory if its server survived.

**Owner** — Close leftover test tabs. In Developer Hub turn **Proximity Sensor** back on before unplugging. Disconnect USB. In the phone app return to the same headset's **Headset Settings → Developer Mode** and switch it off. Restore MTP Notification if you changed it. The next play session uses the normal game URL.

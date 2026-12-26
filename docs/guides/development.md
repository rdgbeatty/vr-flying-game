# Development and testing

Commands for automated tests, the two-browser regression, the local Worker, and IWSDK emulation.

## Test and develop

```bash
npm run typecheck
npm test
npm run build
node --experimental-strip-types tests/flight.bench.ts
node --experimental-strip-types tests/strike.bench.ts
npx playwright install chromium
```

`npm test` discovers the `tests/*.test.ts` suites. Pass a filename for one suite, or put `--test-name-pattern` before the filename to select cases by name. Search `tests/` for `readClientMessage` to find parser cases across the feature suites.

```bash
node --experimental-strip-types --test tests/client.test.ts
node --experimental-strip-types --test --test-name-pattern='reopens the saved profile' tests/client.test.ts
```

Keep `npm run preview:test` running in one terminal and run `npm run test:browser` in another. That server gives each new profile 1,000 credits, because the regression buys items that would take many missions to earn, and it keeps those profiles apart from your own. Two independent Chromium processes exercise the flight layouts, earlier missions, and the helicopter strike with concurrent fixed and guided weapons. Add `-- --scenario <name>` to run one part: `separate-aircraft` (the listed-room flow with independent controls, an isolated reset, and focus loss), `seat-swap`, `missions`, `arcade` (earning, buying and using items), `veteran` (a Veteran mission's launch and new guns), `dispatch` (two players on the hangar desk) or `dispatch-vr` (the desk in an emulated headset). The parts are independent and can share one server, but `missions` flies against the clock and fails when several other browsers compete for the CPU, so run it on its own. Set `FLIGHT_TEST_URL` to use another running browser-accessible origin. Stop the preview server when the tests finish.

To test the Worker locally, run `npm run dev:api`, then run the Worker cases in another terminal. They cover game discovery, cross-origin flight and reconnect, and arcade profile persistence in Wrangler's local runtime. Stop Wrangler when the tests finish.

```bash
FLIGHT_API_TEST_URL=ws://127.0.0.1:8787/flight node --experimental-strip-types --test --test-name-pattern='^the Worker' tests/socket.test.ts
```

For GPU measurements on a physical Quest over USB, follow the [Quest GPU test runbook](quest-probe.md#agent-quick-start). `npm run quest:probe` starts and stops its own isolated IWSDK server.

Run `npm run dev` for the IWSDK managed development browser, or `npx @iwsdk/cli dev up --ai-mode agent --foreground` for headless emulation. In a second terminal, use `npm run dev:status` to get the local URL and confirm browser command readiness. If the SDK's developer tools cannot register on a Windows-mounted WSL directory, run them from a project copy under the WSL Linux filesystem. The standalone LAN server can still run from Windows or WSL. IWER is the SDK's browser-based emulator for immersive WebXR sessions. [IWSDK setup](https://developers.meta.com/vr/documentation/iwsdk/guides/01-project-setup/) · [IWSDK emulator controls](https://iwsdk.dev/guides/02-testing-experience.html)

To check a physical control in emulation, claim a pilot seat, open **Diagnostics**, enter VR, and confirm `npx @iwsdk/cli xr status` reports an active emulated session. With the default headset pose at `(0, 1.6, 0)`, move the right controller to about `(0.25, 1.17, -0.53)` with `xr set-transform`. Use `xr set-gamepad-state` to set squeeze (button 1) to 1, move it about 0.1 m right or forward, then set squeeze to 0. Pitch and roll should return to zero. Repeat with the left controller near `(-0.31, 1.17, -0.48)` and move it about 0.1 m forward. Power should stay at the selected level after release. The controller's grip pose controls the levers. Its forward pointing ray controls observer aim when the trigger is held. [IWSDK XR input](https://iwsdk.dev/concepts/xr-input/)

### Browser tests on WSL

Playwright's Chromium needs system libraries that a minimal WSL Ubuntu lacks (`libnspr4`, `libnss3`, `libasound2t64`). Install them once with `sudo npx playwright install-deps chromium`. Without root access, `apt-get download` the three packages, unpack them with `dpkg -x` into a scratch directory, and set `LD_LIBRARY_PATH` to its `usr/lib/x86_64-linux-gnu` folder.

Under WSL, the IWSDK managed browser can fail to create a WebGL context with the hardware GL backend. Start it with `IWSDK_GPU=swiftshader npx @iwsdk/cli dev up --ai-mode agent --foreground`. The dev server uses port 8081 by default and does not move off a busy port. If another session already holds it, set another with `FLIGHT_DEV_PORT=8186 npx @iwsdk/cli dev up`.


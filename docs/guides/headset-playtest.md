# Headset playtesting

Set up a Quest 2 or Quest 3 playtest, record frame timing, or serve a build over your own Wi-Fi. Use the [open headset checklist](../../IMPLEMENTATION_STATUS.md#open-physical-headset-checks) to choose what to verify.

For agent-driven tests on a Quest resting on a desk, use the [Quest GPU test runbook](quest-probe.md#agent-quick-start). It covers Developer Mode, USB setup, measurements and restoring the headset.

## Play on Quest 2 or Quest 3 over Wi-Fi

Open `https://flight.ryanbeatty.net/` in both browsers. On Quest, select **Enter VR** on the home page. It opens the [dispatch desk](../dispatch-handoff.md), where the radio hosts and joins. The rest of this page describes the full menu, which browser players have and which B or Y opens in VR. Touch its tiles with a fingertip or controller tip, or move with the thumbstick and press **A** to select and **B** to go back. The host selects **Fly**, then **Invite a friend**. The guest selects **Join game** and chooses the host’s game. To play privately, set **Settings → Games with a friend** to invite only before inviting and use an invite link or code. Add `?practice` to the URL for unscored practice games with every mission and aircraft.

In the briefing hub, the host chooses the mission and aircraft; the guest can suggest a mission. A two-seater carries both players, either of whom can trade seats on the **Seat** tile; with a single-seater, the guest picks their own. The guest selects **Ready**, then the host selects **Launch**. In a practice game, try **Flight practice** with two trainers and bank in opposite directions. Return to the lobby from the crew screens, and have the host select **Back to briefing**. Switch to **Crew training** with one **Bulwark**, then ready up and launch again on the same invite. Swap pilot and gunner to check both stations. Repeat with a headset and a desktop player.

After a win, a panel offers **Continue Flying** and **Return to Hangar**, and each player chooses for themselves. A lost mission brings the crew back to the desk by itself. To leave at any other time, look down at the crew screen on the free hand's console and touch **Return to hangar**. If a friend is still flying, push the desk's throttle to take the open seat again. For the host, when nobody else is aboard, it ends the mission. **Exit VR** is in the full menu. Using the headset system menu to exit while flying keeps your seat.

### If Enter VR fails

Check for a permission prompt, then choose **Retry VR**. If the browser keeps refusing, save any work in other tabs, fully quit Quest Browser and reopen the game. This restored VR in both the lobby and the dispatch desk on a Quest 3 on 26 December 2026.

Agents can [check the tabs and restart Quest Browser over USB](quest-probe.md#restart-quest-browser) without asking when every open tab is Flight Sandbox.

### Record frame timing

Before entering VR, choose **Balanced** (default), **Performance**, or **Full resolution** in **Controls and comfort**. Choose **72 Hz**, **90 Hz**, or the headset's default there as well. The browser uses its default if it cannot apply the requested rate. Changes take effect on the next VR entry.

Warm up on each headset, then record the device, resolution and refresh settings, displayed FPS, peak frame time, and slow frames from the crew screen's **Performance** page. It shows browser callback timing over roughly one second. Use Meta's Performance HUD to confirm application FPS and dropped frames on the headset. [Meta WebXR performance workflow](https://developers.meta.com/vr/documentation/web/webxr-perf-workflow/)

### Headset timing logs

During a visible, seated VR session, the game automatically sends a timing report about every 10 seconds. For hosted play, open **Workers & Pages → flight-sandbox-api → Observability** in Cloudflare and look for `headset-timing` events. Use Wrangler to watch the same events during a test. Cloudflare applies its free retention window, so export samples you plan to keep. [Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/)

```bash
npx wrangler tail --format json
```

In local Node play, reports append to `.iwsdk/diagnostics/headsets-<port>.jsonl`. The IWSDK development server uses `headsets-dev.jsonl`. Each connection gets a temporary ID to distinguish simultaneous players. Filter by `"runtime":"quest"` when analyzing Quest hardware. Reports include browser callback FPS, the estimated 95th-percentile frame interval in 1 ms buckets, peak interval, slow frames, headset refresh rate when reported, render scale, round-trip time, mission, and seat. A slow frame interval exceeds one and a half refresh intervals. The server fields summarize recent scheduling gaps of at least 50 ms and simulation time skipped during catch-up. Compare runs with the same mission and seat.

The optional `work` field reports sample counts, median, 95th percentile and peak in milliseconds. `cpuUpdate` measures elapsed time in the game's update. `cpuRender` measures main-scene render submission on the browser main thread. `gpuRender` measures the main scene's WebGL work about once every eight frames and is `null` when no valid samples are available. The main-scene timings cover the headset view. The optional Glide cockpit monitor runs inside the game update, so its GPU work sits outside the main-scene GPU query. These timings are collected during normal play without USB debugging or an additional headset app. Compare them with the 13.9 ms deadline at 72 Hz or 11.1 ms at 90 Hz. CPU submission and GPU work can overlap, and headset compositor timing is outside the browser measurements.

From protocol 32, `work` also carries:
- **`gpuTimer`.** It says why `gpuRender` is empty. `unsupported` means the browser offers no GPU timer extension, `disjoint` means it discarded every sample, `pending` means none had arrived yet, and `ok` means `gpuRender` has samples.
- **`scene`.** `drawCalls` and `triangles` give p50, p95 and peak per frame, summed over every render pass, including the Glide monitor's camera. `textureUploads` counts texture uploads and copies in the window. `programLinks` counts shader programs linked, each of which compiles shaders. A link mid-flight is a likely cause of a one-off long frame.

Compare slow reports with smooth ones: more draws or triangles point at scene content, and uploads or links point at hitches. [ADR 74](../adr/74-headset-scene-counters.md)

### GPU counters from the headset

For an automated comparison use the [Quest GPU test runbook](quest-probe.md#agent-quick-start). On Quest 3, the runtime's `VrApi` log supplied application GPU milliseconds over USB even when the page had no GPU timer. [Measured results](quest-probe.md#quest-3-results)

#### Other profiling tools (untried here)

Meta's OVR Metrics Tool overlay shows App GPU Time and GPU utilization while you fly. In January 2025 Meta said its CSV recording does not work for Quest Browser, so there may be no file to move.

`ovrgpuprofiler` ships with the headset and prints GPU counters into an `adb shell`, so the data lands on the computer as text. Over wireless adb no cable is needed during play:
1. Connect the headset by USB once after it boots, with developer mode on, and run `adb tcpip 5555`. Meta Quest Developer Hub's ADB over Wi-Fi switch does the same.
2. Unplug, then run `adb connect <headset-ip>:5555`.
3. List the counters with `adb shell ovrgpuprofiler -m`. Stream the chosen IDs once a second with `adb shell ovrgpuprofiler -r"<ids>"`, piped through a timestamp, to a file on the computer.
4. Fly as usual. Afterwards, join the lines to the `headset-timing` reports by time.

The render-stage trace (`ovrgpuprofiler -e`, a Quest Browser restart, then `-t`) shows per-surface and per-bin GPU time, but adds roughly 10% to GPU time. Turn it off afterwards with `ovrgpuprofiler -d`. [Meta: WebXR performance tools](https://developers.meta.com/horizon/documentation/web/webxr-perf-tools/) · [ovrgpuprofiler](https://developers.meta.com/horizon/documentation/native/android/ts-ovrgpuprofiler/)

### Map on and off

The moving map is the only cockpit display that redraws several times a second. To test what it costs, add `?map=off` to the game's address, for example `https://flight.ryanbeatty.net/?map=off`, before you create or join the room. The map screen stays blank and dark in every pilot seat. Its reports carry `"mapHidden": true`. Use **Line up** on the crew screen, because the map's YES button is hidden too. Fly the same seat and mission with and without the flag, for at least two minutes each, then compare slow frames by `model`. Compare **Fixed foveation** in **Controls and comfort** the same way; each report carries `fixedFoveation`. [ADR 68](../adr/68-pilot-seat-frame-time.md)

### Cockpit shadows

**Cockpit shadows** sits beside **Fixed foveation** on the crew screen's **Performance** page. Add `?shadows=off`, `?shadows=hard` or `?shadows=soft` to the address to set it for one visit, so a timing run doesn't depend on what the headset remembered. Each report carries `cockpitShadows`. A Quest 2 starts with shadows off until it has been measured. [ADR 87](../adr/87-visual-pass.md)

### Querying Worker logs

In Workers Logs or the Cloudflare Observability API, filter by `$workers.scriptName` equal to `flight-sandbox-api` and select the playtest time window. Look for `headset-timing` events. Each event's report is under `source`. The Worker also logs `room-server-start` when the Durable Object starts. A nonzero `closedRoomSockets` means a restart dropped live rooms. It logs `room-tick-error` when a simulation step throws.

To analyze a session in a spreadsheet, export the events from Observability as CSV.
- **Column names.** The report's fields arrive as `source.*` columns, such as `source.work.cpuRender.p95Ms`.
- **Missing fields.** Null fields are dropped. On Quest Browser, `gpuRender` has been null in every report so far; from protocol 32, `gpuTimer` says why.
- **Headset ids.** The `headset` id is random for each connection. It stays the same while a player stays connected, and changes after a reconnect.
- **Headset model.** From protocol 31, `model` names the headset when Quest Browser's user agent does, such as `Quest 2` or `Quest 3`. Group reports by it in place of the random id. [ADR 68](../adr/68-pilot-seat-frame-time.md)
- **Gaps.** Reports pause whenever the seat is not live: a loss and its 5-second respawn notice, a mission outcome, a seat change, a lesson step, or the headset menu. A pause restarts the 10-second window, so a 5-second pause leaves a gap of about 15–25 seconds. When both seats of one aircraft have a gap at the same moment, that usually marks a loss or a Retry.
[6 December findings](../phase-10-plan.md#from-the-headset-timing-logs)

## Mission run stats

After an attempt, the room page and the cockpit show elapsed time, outcome, objectives, kills, weapon accuracy, losses and rearms. Use **Copy stats** on desktop to paste the summary and run ID into your notes.

In Cloudflare, open **Workers & Pages → flight-sandbox-api → Observability** and filter for `mission-run`. Look for the run ID from the debrief. Export the filtered results as CSV for a playtest you want to keep. Locally, the same structured event is written to the headset diagnostics JSONL file. The detailed archive is retained for 30 days and can be exported separately.

The owner export uses a read-only bearer credential named `FLIGHT_RUN_EXPORT_TOKEN`. Cloudflare Worker Secrets holds the server's copy. On the owner's WSL machine, agents running under the owner's account can load the client copy directly into the export command from the private file `~/.config/flight-sandbox/owner-export.env`. Keep the credential value out of chat, Git, and command output.

```bash
node --env-file="$HOME/.config/flight-sandbox/owner-export.env" --experimental-strip-types scripts/mission-runs.ts list --mission theater-strike
```

For a standalone local preview, set a local token before starting the server and pass its loopback base URL to each command. The local archive is in `.iwsdk/diagnostics/runs-<port>.sqlite`. IWSDK development writes `runs-dev-<port>.sqlite`. To export a development run, stop IWSDK and point the standalone preview at that database with `--run-archive-db`.

```bash
npm run mission-runs -- list --mission theater-strike --since 2026-12-06
npm run mission-runs -- export RUN_ID --output theater-run.json
npm run mission-runs -- report --input theater-run.json --output theater-run.html
```

Open the HTML report in a browser. Move the time slider or select a timeline time to locate that moment on the map. The report shows first arrival and kills by site, objective completion, service stops, damage, losses, and each aircraft's track. Filter the timeline to **Flight activity** to see when transit, circling, quiet flight and maneuvering under fire occurred. The time-by-activity table totals those estimates from 1 Hz samples and timed combat events. Use your notes to describe what the crew intended during those periods. Service records show health and rounds restored. If an attempt was interrupted by a server restart, the report ends at the most recent saved batch.

The debrief renders on [desktop](../phase-10-evidence/desktop-debrief.png) and in the [headset emulator](../phase-10-evidence/iwer-debrief.png).

For a two-client release check, set `FLIGHT_API_TEST_URL` to the Worker WebSocket URL and run:

```bash
node --experimental-strip-types --test --test-name-pattern='archives and exports one mission run' tests/socket.test.ts
```

## Local headset testing over Wi-Fi

Use these steps when serving a development build directly from your LAN. In this setup, the Node server serves the game files and multiplayer on the same hostname and port.

1. Use a hostname you control, such as `flight.example.com`, and a certificate chain trusted by Quest Browser for that hostname. One way to obtain it is Certbot with a DNS-01 challenge. On a machine with Certbot, run `certbot certonly --manual --preferred-challenges dns -d flight.example.com` and follow the prompt to create the DNS TXT record. The challenge uses public DNS and needs no inbound Internet connection to your game server. [Let's Encrypt DNS-01](https://letsencrypt.org/docs/challenge-types/#dns-01-challenge) · [Certbot manual certificates](https://eff-certbot.readthedocs.io/en/stable/using.html#manual)
2. Set a LAN DNS record for `flight.example.com` to the host computer's Wi-Fi/Ethernet IPv4 address, for example `192.168.1.50`. Use the DNS resolver configured for the headsets' Wi-Fi. The name you open must match the certificate. Use the full certificate chain and a private key readable by the account that runs the server.
3. Build the client once with `VITE_FLIGHT_SOCKET_URL` unset, then start the HTTPS and WebSocket server together. Substitute your certificate paths and keep the private key outside the project directory.

   ```bash
   npm run build
   npm run dev:lan -- --port 8443 --cert /path/to/fullchain.pem --key /path/to/privkey.pem
   ```

4. On the same Wi-Fi, open `https://flight.example.com:8443/` in Quest Browser. The page should load without a certificate warning. Create or join the room, select a seat, stay seated facing forward, and choose **Enter VR**. The multiplayer connection uses `wss://flight.example.com:8443/flight`. A desktop guest can open that same invite.

**Windows and WSL2.** Running on Windows directly lets you use the LAN IPv4 address from `ipconfig`. Allow inbound TCP 8443 in Windows Firewall on the private network. For WSL2, either enable `networkingMode=mirrored` under `[wsl2]` in `%UserProfile%\.wslconfig` on supported Windows 11, restart WSL, and allow TCP 8443 through its Hyper-V firewall, or forward TCP 8443 from the Windows LAN address to the WSL address using Windows `netsh interface portproxy`. For example, run `netsh interface portproxy add v4tov4 listenaddress=192.168.1.50 listenport=8443 connectaddress=172.22.48.10 connectport=8443` in elevated PowerShell, replacing both addresses. With NAT, get the current WSL address with `wsl hostname -I` and update the proxy if it changes. From another LAN device, verify the HTTPS URL before putting on the headset. Use a Wi-Fi network that allows devices to reach each other. A local CA is another option only if Quest Browser on each headset already trusts that CA. [Microsoft WSL networking](https://learn.microsoft.com/en-us/windows/wsl/networking)

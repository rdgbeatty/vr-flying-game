# Flight Sandbox

A two-player flight game for desktop and immersive WebXR sessions. Fly separate trainers, share a tandem trainer, escort a convoy, defend a bomber, or crew a helicopter on a low-speed strike. Games can be listed for easy joining or kept invite-only.

## Run locally on desktop

Use Node.js 22.12+ from the Node 22 line and npm 11. Run install, build, and launch from the project directory. On Linux or WSL, setting the ONNX variable skips the SDK reference tool's optional CUDA download. Use the same operating system for install, build, and launch.

```bash
ONNXRUNTIME_NODE_INSTALL_CUDA=skip npm ci
npm run build
npm run preview
```

On Windows PowerShell, run `npm ci` for the install step. Open `http://localhost:8443/` in a browser with WebGL 2. To let another desktop on the LAN connect, start with `npm run dev:lan` in place of `npm run preview`, and have both players use `http://<host-LAN-IP>:8443/`.

On one device choose **Create game → Sandbox practice**, pick a layout and select **Start sandbox**. On the other, open the same site, select **Join game**, then choose the game by its activity and short name (for example, **Game 01AB**). Both players then choose a seat. Clear **List this game under Join game** before creating a private game and share **Copy invite link**, or enter its code under **Join game → Use an invite code**. **Lobby** releases your seat so you can swap roles. A room URL can be reopened for five minutes after it empties while the server stays running.

## Arcade progression playtest

1. Open **Create game** and select **Create flight profile → Training strike**. Your partner selects your game under **Join game** and creates their own flight profile. Each of you claims a trainer.
2. Fly toward the two marked robots. On desktop hold **Space** to fire. On Quest, choose **Enter VR**, grip the stick and squeeze its trigger to fire. Each seated player earns 10 credits per destroyed target. Clearing both adds 20 for the objective and 20 for completing the mission, for 60 per player. **End sortie for crew** keeps the credits already saved.
3. Return to **Lobby** to see the breakdown and spend credits. Each player can spend 40 credits on **Arcade payload** for their trainer, **Tandem trainer** for a shared crew sortie, or **Second Shift** for a four-target strike. **Leave room** to launch the next activity. A tandem room owner can invite a guest to either seat, and solo **Assisted Crew** is available there.
4. Use **Flight profile and recovery** to find your private code. The browser remembers the profile. To use the same profile on another browser, enter the code under **Restore a profile from another browser**. Keep it private because it grants access to the wallet. Local profiles and hosted profiles are saved separately.

On Quest, select **Enter VR** on the home page. Use either controller’s thumbstick to highlight a menu item and trigger to select it. You can create or restore a profile, enter a room code, choose a sortie or seat, and spend credits from this menu. **Sandbox practice** offers the previous aircraft and activities for unscored practice. Local servers default to `.iwsdk/profiles/flight.sqlite`. Use `npm run preview -- --profiles-db /path/to/flight.sqlite` for an isolated local playtest.

## Publish to flight.ryanbeatty.net

GitHub Actions builds the game client and publishes `dist/` to Pages. The hosted game uses two connections from the browser. [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)

| Browser connects to | What it provides |
| --- | --- |
| `https://flight.ryanbeatty.net/` | GitHub Pages serves the game page, JavaScript, and assets. |
| `wss://flight-api.ryanbeatty.net/flight` | A Cloudflare Worker accepts the connection and forwards it to a Durable Object that runs the rooms, shared flight simulation, and headset diagnostics. |

The game opens the secure WebSocket automatically. Set the repository Actions variable `FLIGHT_SOCKET_URL` to use a different endpoint, then rerun the workflow. For a local build with no `VITE_FLIGHT_SOCKET_URL` configured, Node serves both the files and multiplayer under the local game URL.

1. Verify the Cloudflare account is on Workers Free and authenticate Wrangler with `npx wrangler login` if needed. Run the API deployment from the project directory.

   ```bash
   ONNXRUNTIME_NODE_INSTALL_CUDA=skip npm ci
   npm run deploy:api
   ```

   Wrangler registers `flight-api.ryanbeatty.net` as a Worker custom domain. Cloudflare provisions its DNS and TLS. Check `https://flight-api.ryanbeatty.net/healthz` for `{"status":"ok"}`. An active room server can take up to five minutes to adopt a new API version. Verify the WebSocket change itself before publishing a client that depends on it. Active rooms are held in memory, so deploy the API between playtests. [Cloudflare custom domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/) · [Durable Object code updates](https://developers.cloudflare.com/durable-objects/deployments/durable-objects-code-updates/)
2. On the GitHub repository, set **Settings → Pages → Build and deployment → Source** to **GitHub Actions** and set **Custom domain** to `flight.ryanbeatty.net`. [GitHub Pages custom workflow](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)
3. In Cloudflare DNS, replace the existing `flight` LAN A record with a **DNS only** CNAME to the Pages account hostname. Use `rdgbeatty.github.io` if the repo is under the same account as the sibling projects. Enter the hostname alone, with no repository path. Once GitHub issues the certificate, enable **Enforce HTTPS** in Pages. [GitHub custom subdomain setup](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site#configuring-a-subdomain)
4. Push to the default `main` branch or run **Publish Flight Sandbox to Pages** manually from that branch. Confirm the deployment succeeds, then open the custom HTTPS URL. Create a game and use **Join game** from an independent browser. Repeat with a Quest and a second device, ideally on separate networks.

## Play on Quest 2 or Quest 3 over Wi-Fi

Open `https://flight.ryanbeatty.net/` in both browsers. On Quest, select **Enter VR** on the home page and use the controller thumbstick to move through the menu and trigger to select. The host chooses **Create game → Sandbox practice → Start sandbox** with **Visibility · Listed** selected. The guest chooses **Join game** and selects the host’s game. Choose an available seat while seated and facing forward. To play privately, set **Visibility · Invite only** before starting and use an invite link or code.

For a quick two-headset check, take both pilot seats in **Separate planes** and bank in opposite directions. Watch for each other's plane and confirm one pilot's reset leaves the other flying. Then create a **Shared plane** room, have one player pilot and the other move the aim marker, and swap seats from the lobby. Try **Helicopter** at 50% collective, then climb, descend, yaw, and move laterally. Use the Quest system menu to leave immersive mode.

### Headset cockpit and performance checks

- **Return to the lobby.** Look down at the lap tablet, bring a free controller to **Back to lobby**, and press trigger. This releases your seat and opens the room lobby inside VR. Choose another seat, leave the room, or select **Exit VR**. Using the headset system menu to exit while flying keeps your seat.
- **Gunner views.** In the **Lantern Bomber**, look out through the rear-facing turret frame. In the **Portside Gunship**, look left out of the aircraft and use the port scope to see and aim at game targets. The scope is a sensor display. Press **ZOOM** with a free controller, or **Z** on desktop, to cycle 1×, 2×, and 4×. With the aim grip held, higher zoom gives finer control. **MARK**, **WEAPON**, and any host-only **RETRY** switch are on the low gunner console.
- **Frame pacing.** Before entering VR, choose **Balanced** (default), **Performance**, or **Full resolution** in **Controls and comfort**. Choose **72 Hz**, **90 Hz**, or the headset's default there as well. The browser uses its default if it cannot apply the requested rate. Changes take effect on the next VR entry. After warming up on each headset, fly low over the water and repeat a busy convoy or bomber sortie with both players. Record the device, setting, displayed FPS, peak frame time, and slow frames from the lap tablet. The tablet shows browser callback timing over roughly one second. Use Meta's Performance HUD to confirm application FPS and dropped frames on the headset. Aim for stable 72 Hz on Quest 2 (13.9 ms per frame), then check 90 Hz on Quest 3 if the browser session supports it. [Meta WebXR performance workflow](https://developers.meta.com/vr/documentation/web/webxr-perf-workflow/)

#### Headset timing logs

During a visible, seated VR session, the game automatically sends a timing report about every 10 seconds. For hosted play, open **Workers & Pages → flight-sandbox-api → Observability** in Cloudflare and look for `headset-timing` events. Use Wrangler to watch the same events during a test. Cloudflare applies its free retention window, so export samples you plan to keep. [Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/)

```bash
npx wrangler tail --format json
```

In local Node play, reports append to `.iwsdk/diagnostics/headsets-<port>.jsonl`. The IWSDK development server uses `headsets-dev.jsonl`. Each connection gets a temporary ID to distinguish simultaneous players. Filter by `"runtime":"quest"` when analyzing Quest hardware. Reports include browser callback FPS, the estimated 95th-percentile frame interval in 1 ms buckets, peak interval, slow frames, headset refresh rate when reported, render scale, round-trip time, mission, and seat. A slow frame interval exceeds one and a half refresh intervals. The server fields summarize recent scheduling gaps of at least 50 ms and simulation time skipped during catch-up. Compare runs with the same mission and seat.

### Assisted Crew

Enable **Assisted Crew** when creating a room with a shared aircraft. Choose **Gunner** or **Observer** to begin with the assist flying from the mission's starting position. To set up your own pass, choose **Pilot**, fly into position, and use **Switch to gunner** on the desktop panel or on the right side of the lap tablet. In VR, reach for the tablet with a free controller and press trigger. **Take controls** returns you to the open pilot seat without leaving the room or restarting the mission.

Straight & Level holds the captured heading and altitude and brings fixed-wing aircraft toward cruise speed. The helicopter keeps its forward pace or stays in a hover if you hand off from a hover. Use **Take controls** before the play-area boundary, for every turn and approach, and to release a bomber payload. On the runway, take controls to depart. Another player can join and take the open pilot seat. On a headset, check that the view fades between seats, that held fire stops during a handoff, and that you can take the pilot seat and continue the same sortie.

## Strike Squadron

Choose **Separate planes** and **Strike mission**, then create the room and share the invite. Take the blue and orange pilot seats. Each aircraft starts lined up with a row of two range robots. Destroy all four for a shared score of 500 points. Gold diamonds mark live targets, bars show their health, and a green sight flash confirms your hits. The bomb's landing ring turns green when a live target is in its game blast zone.

| Action | Tracked Quest Touch controllers | Desktop | Standard-mapped gamepad |
| --- | --- | --- | --- |
| Fire fixed gun | Hold the cyan stick with grip and squeeze trigger on that same controller. | Hold Space | Hold A or Cross |
| Release bomb | Press A/X on the stick controller, or reach for the amber **Bomb** button and press trigger with a free hand. | B or **Drop bomb** | B or Circle |
| Restart range | The room host reaches for the blue **Retry** button and presses trigger. | Host presses M or **Restart range** | Use the desktop button |

Aircraft reset returns that aircraft to its approach and reloads it. A range restart returns both aircraft to their approaches and resets targets, ammo, and score. **Free play range** gives you unlimited ammo and respawns destroyed targets after three seconds. Gun rounds travel in the direction the barrel points. Aim at the vehicle beneath the diamond and lead moving targets. The diamond identifies an objective and can be selected with **Mark** for guided weapons.

On headsets, try one pilot on the gun while the other drops a bomb. Compare the shared target health and score, then restart from the host seat. Check that releasing grip, interrupting controller tracking, or opening the headset system menu stops sustained fire.

## Attack Crew

Choose **Sandbox practice → Shared plane → Crew training**, create a room, and share the invite. The arcade **Tandem trainer** unlock also opens this station. Take **Pilot** and **Gunner**. Both players share a 500-point objective across four range robots.

| Action | Tracked Quest Touch controllers | Desktop |
| --- | --- | --- |
| Pilot fires forward guns | Hold the cyan stick and squeeze its trigger. | Hold Space |
| Pilot holds heading | Press the cockpit **Hold** switch. Use pitch, roll, or yaw to take over again. | H or **Heading Hold** |
| Gunner aims | Squeeze either or both handles of the nose yoke. Move sideways to traverse and tilt fore or aft to change elevation. Release to hold the aim. With both grips free, use the right thumbstick, or the left with **Stick on left**. | Move the mouse over the flight view or use a gamepad stick. |
| Gunner marks a target | Aim the sight at a diamond, then press A/X or touch the **Mark** switch with a free controller and squeeze its trigger. | T or **Mark target** |
| Gunner selects a weapon | Touch the **Weapon** switch with a free controller and squeeze trigger. | G or **Cycle weapon** |
| Gunner fires | Squeeze trigger on a hand holding the yoke, or on the thumbstick controller when aiming with the stick. Hold for turret fire. Each new trigger pull launches one guided shot. | Space |

The gunner cycles **Turret → Pulse → Glide bomb**. Gun rounds travel from the moving barrels. Aim at the robot below the floating diamond. Pulse and Glide bomb follow a marked game target. The marked diamond turns cyan for both players. **Reach** cycles through Standard, Near and Far. **Center** resets the seated view and preserves the gun’s aim. The pilot’s Heading Hold captures the current heading while the pilot manages power.

For a fresh approach, the pilot can press **Reset** to return the tandem to its start and reload both stations. The host can use **Restart range** or the cockpit **Retry** switch to reset the entire mission. To swap, both players return to **Lobby** before taking the other seat. The aircraft parks and the turret stops firing while its pilot seat is empty. The gunner can still choose a weapon while waiting for a pilot.

On two headsets or a headset and desktop, verify that the pilot can steer and fire while the gunner aims, marks and shoots. Check the view through the lower glazing, both grip reaches, one hand releasing mid-slew, and tracking loss while the trigger is held. Switch roles and repeat. [Nose station design and playtest evidence](docs/ww2-nose-gunner-implementation.md)

## Portside Gunship

Choose **Portside Gunship → Convoy escort**, create a room, and invite a second player. Take **Pilot** and **Gunner**. The convoy starts moving when the pilot takes the seat. Give the gunner a view to port, the left side of the aircraft. Gold diamonds mark moving scouts and the teal rectangle marks the three friendly haulers. Both cockpits show convoy progress, health, and score.

| Role | Tracked Quest Touch controllers | Desktop |
| --- | --- | --- |
| Pilot | Fly with the stick and throttle. Press **Hold** for Route Assist. Move the stick or yaw control to take over. | Fly as usual. H or **Route Assist** toggles the circuit. Any manual pitch, roll, or yaw overrides it. |
| Gunner | Grip the amber lever and move it. Press **Weapon** to switch. Squeeze the trigger on the grabbed lever to fire. | Aim with the mouse. G switches weapons and Space fires. |

The **Turret** is rapid fire. The **Burst cannon** has a thicker blue flash and a longer cooldown. Both use the side sight. Marking a scout turns its diamond cyan for both players. Route Assist adjusts heading and pitch along the circuit. The pilot manages power and can leave the circuit to give the gunner a better angle.

Protect the convoy until it reaches the destination. Nearby scouts drain convoy health. Destroyed scouts score points, and a surviving convoy earns a 150-point bonus for a maximum of 600 points. A lost convoy ends the run. Use **Retry** or **Restart range** as host to start over. The pilot's **Reset** moves the aircraft back to its initial approach and reloads the gunner's weapons. The convoy parks while the pilot seat is empty.

On headsets, check that the gunner begins facing out the left side and can turn their head independently of the aircraft and the gun. Try both weapons while the pilot follows the route and then takes over. Compare the convoy outcome with a second headset or a desktop client.

## Bomber Defense

Choose **Lantern Bomber → Bombing sortie** and set **Drone intensity** to Relaxed, Standard, or Hard before creating the room. Invite a second player and take **Pilot** and **Gunner**. Taking the pilot seat starts the sortie. If the gunner needs time to put on a headset, have them take their seat first.

- **Pilot.** Fly through the checkpoint, follow the cyan marker to the payload gate, then release when it turns green and the panel says **Drop payload now**. Use **B**, the desktop **Drop payload** button, **A/X** on the stick controller, or the cockpit **Bomb** switch. After the payload arrives, fly through the exit gate. Heading Hold remains available.
- **Gunner.** The rear station faces backward. On desktop, aim with the mouse and fire with Space. In VR, grip the amber lever to aim and squeeze its trigger to fire. Use **G** or the cockpit **Weapon** switch to alternate the rapid-fire turret and the burst cannon. Look around independently of the aim grip.
- **Both players.** Defend the Lantern bomber through two waves. The displays show shared hull health and wave progress. Destroying drones, delivering the payload, and reaching the exit earn team points. The sortie stops when the hull reaches zero. The pilot can use **Reset** to retry, or the host can use **Retry** or **Restart range**. The sortie and in-flight shots pause while the pilot seat is empty.

Choose **Endless defense** to stay airborne through repeating waves for score. The gunner gets fresh ammunition at each wave. Hull damage carries over, and the pilot must keep the aircraft inside the island flight area.

On headsets, check the rear view during a turn. Have the pilot release the payload while the gunner tracks a drone, then compare hull health, score, and the outcome across both clients.

## Helicopter strike

Choose **Helicopter → Helicopter strike**, create a room, and share the invite. Take the **Pilot** and **Gunner** seats in the Kestrel. Start in a low hover outside the range and destroy the four marked robots for 500 shared points. **Helicopter → Flight practice** keeps the same handling and hold controls for solo practice.

| Pilot action | Tracked Quest Touch controllers | Desktop |
| --- | --- | --- |
| Translate | Grip the cyan cyclic and push it toward the direction of travel. The stick-hand thumbstick is a fallback. | W/S forward and back, A/D left and right |
| Climb, descend, and turn | Grip the amber collective. Move it toward the nose to climb or back to descend. Use the other-hand thumbstick left/right for yaw. | Shift/Ctrl collective, Q/E yaw |
| Hold position or altitude | Reach for **Hold** and squeeze trigger. Each press cycles Hover Hold, Altitude Hold, and off. | H or **Hover / altitude hold** |
| Fire fixed guns | Hold the cyclic and squeeze its trigger. | Hold Space |

**50% collective** holds altitude in a level hover. Release the cyclic in Assist to level and slow down. Hover Hold brakes and returns the helicopter to the captured position. Cyclic input changes Hover Hold to Altitude Hold so you can translate at the captured height. Yaw can turn the helicopter in place. Moving the collective beyond its dead band returns vertical control to the pilot. **F** or **Assist** toggles Direct mode for pilots who want to manage tilt themselves.

The gunner uses the amber aim grip or mouse independently of the pilot. Use **T** or **Mark** to mark a robot, then **G** or **Weapon** to select **Turret**, **Pulse**, or **Glide bomb**. Space or the trigger on the grabbed grip fires. Pulse and Glide bomb require a live mark. The pilot can reset the helicopter to the approach and reload both stations. The host can use **Restart range** or **Retry** to restore the targets and score.

On headsets, check that the pilot can engage Hold, turn in place, translate at the captured altitude, and override with collective. Fly a strike while the gunner marks and launches. Repeat with roles swapped and try disconnecting a pilot during a climb.

## Controls

| Action | Tracked Quest Touch controllers | Desktop | Standard-mapped gamepad |
| --- | --- | --- | --- |
| Pitch / roll | Reach for the cyan stick and squeeze grip. Push/pull for pitch, move sideways for roll. The stick hand's thumbstick is a fallback. | W/S or up/down arrows, A/D or left/right arrows. Left-drag the flight view for analog control. | Left stick |
| Throttle / collective | Squeeze the amber lever with the other hand. Move it toward the nose to increase power. The same hand's thumbstick up/down works too. | Shift/Ctrl, mouse wheel, or Alt + left-drag. | Right/left trigger or bumper |
| Yaw | Other hand's thumbstick left/right. | Q/E | Right stick left/right |
| Aim as observer | Squeeze the amber grip and move sideways/up/down, or hold the trigger and point with either controller. | Move the mouse over the flight view. | Left stick |
| Look | Move your head. | Right-drag to look. C toggles chase view. | X or Square toggles chase view |
| Recenter | B/Y, or reach for the center cyan button and press trigger. | V or **Recenter view** | Y or Triangle |
| Assist / reset | Reach to the green left or red right dashboard button and press trigger. | F toggles assist. R resets your aircraft. | Both bumpers toggle assist. Start resets. |

The stick/cyclic springs back when released. The throttle/collective holds its setting. Helicopter collective at **50%** holds altitude in level hover. Use **Controls and comfort** before entering VR to mirror the stick and throttle, change sensitivity, set seat height, or turn on **Larger instrument readouts**. A white grip indicates an active grab. **Diagnostics** shows room membership, tick, RTT, axes, power, grabs, position, and aim. Desktop frame timing is for debugging.

## Cockpit instruments

Scan left to right for airspeed, attitude with heading, and altitude in feet. The rotary-wing speed dial shows metres per second. The small strip above the dials shows the current mode and pilot power, and gives priority to stall and runway cues. The three switches below the panel are **Assist**, **Center**, and **Reset**. The observer has the flight readouts, the center switch, and the aiming grip.

## Fixed-wing flight

The trainer and tandem trainer spawn trimmed at about **85 kt** in still air. Power adds thrust. A pull-up trades airspeed for height, and a push-over trades height for airspeed. Airspeed is shown in knots. **Diagnostics** adds angle of attack (AoA), load factor, and vertical speed.

- **Assist** is the default. It targets up to about 30° of bank, levels the wings when you release roll input, and helps coordinate turns. Press **F** or the green cockpit button to enter **Direct**. In Direct, hold **A** or **D** or move the grabbed stick sideways to roll through inverted. Releasing the stick centers the controls and the roll rate damps out.
- Lower the throttle to idle and center the stick to try the power-off glide. From trimmed cruise, the nose lowers and the trainer settles near **65 kt** with roughly a **9:1** glide ratio. The stall cue responds to wing angle of attack, so you can stall above the roughly **45 kt** level-flight stall speed by pulling hard.
- Line up with the runway, let the aircraft glide down, then use a small elevator input to flare. Aligned touchdowns with a modest sink rate roll out and stop. Hard, misaligned, or off-runway contact resets the aircraft. Use **R** or the red cockpit button after a rollout to return to the airborne spawn in Assist.

## Test and develop

```bash
npm test
npm run typecheck
npm run build
node --experimental-strip-types tests/flight.bench.ts
node --experimental-strip-types tests/strike.bench.ts
npx playwright install chromium
```

Keep `npm run preview` running in one terminal and run `npm run test:browser` in another. Two independent Chromium processes exercise the flight layouts, earlier missions, and the helicopter strike with concurrent fixed and guided weapons. Set `FLIGHT_TEST_URL` to use another running browser-accessible origin.

To test the Worker locally, run `npm run dev:api`, then run `FLIGHT_API_TEST_URL=ws://127.0.0.1:8787/flight npm test` in another terminal. This adds a two-client room, flight, and reconnect check against Wrangler's local runtime.

Run `npm run dev` for the IWSDK managed development browser, or `npx @iwsdk/cli dev up --ai-mode agent --foreground` for headless emulation. In a second terminal, use `npm run dev:status` to get the local URL and confirm browser command readiness. If the SDK's developer tools cannot register on a Windows-mounted WSL directory, run them from a project copy under the WSL Linux filesystem. The standalone LAN server can still run from Windows or WSL. IWER is the SDK's browser-based emulator for immersive WebXR sessions. [IWSDK setup](https://developers.meta.com/vr/documentation/iwsdk/guides/01-project-setup/) · [IWSDK emulator controls](https://iwsdk.dev/guides/02-testing-experience.html)

To check a physical control in emulation, claim a pilot seat, open **Diagnostics**, enter VR, and confirm `npx @iwsdk/cli xr status` reports an active emulated session. With the default headset pose at `(0, 1.6, 0)`, move the right controller to about `(0.25, 1.17, -0.53)` with `xr set-transform`. Use `xr set-gamepad-state` to set squeeze (button 1) to 1, move it about 0.1 m right or forward, then set squeeze to 0. Pitch and roll should return to zero. Repeat with the left controller near `(-0.31, 1.17, -0.48)` and move it about 0.1 m forward. Power should stay at the selected level after release. The controller's grip pose controls the levers. Its forward pointing ray controls observer aim when the trigger is held. [IWSDK XR input](https://iwsdk.dev/concepts/xr-input/)

### Local headset testing over Wi-Fi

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

See [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md) for the checks run and the remaining real-headset test list.

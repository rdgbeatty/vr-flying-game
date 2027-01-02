# Flight Sandbox

A two-player flight game for desktop and immersive WebXR sessions. Fly separate trainers, share a Bulwark, escort a convoy, defend a bomber, or crew a helicopter on a low-speed strike. Games can be listed for easy joining or kept invite-only.

## Run locally on desktop

Use Node.js 22.12+ from the Node 22 line and npm 11. Run install, build, and launch from the project directory. On Linux or WSL, setting the ONNX variable skips the SDK reference tool's optional CUDA download. Use the same operating system for install, build, and launch.

```bash
ONNXRUNTIME_NODE_INSTALL_CUDA=skip npm ci
npm run build
npm run preview
```

On Windows PowerShell, run `npm ci` for the install step. Open `http://localhost:8443/` in a browser with WebGL 2. To let another desktop on the LAN connect, start with `npm run dev:lan` in place of `npm run preview`, and have both players use `http://<host-LAN-IP>:8443/`.

On one device choose **Fly**. To fly alone, select **Launch**. To play together, select **Invite a friend**. On the other device, open the same site, select **Join game**, and choose the host’s game by its short name (for example, **Game 01AB**). The host picks the mission and aircraft on the briefing tiles. A two-seater carries both players; with a single-seater each player brings their own. The guest selects **Ready**, then the host selects **Launch**. After the flight, open **Lobby → Back to briefing** as the host to choose another mission on the same invite. To play privately, set **Settings → Games with a friend** to invite only and share the invite link or code.

## Guides

- [Missions and arcade play](docs/guides/missions.md) covers Arcade progression, practice missions, and Assisted Crew.
- [Controls and flight](docs/guides/controls.md) covers keyboard, gamepad and Quest controls, instruments, and fixed-wing handling.
- [Headset playtesting](docs/guides/headset-playtest.md) covers Quest test setup, timing logs, and LAN hosting.
- [Quest GPU test runbook](docs/guides/quest-probe.md#agent-quick-start) shows how to run a controlled shader comparison on a USB-connected Quest and collect GPU time automatically.
- [Deployment](docs/guides/deployment.md) covers GitHub Pages and the Cloudflare room service.
- [Development and testing](docs/guides/development.md) covers automated, browser and emulator tests.

## Project documents

- [Game design](docs/DESIGN.md) describes the product goals and scope.
- [Roadmap](docs/ROADMAP.md) tracks remaining Phase 9 work and the headset playtest that comes first.
- [Implementation status](IMPLEMENTATION_STATUS.md) lists open verification checks and known limits.
- [Architecture](docs/ARCHITECTURE.md) maps the modules and shows where to make common changes.
- [Architecture decision records](docs/adr/) record decisions and their rationale.
- [Documentation archive](docs/archive/) holds earlier plans, reports, and verification history.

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

On one device choose **Start game**. On the other, open the same site, select **Join game**, and choose the host’s game by its short name (for example, **Game 01AB**). The host picks the mission and aircraft on the briefing tiles. A two-seater carries both players; with a single-seater each player brings their own. The guest selects **Ready**, then the host selects **Launch**. After the flight, open **Lobby → Back to briefing** as the host to choose another mission on the same invite. To play privately, set **Settings → New games** to invite only and share the invite link or code.

## Guides

- [Missions and arcade play](docs/guides/missions.md): starting and playing each mode, Assisted Crew, and arcade progression.
- [Controls and flight](docs/guides/controls.md): keyboard, gamepad and Quest controls, instruments, and fixed-wing handling.
- [Headset playtesting](docs/guides/headset-playtest.md): Quest play, cockpit and frame-timing checks, timing logs, and LAN hosting.
- [Deployment](docs/guides/deployment.md): GitHub Pages and the Cloudflare room service.
- [Development and testing](docs/guides/development.md): automated, browser and emulator tests.

## Project documents

- [Architecture](docs/ARCHITECTURE.md): module map and where to make common changes.
- [Implementation status](IMPLEMENTATION_STATUS.md): open verification items.
- [Architecture decision records](docs/adr/): one numbered file per decision.
- [PLAN.md](PLAN.md): the full product specification, for background.

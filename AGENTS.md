# Flight Sandbox

A two-player flight game. The IWSDK client (Three.js and WebXR) is in `src/client`. The deterministic simulation in `src/shared` runs on both sides. The authoritative room server in `src/server` runs under Node and inside the Cloudflare Worker (`cloudflare/worker.ts`).

Start with [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). It maps the modules and lists the files to change for common tasks. See the [roadmap](docs/ROADMAP.md) for planned work and [implementation status](IMPLEMENTATION_STATUS.md) for open verification. Consult guides, [design goals](docs/DESIGN.md), [ADRs](docs/adr/), and [archived plans](docs/archive/) as needed.

## Commands

- Check `node -v` first. A non-interactive shell can pick up the system Node, which fails with `bad option: --experimental-strip-types`. Run `source ~/.nvm/nvm.sh && nvm use` in the same command as the npm script to get the version in `.nvmrc`.
- `npm run typecheck`: run before testing. Type errors can stop IWSDK systems without a console error.
- `npm test`: Node tests, including client lobby and seat logic in `tests/client.test.ts`.
- For reach, grabs, touch or controller changes, run `npm run test:gestures` after typecheck, `npm run test:gestures:gunner` for the Bulwark gunner's fittings, `npm run test:gestures:cabins` for the Kestrel's and the Portside's, and `npm run test:gestures:desk` for the dispatch desk. Each starts and stops its own browser emulator without a physical headset. See the [quick start](docs/guides/gestures.md#agent-quick-start), [example for adding tests](docs/guides/gestures.md#add-a-case) and [troubleshooting](docs/guides/gestures.md#troubleshooting). Check a miss and a hit, the held state and the effect of release. Say which input you tested. A pointing ray can hit beyond arm's reach.
- `npm run build`, then `npm run preview:test` and `npm run test:browser` in a second terminal: the two-browser regression. Run its seven `--scenario` parts two or three at a time, with `missions` on its own: software rendering starves its timed flying. Stop the server afterwards.
- `npm run quest:probe` runs a controlled shader test on an authorized headset over USB. Start with the [Quest GPU test runbook](docs/guides/quest-probe.md#agent-quick-start). The runner manages its own server and physical target. Use `-- --smoke` for a headset-free check.
- `npm run dev` or `npx @iwsdk/cli dev up`: the IWSDK dev server with its managed browser and IWER emulator. Do not run plain `vite`. For managed browser commands, wait for `npx @iwsdk/cli dev status` to report `browserCommandReady: true`. Do not switch the managed window between headed and headless without announcing it.
- WSL browser and emulator setup: [docs/guides/development.md](docs/guides/development.md#browser-tests-on-wsl).

## Playtest handoff

Run automated tests locally. Start a local server for browser or emulation tests that need one, then stop it when testing is complete. Commit and push game changes to `main` and verify that the GitHub Pages deployment succeeds before handing off for owner playtesting. The owner tests on physical headsets at `https://flight.ryanbeatty.net`. The Pages workflow runs only for changes to the paths listed in `.github/workflows/deploy-pages.yml`.

Use the [mission run export guide](docs/guides/headset-playtest.md#mission-run-stats) to retrieve production playtest traces. It shows how to inject the owner's local credential into the export command.

## IWSDK essentials

- Import Three.js from `@iwsdk/core`, never from `three`. The exception is `import type` from `three/addons/...`.
- `iwsdk.config.json` is the project authority. `src/index.ts` passes `virtual:iwsdk-project` whole to `World.create()`.
- `src/assets.ts` runs in both the app and the editor. Keep it deterministic and free of side effects. Procedural models are parentless `Object3D` prototypes in `src/scene-assets/*.scene-asset.ts`.
- Create entities with `world.createTransformEntity()` and release them with `entity.dispose()`.
- Do not allocate in per-frame code such as `update()`, `CockpitInput` and `CockpitView.render`. VR targets 72 to 90 fps.
- Claims about poses, hand alignment or immersive interaction need an active XR session (`npx @iwsdk/cli xr status`). Use runtime screenshots for anything a system draws; editor renders do not run systems.
- When XR (an immersive session), IWER (IWSDK's browser-based XR emulator), ECS (entity-component system) or controller target-ray versus grip poses first matter, explain them in plain language with a link to the IWSDK guide or concept page.
- When the harness lists IWSDK skills, invoke `iwsdk-dev` first for build, extend or fix work, `iwsdk-native-xr-test` for a Quest on USB, and `iwsdk-glasses-test` for Meta VR Glasses. Use the owning skill before hand-authoring scene JSON, a 3D model, a UIKitML panel or a physics body.
- Full reference, read on demand: [IWSDK agent guide](docs/reference/iwsdk-agent-guide.md) (CLI, MCP, traps, scene JSON) and [IWSDK source reference](docs/reference/iwsdk-src-guide.md) (ECS, interaction components, asset manifest).

# Architecture decision records

- For each large coding task, create a short ADR in `docs/adr/` with the next two-digit index as its filename prefix. Keep it to one or two paragraphs. Link to runbooks, research spikes, measurements or external references for supporting detail.
- Label decisions **Owner decision** or **AI decision**. Attribute owner decisions to explicit requests, confirmations or approvals. Get the owner's approval before changing an owner decision.
- AI decisions are reversible. Revise them without owner approval when the change satisfies the owner decisions and applicable external constraints. Record significant choices and rationale in the ADR. Keep routine details such as the exact minute of an hourly job in code or runbooks. Identify provider requirements as external constraints.

# Hosting and billing constraint

- Flight Sandbox is a free hobby project. Keep hosting at $0 across the project. Use services with provider-enforced limits that reject, skip, or pause work before charges accrue. Verify billing behavior for compute, bandwidth, storage, logs, and backups. Treat billing alerts and application-side caps as supplementary controls. Get owner approval before enabling a paid plan or billable feature.
- Keep the API on Cloudflare Workers Free. Verify and deploy API or shared protocol changes with Wrangler as part of the playtesting handoff. Check the public health endpoint and exercise two independent clients after a backend deployment.

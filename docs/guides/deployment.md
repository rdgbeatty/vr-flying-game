# Deployment

How the public game and room service are hosted. The hosting must stay on free plans; see the hosting rule in [AGENTS.md](../../AGENTS.md).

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

For a room protocol upgrade, schedule the Worker and Pages deployments together between playtests. Verify the public WebSocket accepts the new version before publishing its client. Once Pages publishes, reload both devices and run **Briefing → Launch → Back to briefing → Launch** with the same invite. Verify that an existing flight profile still opens and retains its stored credits and unlocks.

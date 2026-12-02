# Deployment

The public game runs on GitHub Pages and the room service runs on Cloudflare Workers Free. Hosting must stay at $0. [Project hosting rules](../../AGENTS.md#hosting-and-billing-constraint)

## Publish to flight.ryanbeatty.net

GitHub Actions builds the game client and publishes `dist/` to Pages. The hosted game uses two connections from the browser. [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)

| Browser connects to | What it provides |
| --- | --- |
| `https://flight.ryanbeatty.net/` | GitHub Pages serves the game page, JavaScript, and assets. |
| `wss://flight-api.ryanbeatty.net/flight` | A Cloudflare Worker accepts the connection and forwards it to a Durable Object that runs the rooms, shared flight simulation, and headset diagnostics. |

The game opens the secure WebSocket automatically. For a local build with no `VITE_FLIGHT_SOCKET_URL` configured, Node serves both the files and multiplayer under the local game URL.

1. For API or shared protocol changes, verify the Cloudflare account is on Workers Free and authenticate Wrangler with `npx wrangler login` if needed. Schedule the release between playtests because active rooms are held in memory. Run the API deployment from the project directory.

   ```bash
   ONNXRUNTIME_NODE_INSTALL_CUDA=skip npm ci
   npm run deploy:api
   ```

   Check `https://flight-api.ryanbeatty.net/healthz` for `{"status":"ok"}`. An active room server can take up to five minutes to adopt a new API version. For a protocol upgrade, verify the public WebSocket accepts the new version before publishing the matching client. [Durable Object code updates](https://developers.cloudflare.com/durable-objects/deployments/durable-objects-code-updates/)
2. Push client changes to the default `main` branch and confirm the Pages workflow succeeds. It runs for the paths listed in [the workflow](../../.github/workflows/deploy-pages.yml). You can also run **Publish Flight Sandbox to Pages** manually from `main`.
3. Open the public HTTPS URL, create a game, and use **Join game** from an independent browser. After a protocol upgrade, reload both devices and run **Briefing → Launch → Back to briefing → Launch** on the same invite. Confirm that an existing flight profile retains its credits and unlocks. For headset handoff, repeat with a Quest and a second device, ideally on separate networks.

## Initial hosting setup

1. In the GitHub repository, set **Settings → Pages → Build and deployment → Source** to **GitHub Actions** and set **Custom domain** to `flight.ryanbeatty.net`. [GitHub Pages custom workflow](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)
2. In Cloudflare DNS, set a **DNS only** CNAME for `flight` to the Pages account hostname, such as `rdgbeatty.github.io` for the sibling projects' account. Remove a conflicting A record if present and enter the hostname without a repository path. Once GitHub issues the certificate, enable **Enforce HTTPS** in Pages. [GitHub custom subdomain setup](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site#configuring-a-subdomain)
3. The Wrangler deployment registers `flight-api.ryanbeatty.net` as a Worker custom domain. Cloudflare provisions its DNS and TLS. To point the client at a different room service, set the repository Actions variable `FLIGHT_SOCKET_URL` and rerun the Pages workflow. [Cloudflare custom domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)

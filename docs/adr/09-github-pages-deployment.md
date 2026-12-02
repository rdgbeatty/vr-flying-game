# ADR 09 — Publish the client with GitHub Actions and Pages

**Owner decision.** Publish Flight Sandbox at `flight.ryanbeatty.net` via GitHub Actions and GitHub Pages, using the sibling projects' npm workflows as the model. Keep Phase 7 on hold.

**AI decision.** Publish the built client and run the existing Node room server on a separate HTTPS hostname, proposed as `flight-api.ryanbeatty.net`. Configure the client endpoint at build time and allow the exact Pages origin on the server. Local builds use their existing same-origin connection. A Cloudflare Tunnel can expose the loopback server without opening inbound ports. [Deployment guide](../guides/deployment.md#publish-to-flightryanbeattynet)

**Follow-up.** ADR 10 records the move to Cloudflare Workers Free for the public room service. [Room hosting decision](10-cloudflare-room-server.md)

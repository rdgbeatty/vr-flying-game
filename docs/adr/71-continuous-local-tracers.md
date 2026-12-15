# ADR 71 — Local tracers during sustained fire

**Owner decision.** After testing [ADR 70](70-projectile-playback.md), the owner requested a visible launch about a foot from the barrel for every round, including sustained fire. This replaces the 1 m start in [ADR 53](53-gun-sights-on-the-bullet-path.md). Keep the halfway rule for very short shots.

**AI decision.** Start at 0.30 m and sweep the near streak from the previous frame's leading edge along the launch cast. A stationary flash left a gap of about 10 m per frame at 72 Hz. Under continuous fire the server can start the next cooldown before a ready snapshot reaches the client. Use the confirmed event to supply any missing launch, accounting for ammunition already spent when choosing the barrel. The simulation and hit decisions stay unchanged. See [preview tests](../../tests/shot-preview.test.ts).

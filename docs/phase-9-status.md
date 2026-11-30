# Phase 9 status — 30 November 2026

Read this page and the [Phase 9 plan](phase-9-plan.md) to pick up Phase 9. Wave 1 is live. Wave 2 is merged on `p9/merge2` and ready for integration review.

## Where each task stands

| Task | Where | State |
| --- | --- | --- |
| 9.1 Solid terrain and obstacles | Branch `p9/terrain`, commit `2f4e4e4`, worktree `~/wt/p9-terrain` | Done and reviewed. Merged in `a33668b`, on `main` and deployed. |
| 9.2 Mission runtime | Branch `p9/runtime`, commit `e2695dd`, worktree `~/wt/p9-runtime` | Done and reviewed. Merged in `8b835aa`, on `main` and deployed. |
| 9.3 Theater layout | `main`: [layout](phase-9-theater.md), [ADR 34](adr/34-theater-layout.md) | **Approved,** without fog. |
| 9.4 Damage, AA guns and respawn | `p9/merge2`, merge `0bef187` | Done. |
| 9.5 Land to rearm and repair | `p9/merge2`, merge `19f2240` | Done. |
| 9.6 Build the theater | `p9/merge2`, merge `d141b98` | Done. |
| 9.7 Cockpit map and waypoints | `p9/merge2`, merge `65f88e7` | Done. |
| 9.8 to 9.10 | — | Open. |

**Wave 1 is live** (29 November 2026): `main` at `1e1162d` is pushed, GitHub Pages deployed, and the Worker runs protocol 17. `/healthz` returned ok and the one-room, two-client production check passed. The merge wired theater units to `Terrain.heightAt`; 116 Node tests pass.

### 9.1 Solid terrain and obstacles (ADR 32, `docs/adr/32-solid-terrain.md` on `p9/terrain`)

**What it does.**
- A shared `Terrain` module in `src/shared/terrain/` provides `heightAt`, `normalAt`, `segmentBlocked` and the obstacle lookup.
- Both islands' ground shapes now live there, so their hills are solid (owner decision 16).
- Aircraft crash into terrain and obstacles. Rounds stop at terrain, bombs land on it, and the glide bomb and auto-lock need a clear line of sight.
- Targets sit on the ground, and the island escort follows the terrain.
- `PROTOCOL_VERSION` goes from 16 to 17.

**Verified.** Typecheck, 110 Node tests and the two-browser regression pass.

**Measured.**

| Measurement | Result |
| --- | --- |
| `heightAt` | 0.09 µs |
| `segmentBlocked` over 480 m | 4.5 µs |
| Full grid for a 16 km map | 170 ms to build, 4.7 MB |
| Room step with 200 rounds in flight | 0.23 ms median, 0.42 ms p95 |

The largest full snapshot with 80 targets was 53 KB. The 9.2 change to send only changed units replaces that path.

**Review notes.**
- The Outer Island screenshot looks unchanged.
- The [Starter Island screenshot](phase-9-evidence/terrain-starter-island.png) was retaken on `p9/merge` with the Trainer held about 150 ft above the ground, facing the east hillside in the browser's VR emulator. Visual review is pending.

### 9.2 Mission runtime (ADR 33, `docs/adr/33-mission-runtime.md` on `p9/runtime`)

**What it does.**
- A theater mission is a TypeScript generator script on `MissionApi`: `spawn`, `despawn`, `inZone`, `groupDestroyed`, `progress`, `stage`, `achieve`, `score`, `complete` and `fail`, with `until` and `waitTicks` helpers.
- It runs as a new `scripted` objective. Unit behaviors are `hold`, `route`, `orbit` and `approach`.
- An `objective` reward bucket pays once for each primary or secondary objective.
- Snapshots send only health changes and moving units, per connection. The client draws units in instanced batches.
- A practice theater mission on Starter Island covers every API call.
- It also moves `PROTOCOL_VERSION` to 17.

**Verified.** Typecheck, 108 Node tests and the two-browser regression pass.

**Measured.**

| Measurement | Result |
| --- | --- |
| Room step with 80 units, 30 moving | 0.007 ms median, 0.46 ms max |
| Largest full snapshot | 5.3 KB |
| Stereo draw calls with the 80 units in view | 156, up from 146 |

**Integration.** The server's unit behaviors and the client's reconstruction of stationary units sample the active map's `Terrain.heightAt`. Typecheck, all 116 Node tests and the two-browser regression passed on `p9/merge`.

### 9.3 Theater layout

- **Hollow Coast,** 14 × 10 km. The layout, the prototype height function and the measured firing windows are in [phase-9-theater.md](phase-9-theater.md).
- **Main finding:** weapon reach (gunner 480 m, pilot 360 m) limits how deep a valley can be. The Gorge is 300 m deep. Crossing it gives a gunner 8 s of view, flying along it 15 s, flying inside it 21 s, and orbiting outside it 0 s.

## Owner decisions, 29 November 2026

Recorded as owner decisions 17 to 19 in the [plan](phase-9-plan.md#owner-decisions) and in [ADR 34](adr/34-theater-layout.md).

| # | Decision | Answer | Goes to |
| --- | --- | --- | --- |
| 1 | Hollow Coast layout | **Approved,** except the fog: draw distant terrain as lower-detail chunks out to the map edge, with no fog | 9.6 |
| 2 | Map name | **Hollow Coast** | 9.6 |
| 3 | Helicopter speed | **About 35 m/s on every map.** A full helicopter flight-model pass comes later | 9.5 |
| 4 | Respawn rule | **Approved, with three lives on Standard:** Standard fails at the 3rd loss, Hard at the 2nd, Relaxed never | 9.4 |

AI decisions recorded for visibility, needing no approval:
- **AA range is about 700 m,** not the 1.2 km first proposed, so crews can fight back.
- **Wave 1 ships as protocol 17.** Both wave 2 protocol tasks (9.4, 9.5) move it to 18, and the wave 2 merge keeps 18.

## Wave 2 runs

| Run | Agent | Branch and worktree | Based on | Ports (preview, dev) |
| --- | --- | --- | --- | --- |
| Wave 1 merge | Codex | `p9/merge`, `~/wt/p9-merge` | `main` | 8443, 8081 |
| Wave 2 merge | Codex | `p9/merge2`, `~/wt/p9-merge2` | `main` | 8443, 8081 |
| 9.5 Land to rearm and repair, helicopter speed | Codex | `p9/service`, `~/wt/p9-service` | `p9/terrain` + `main` | 8462, 8192 |
| 9.6 Build the theater | Claude | `p9/theater`, `~/wt/p9-theater` | `p9/terrain` + `main` | 8463, 8193 |
| 9.4 Damage, AA guns and respawn | Codex | `p9/damage`, `~/wt/p9-damage` | `p9/merge`, after the merge | 8464, 8194 |
| 9.7 Cockpit map and waypoints | Claude | `p9/map`, `~/wt/p9-map` | `p9/merge`, after the merge | 8465, 8195 |

The wave keeps protocol 18. Friendly service points repair health and supply ammunition, and theater losses respawn at the nearest friendly point for the airframe. Hollow Coast uses the rectangular flight boundary and its map shows the roads, river, Millbridge and service points. Both practice sorties are available. [ADR 42](adr/42-wave-2-integration.md)

Typecheck, all 141 Node tests and the two-browser regression passed. With two servicing aircraft, two crews and 80 targets, the server step took 0.0019 ms median and 0.0056 ms p95, with a largest JSON snapshot of 4,156 bytes. In the 80-unit Hard AA benchmark, the step took 0.0082 ms median and 0.0147 ms p95, with a largest recipient snapshot of 6,259 bytes.

IWER captures used scripted starting positions and the live simulation. The flak shot was about 445 m from the gun. The Pad Seven capture followed a simulated landing and sampled service at 38%. Visual review is pending. [Coast map](phase-9-evidence/merge2-coast-map.png) · [Needles](phase-9-evidence/merge2-needles.png) · [Flak](phase-9-evidence/merge2-flak.png) · [Pad Seven](phase-9-evidence/merge2-pad-seven.png)

For headset playtesting after review and deployment, open Sandbox with `?practice`. In **Hollow Coast free flight**, check the cockpit map, fly through the Needles, land a fixed-wing aircraft at Ridge Strip and land the Kestrel on Pad Seven. In **Theater runtime practice**, check the incoming-flak cue, respawn fade and boundary handoff. [Physical-headset checks](../IMPLEMENTATION_STATUS.md#open-physical-headset-checks)

## Running Codex: what worked

- **The first attempt** ran two tasks in parallel on `gpt-6.2-astra` at high effort. It used a whole 5-hour window in 8 minutes and moved the weekly counter from 82% to 98%. The owner has since switched `~/.codex/config.toml` to `gpt-6.2-sol`.
- **The second attempt** ran one task at a time on Sol, each with a short brief that named the exact plan lines and the changed files. 9.1 used about 10% of the 5-hour window and 2% of the week. 9.2 used another 10% and about 1%. The briefs are in `~/wt/briefs/`, and the sequential runner is `~/wt/p9-resume.sh`. Use the same pattern for wave 2.
- Have Codex save screenshots to `docs/phase-9-evidence/` without viewing them; Claude reviews them. The rate-limit fields in `~/.codex/sessions/<date>/*.jsonl` show usage as a run goes.

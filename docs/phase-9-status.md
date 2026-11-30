# Phase 9 status — 30 November 2026

Read this page and the [Phase 9 plan](phase-9-plan.md) to pick up Phase 9. Waves 1 and 2 (tasks 9.1 to 9.7) are live. Next is wave 3: 9.8 (Claude) and 9.9 (Codex), after the owner's headset playtest of wave 2.

## Where each task stands

| Task | Where | State |
| --- | --- | --- |
| 9.1 Solid terrain and obstacles | `main`, merge `a33668b` | Done, deployed. |
| 9.2 Mission runtime | `main`, merge `8b835aa` | Done, deployed. |
| 9.3 Theater layout | `main`: [layout](phase-9-theater.md), [ADR 34](adr/34-theater-layout.md) | **Approved,** without fog. |
| 9.4 Damage, AA guns and respawn | `main`, merge `0bef187` | Done, deployed. |
| 9.5 Land to rearm and repair | `main`, merge `19f2240` | Done, deployed. |
| 9.6 Build the theater | `main`, merge `d141b98` | Done, deployed. |
| 9.7 Cockpit map and waypoints | `main`, merge `65f88e7` | Done, deployed. |
| 9.8 to 9.10 | — | Open. |

**Wave 2 is live** (30 November 2026): `main` at `76a6941` is pushed and GitHub Pages deployed. The Worker runs protocol 18, with a 106 ms startup time. `/healthz` returned ok and the one-room, two-client production check passed. Typecheck and 141 Node tests pass, and the two-browser regression passed locally. All Phase 9 worktrees and branches are removed; screenshot and probe drivers are kept in the gitignored `.iwsdk/scripts/`. Hollow Coast is flown with `?practice` → **Hollow Coast free flight**.

**For the owner's headset playtest of wave 2:**
- **Hollow Coast:** frame time on Quest 2 and 3, LOD popping at about 300 and 900 m, tile cracks, distant shimmer, and the 1–2 s terrain build after choosing the mission (a Web Worker build is a possible follow-up).
- **The cockpit map:** readable in the headset? Is the 5 Hz track-up redraw smooth enough? Retry moved from M to T on desktop (AI decision).
- **Flak:** the shells are 1.2 m wide orange streaks. Check that they can be seen and dodged at 300–700 m; they may need to be larger or brighter. The smoke is chunky dark puffs.
- **Helicopter:** 35 m/s cruise, landing on pads and slopes, servicing.

**Wave 1 went live** (29 November 2026): `main` at `1e1162d` is pushed, GitHub Pages deployed, and the Worker runs protocol 17. `/healthz` returned ok and the one-room, two-client production check passed. The merge wired theater units to `Terrain.heightAt`; 116 Node tests pass.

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

## Wave 2 runs (done)

9.5 and 9.6 started from `p9/terrain` in parallel with the wave 1 merge; 9.4 and 9.7 started from the merge. Codex ran the merges and 9.4 and 9.5; Claude subagents ran 9.6 and 9.7. Then Codex merged wave 2 on `p9/merge2` and joined the seams: health repair at service points, respawn at the nearest friendly service point, Hollow Coast's service points (North Field is enemy), the rectangular play area, the map's roads, town, river and AA rings, and trees kept out of obstacles. Claude fixed one 9.4 bug in review: a 6 m hit burst filled the cockpit when your own aircraft was hit.

Usage: the two Claude subagents together used about 750k tokens and hit the owner's 5-hour Claude limit once; they resumed after the reset. Codex used about 85% of one 5-hour window for the merge, 9.4 and 9.5, then 22% of the next for the wave 2 merge.

## Running Codex: what worked

- **The first attempt** ran two tasks in parallel on `gpt-6.2-astra` at high effort. It used a whole 5-hour window in 8 minutes and moved the weekly counter from 82% to 98%. The owner has since switched `~/.codex/config.toml` to `gpt-6.2-sol`.
- **The second attempt** ran one task at a time on Sol, each with a short brief that named the exact plan lines and the changed files. 9.1 used about 10% of the 5-hour window and 2% of the week. 9.2 used another 10% and about 1%. The briefs are in `~/wt/briefs/`, and the sequential runner is `~/wt/p9-resume.sh`. Use the same pattern for wave 2.
- Have Codex save screenshots to `docs/phase-9-evidence/` without viewing them; Claude reviews them. The rate-limit fields in `~/.codex/sessions/<date>/*.jsonl` show usage as a run goes.

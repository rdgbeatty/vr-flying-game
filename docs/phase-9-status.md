# Phase 9 status — 29 November 2026

To pick up Phase 9 in a new session: read this page, then the [Phase 9 plan](phase-9-plan.md). Wave 1 (tasks 9.1, 9.2 and 9.3) is built. Two things are needed before wave 2: the owner decisions below, and merging wave 1.

## Where each task stands

| Task | Where | State |
| --- | --- | --- |
| 9.1 Solid terrain and obstacles | Branch `p9/terrain`, commit `2f4e4e4`, worktree `~/wt/p9-terrain` | Done and reviewed. **Not merged.** |
| 9.2 Mission runtime | Branch `p9/runtime`, commit `e2695dd`, worktree `~/wt/p9-runtime` | Done and reviewed. **Not merged.** |
| 9.3 Theater layout | `main`, commit `3662c90`: [layout](phase-9-theater.md), [ADR 34](adr/34-theater-layout.md) | Proposed. **Waiting for owner approval.** |
| 9.4 to 9.10 | — | Not started. |

Nothing from Phase 9 is pushed or deployed. `main` holds the plan, the layout and the `PLAN.md` revision as local commits.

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
- The Starter Island screenshot was taken at about 900 ft and shows mostly sea. Retake it lower when merging.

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

**Review notes.** Ground height is a placeholder: `groundHeight` in `src/shared/missions/theater/types.ts` returns 0 until it is wired to 9.1's `heightAt` at merge time.

### 9.3 Theater layout

- **Hollow Coast,** 14 × 10 km. The layout, the prototype height function and the measured firing windows are in [phase-9-theater.md](phase-9-theater.md).
- **Main finding:** weapon reach (gunner 480 m, pilot 360 m) limits how deep a valley can be. The Gorge is 300 m deep. Crossing it gives a gunner 8 s of view, flying along it 15 s, flying inside it 21 s, and orbiting outside it 0 s.

## Decisions the owner needs to make

| # | Decision | Blocks | Proposal |
| --- | --- | --- | --- |
| 1 | **Approve the Hollow Coast layout,** or say what to change | 9.6, and so 9.7 to 9.9 | [Layout](phase-9-theater.md) |
| 2 | **The map's name** | 9.6 | Hollow Coast |
| 3 | **Helicopter speed in the theater** | 9.6 and 9.9 mission distances | Keep 24 m/s and keep helicopter legs under 3.5 km, as the layout does. Or raise it to about 35 m/s for every map. |
| 4 | **The respawn rule** | 9.4 | [Plan 9.4](phase-9-plan.md#94-damage-aa-guns-and-respawn): a destroyed aircraft respawns after about 5 s near the nearest friendly airfield, with full health and loadout, and the mission continues. Hard fails at the 2nd loss, Standard at the 4th, Relaxed never. Training keeps its instant reset. |

These AI decisions need no approval and are recorded for visibility:
- **AA range is about 700 m,** not the 1.2 km first proposed, so crews can fight back. [ADR 34](adr/34-theater-layout.md) and the plan's 9.4 brief record it.
- **Wave 1 ships as protocol 17.** Both branches moved to 17, so the merged version stays 17.

## Next steps, in order

1. **The owner answers decisions 1 to 4.** Record decisions 1 to 3 in ADR 34 and decision 4 in the 9.4 brief, as owner decisions.
2. **Merge wave 1** (Codex, per the plan): merge `p9/terrain`, then `p9/runtime`, into `main`.
   - A trial merge conflicts in `package.json`, `src/client/strike-view.ts` and `src/server/strike.ts`.
   - Wire the runtime's `groundHeight` to the map's `Terrain.heightAt`.
   - Keep `PROTOCOL_VERSION` at 17.
   - Run typecheck, `npm test`, the build and the browser regression on ports 8443 and 8081.
   - Retake the Starter Island screenshot low over the hills.
3. **Handoff** (Claude):
   - Review the merged diff.
   - Push `main` and confirm the GitHub Pages deployment.
   - Deploy the Worker with Wrangler, because the protocol changed.
   - Check the health endpoint and run a one-room, two-client check in production.
   - Remove the worktrees and branches.
4. **Wave 2:**
   - 9.5 (Codex) can start right after the merge.
   - 9.4 (Codex) starts once decision 4 is made.
   - 9.6 (Claude) starts once decisions 1 to 3 are made.
   - 9.7 (Claude) follows 9.6.

## Running Codex: what worked

- **The first attempt** ran two tasks in parallel on `gpt-6.2-astra` at high effort. It used a whole 5-hour window in 8 minutes and moved the weekly counter from 82% to 98%. The owner has since switched `~/.codex/config.toml` to `gpt-6.2-sol`.
- **The second attempt** ran one task at a time on Sol, each with a short brief that named the exact plan lines and the changed files. 9.1 used about 10% of the 5-hour window and 2% of the week. 9.2 used another 10% and about 1%. The briefs are in `~/wt/briefs/`, and the sequential runner is `~/wt/p9-resume.sh`. Use the same pattern for wave 2.
- Have Codex save screenshots to `docs/phase-9-evidence/` without viewing them; Claude reviews them. The rate-limit fields in `~/.codex/sessions/<date>/*.jsonl` show usage as a run goes.

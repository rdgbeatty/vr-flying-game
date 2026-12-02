# Roadmap

## Phase 9 headset playtest

Waves 1 and 2 shipped by 30 November 2026. They brought solid terrain, the mission runtime, Hollow Coast, theater damage and respawn, landing and resupply, and the cockpit map. [Release and verification history](archive/phase-9-status-2026-11-30.md) · [Wave 2 integration decision](adr/42-wave-2-integration.md)

**Before wave 3, the owner playtests wave 2 on Quest 2 and Quest 3.** Try both practice entries and check Hollow Coast terrain and frame timing, cockpit map readability, theater damage and flak, and helicopter landing and service. [Open Phase 9 checks](../IMPLEMENTATION_STATUS.md#phase-9-headset-playtest) · [How to launch the practice missions](guides/missions.md#theater-practice)

## Remaining Phase 9 work

| Task | Scope | Assignment |
| --- | --- | --- |
| [9.8 Theater missions](archive/phase-9-plan.md#98-theater-missions-strike-valley-run-close-support-search) | Theater strike, valley run, close air support, and search. | Claude, ADR 39 |
| [9.9 Theater missions](archive/phase-9-plan.md#99-theater-missions-convoys-intercept-supply-run) | Hollow Coast convoy escort and interdiction, intercept, and the helicopter supply run. Rework Starter Island convoy escort so attackers drive into range. | Codex, ADR 40 |
| [9.10 Progression interview](archive/phase-9-plan.md#910-progression-rework-interview) | After playing 9.8 and 9.9, review purchases, challenges, difficulty, losses, mission order, and access to the theater with the owner. The owner chooses whether to implement the result in Phase 9 or write the Phase 10 brief. | Claude with the owner, ADR 41 |

Build around terrain as cover and keep the island missions as the training branch. Theater missions target 10–20 minutes on Standard. Only the valley run imposes an altitude penalty. [Hollow Coast layout and planned routes](phase-9-theater.md)

Free roam, gunner navigation, radar, enemy fighter dogfights, weather, night, and carrier landings are outside Phase 9. A full helicopter handling pass is deferred. [Phase 9 owner decisions](archive/phase-9-plan.md#owner-decisions)

For wave 3, use the worktree and port assignments for tasks 9.8 and 9.9. Codex integrates the branches and Claude reviews and handles the release. Use the task briefs for verification criteria, including the Phase 9 performance measurements, and the current guides for commands. [Task rules](archive/phase-9-plan.md#rules-for-every-task) · [Worktree assignments](archive/phase-9-plan.md#parallel-runs-and-ports) · [Wave handoff](archive/phase-9-plan.md#integration-and-handoff) · [Development and testing](guides/development.md) · [Deployment](guides/deployment.md)

## Earlier playtest follow-ups

- The Bulwark yoke lesson is implemented. Carry forward the proposed short, skippable lessons for new controls and weapons. Use the current bindings when designing them. [Phase 7 lesson brief](archive/phase-7-plan.md#3-make-the-choices-usable-from-a-headset) · [Bulwark lesson decision](adr/19-tandem-gunner-lesson.md)
- Bring the Phase 7 pacing questions to the progression interview. Compare time to first unlock for solo, wingmen, and shared crews, then review content order and whether a gunner should be able to bring a weapon unlock to a crewmate's aircraft. [Phase 7 playtest questions](archive/phase-7-plan.md#details-still-open-for-playtesting)

# Roadmap

## Phase 10 — Polish

Phase 10 polishes what the owner's first two-player Theater strike playtest showed: takeoff and runway handling, what the cockpit says about airfields and objectives, pilot bombing, and gunner weapons. It then reworks progression around places, aircraft, weapons, upgrades and harder versions of missions. Each task brief stands on its own, so a new Claude or Codex session can pick it up. [Phase 10 plan](phase-10-plan.md) · [Progression interview decision](adr/41-progression-interview.md)

| Task | Kind | State |
| --- | --- | --- |
| [10.1 Run stats](phase-10-plan.md#101-run-stats) | Codex | **Live.** [Run export guide](guides/headset-playtest.md#mission-run-stats) |
| [10.2 Takeoff and ground roll](phase-10-plan.md#102-takeoff-and-ground-roll) | Codex | **Live.** [ADR 57](adr/57-takeoff-and-ground-roll.md) · [Headset check](../IMPLEMENTATION_STATUS.md#phase-10-headset-playtest) |
| [10.3 Enemy and friendly airfields in the cockpit](phase-10-plan.md#103-enemy-and-friendly-airfields-in-the-cockpit) | Codex | **Live.** [ADR 58](adr/58-airfield-identification.md) · [Headset check](../IMPLEMENTATION_STATUS.md#phase-10-headset-playtest) |
| [10.4 Gun sights show "on target"](phase-10-plan.md#104-gun-sights-show-on-target) | Codex | **Live.** [ADR 59](adr/59-gun-sight-on-target.md) · [Headset check](../IMPLEMENTATION_STATUS.md#phase-10-headset-playtest) |
| [10.5 What counts at each site](phase-10-plan.md#105-what-counts-at-each-site) | Codex | **Live.** Protocol 24. [ADR 60](adr/60-site-objectives.md) · [Headset check](../IMPLEMENTATION_STATUS.md#phase-10-headset-playtest) |
| [10.6 Line up after service](phase-10-plan.md#106-line-up-after-service) | Claude, owner choice | **Live.** Protocol 23. [ADR 61](adr/61-line-up-after-service.md) · [Headset check](../IMPLEMENTATION_STATUS.md#phase-10-headset-playtest) |
| [10.7 Pilot bombing](phase-10-plan.md#107-pilot-bombing) | Claude, interview | **Live.** Protocol 24. [ADR 62](adr/62-pilot-bombing.md) · [Headset check](../IMPLEMENTATION_STATUS.md#phase-10-headset-playtest) |
| [10.8 Gunner weapons as tools](phase-10-plan.md#108-gunner-weapons-as-tools) | Claude, interview and creative | **10.8.1 range readouts done.** **10.8.2 Seeker live** (protocol 27). **10.8.3 glide stick live** (protocol 28). **10.8.4 designator live** in the Bulwark nose, Kestrel and Portside. **10.8.5 Swift's repeater live** (protocol 29). [ADR 63](adr/63-gunner-tools.md) · [Briefs 10.8.1–10.8.5](phase-10-plan.md#1081-range-readouts) · [Headset check](../IMPLEMENTATION_STATUS.md#phase-10-headset-playtest) |
| [10.9 Progression and economy](phase-10-plan.md#109-progression-and-economy) | Claude, interview and creative | After a playtest with run stats. The 10.8 roster is set, and [its unlocks](phase-10-plan.md#carried-into-109) are waiting for 10.9. |
| [10.10 Theater mission length and pacing](phase-10-plan.md#1010-theater-mission-length-and-pacing) | Claude, interview and creative | **Live.** Protocol 30. Theater strike split, with North Field raid after it; Hollow Coast missions timed at 10–15 minutes for a playtest crew; **Fly next**, a targets-left count, and kill, site and completion moments. [ADR 65](adr/65-mission-pacing.md) · [Headset check](../IMPLEMENTATION_STATUS.md#phase-10-headset-playtest) |
| [10.11 Mission page by place](phase-10-plan.md#1011-mission-page-by-place) | Claude, creative | **Live.** [ADR 66](adr/66-mission-page-by-place.md) |
| [10.12 Enemy airfield look](phase-10-plan.md#1012-enemy-airfield-look) | Claude, creative | **Live.** [ADR 67](adr/67-enemy-airfield-look.md) |
| [10.13 Pilot-seat frame time](phase-10-plan.md#1013-pilot-seat-frame-time) | Claude | **Live.** Protocol 31. Headset model in timing reports, map redraws only in view and when changed, `?map=off` A/B flag. [ADR 68](adr/68-pilot-seat-frame-time.md) · [Headset check](../IMPLEMENTATION_STATUS.md#phase-10-headset-playtest) |
| [10.14 Fixed-wing handling](phase-10-plan.md#1014-fixed-wing-handling) | Codex or Claude | **Live.** Roll rates by airframe, automatic rudder and an Assist bank-hold fix, from the owner's Swift review. In Direct, the throttle leads the trim, so full power flies level and fast; Assist holds the flight path, and so does Direct with the *Direct fly-by-wire* setting (protocol 33). Aircraft start in Direct. [ADR 72](adr/72-fixed-wing-handling.md) · [ADR 73](adr/73-throttle-led-trim-and-flight-path-hold.md) · [ADR 75](adr/75-direct-fly-by-wire-and-damper-reference.md) · [Headset check](../IMPLEMENTATION_STATUS.md#phase-10-headset-playtest) |
| [10.14 follow-up · Pitch and stall recovery](flight-handling-investigation.md#implementation-brief) | Codex or Claude | **Approved for implementation.** The owner reversed the speed-stability requirement. [ADR 76](adr/76-fixed-wing-pitch-and-stall-recovery.md) |
| Headset scene counters | Claude | **Live.** Protocol 32. Draws, triangles, texture uploads, program links and the GPU timer status in headset timing reports. [ADR 74](adr/74-headset-scene-counters.md) |

Codex runs one task at a time because of its usage budget. Claude sessions run the interview and creative tasks with the owner, and release finished tasks one at a time. [How to start a task](phase-10-plan.md#starting-a-task) · [Release](phase-10-plan.md#release)

## Phase 9 headset checks

Phase 9 shipped the Hollow Coast theater, its eight missions, damage and respawn, landing to rearm, and the cockpit map. Protocol 19 is live. The owner has flown Theater strike as a two-player crew. Other missions and the remaining headset checks are still open. [Open headset checks](../IMPLEMENTATION_STATUS.md#phase-9-headset-playtest) · [Phase 9 plan](archive/phase-9-plan.md) · [Wave 3 integration](adr/48-wave-3-integration.md)

Free roam, gunner navigation, radar, enemy fighter dogfights, weather, night, and carrier landings remain outside the current plan. A full helicopter handling pass is deferred. [Phase 9 owner decisions](archive/phase-9-plan.md#owner-decisions)

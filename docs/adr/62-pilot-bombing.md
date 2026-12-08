# ADR 62 — Pilot bombing

**Owner decision.** From the playtest notes ([Phase 10 owner decision 11](../phase-10-plan.md#owner-decisions)): pilots could not see the bomb ring through the cockpit floor, banking 90–120° to drop was "fun to discover but not fun to use", the bomb count was missing, and dropping with **A** felt odd. In the [10.7 interview](../phase-10-plan.md#107-pilot-bombing) on 8 December 2026 the owner chose these three options:
- **Dive delivery.** Bombs carry the aircraft's speed and fall under gravity, so in a dive the green ring sits in the forward view just below the nose. Level drops still work, but the ring stays out of sight.
- **The throttle hand's trigger releases a bomb,** as the stick's fires the gun. A/X on the stick hand stays as a backup.
- **The bomb count and cooldown go on the weapons plate.**

The owner did not choose a floor window, a bomb-sight camera, a forward-view release cue, a fist-smash button or an arming switch.

**AI decision.**
- **The fall.** [`bombLanding`](../../src/shared/weapons.ts) used to place every bomb 82 m ahead, 1.2 s after release. Now it steps the bomb's fall once per tick from the release velocity until it first touches terrain or a solid, for at most 20 s. The server's drop and the cockpit ring share it. A drop's ends and flight time fix the arc, so the client redraws the falling bomb from the existing snapshot fields.
- **Gravity is an arcade 4 m/s².** The first IWER prototype used real gravity, and a 30° dive from 120 m put the ring behind the Bulwark's objective strip. Straight ahead, the pilot sees only about 3° below the line of sight over that strip ([ADR 55](55-glareshield-hud.md)). At 4 m/s², a 30–40° dive from 60–100 m at 70–80 m/s lands 1.5–3.5° below the flight path. The cost is that a level drop from 100 m now falls for about 7 s and lands about 500 m ahead. `bombFlight.gravity` is the one constant to tune after the headset check.
- **The ring.** It leads moving targets over the bomb's fall, using the target velocities the gun sights already track ([ADR 59](59-gun-sight-on-target.md)). It grows with distance so a long drop still shows it.
- **Crew pilots can drop.** Bulwark, Kestrel and Lantern pilots had no BOMB switch ([ADR 29](29-control-panels.md)), and the client sent a drop only from seats with that switch, so their A/X did nothing. `dropAvailable` now decides whether a seat can drop, and the console layout is unchanged.
- **The readout.** The crew pilot's weapons plate reads, for example, **GUN 80 · BOMB 4 · DROP NOW**. It shows **BOMB COOLING** during the 38-tick cooldown.
- **Help text.** The crew screen's Help page and the desktop guide name the throttle trigger and **B**.
- **Unchanged.** The Lantern's payload keeps its own rules, and pilot bombs still need the payload unlock in arcade games.
- **Protocol 24.** Message and snapshot shapes are unchanged. The version goes up so that a client with the old ring cannot join a server with the new fall.

**Verification.**
- Typecheck, 219 Node tests and the two-browser regression on port 8477 passed.
- [`bombing.test.ts`](../../tests/bombing.test.ts) covers:
  - level and hovering drops
  - the dive angles
  - the client's rebuilt arc
  - the fall limit
- Client tests cover the crew pilot's plate, Help page and drop rule.
- The landing step costs 1–35 µs a snapshot in Node. It runs once per drop on the server and adds no per-tick server work. Draw calls are unchanged.
- Emulated Quest 3, Bulwark pilot, held in a 35° dive from 90 m at 70 m/s on Starter Island:
  - [on target](../phase-10-evidence/bombing-dive-on-target.jpg)
  - [weapons plate](../phase-10-evidence/bombing-weapons-plate.jpg)
  - [off target](../phase-10-evidence/bombing-dive-off-target.jpg)
  - [level at 100 m, ring out of sight](../phase-10-evidence/bombing-level-blind.jpg)
  - [released by the throttle hand's trigger](../phase-10-evidence/bombing-throttle-trigger-release.jpg). That bomb destroyed the target.
- The headset check is in [IMPLEMENTATION_STATUS.md](../../IMPLEMENTATION_STATUS.md).

# Game design

Flight Sandbox is an approachable two-player arcade flight game for Quest 2, Quest 3, and desktop browsers. Friends can play on the hosted site or on a LAN, in separate aircraft or as crew aboard one. Either player can choose either role. A new pilot should be able to fly and contribute within minutes, even alongside an experienced crewmate.

## Design priorities

1. **Cooperation.** Give both players useful things to do, whether they fly as wingmen or split pilot and gunner duties.
2. **Tactile VR.** Make sticks, throttles, yokes, and cockpit switches feel natural to reach and operate.
3. **Accessible flight.** Start with assisted handling, forgiving restarts, and optional autopilot. Let players choose more demanding controls.
4. **Readable arcade combat.** Use responsive controls, clear target cues, audible feedback, and visible hits. Use fictional aircraft, robots, drones, vehicles, and installations.
5. **Distinct crew roles.** Give stations independent controls and reasons to cooperate. Let the pilot set up a pass while the gunner tracks the target.
6. **Variety within one game.** Reuse aircraft, seats, weapons, and objectives across missions.
7. **Easy access.** Let friends open a URL and join through a listed game or private invite. Keep hosting at $0 under the project’s hosting rules.
8. **Comfort and performance.** Favor stable frame timing on Quest 2, comfortable views and controls, and support for mixed headset and desktop crews.

## Look

The players fly for the Hollow Coast Air Patrol, a fictional squadron with bright paint and a gull badge. The world is clean, sunny and easy to read, at one time of day. Each aircraft has its own paint and its own cockpit, with classic round dials. The Trainer is old and worn, and later aircraft look newer. Enemies wear charcoal and red. [ADR 87](adr/87-visual-pass.md)

## Scope

The game uses arcade flight and weapons. Photorealistic simulation, replicas of real avionics and weapons, detailed fuel and engine management, and realistic startup procedures are outside scope. Distribution stays browser-based, with small rooms and free hosting. Native app packaging, account systems, automatic public matchmaking, and production-scale infrastructure are outside scope.

The [roadmap](ROADMAP.md) tracks planned work and Phase 9 scope. The [original product plan](archive/PLAN.md) preserves the longer specification and milestone contracts.

# Implementation status

Phases 1–6 are complete. Phase 7 has saved Arcade progression, separate catalogs, a host-led briefing, the Outer Island expansion and unlocks for the existing flagship sorties. Guests can suggest missions and bring their unlocks to the crew. Single-seater versions of the gunner missions and more lessons remain in the [Phase 7 plan](docs/phase-7-plan.md). Earlier verification is in the [status history](docs/archive/implementation-status-2026-11-27.md).

Keep this file to open items. When a check passes, remove it and record the result in the matching ADR or commit message.

## Open physical-headset checks

Run these on Quest 2 and Quest 3 at `https://flight.ryanbeatty.net`. Emulation and desktop browsers cannot settle them.

- **Airframes from the seat (ADR 25).** Sit in every seat: the Trainer, Swift, Bulwark pilot and nose gunner, Portside pilot and port gunner, Lantern pilot and ball gunner, and both Kestrel seats. Look forward, to each side, behind and down. Check that each seat feels inside an aircraft, that nothing near the eyes is uncomfortable or clips when you lean (about 10 cm each way), and that frames, the Bulwark nose ball and the Kestrel rotor do not distract from the forward view. In the Portside, check that the gun sits comfortably below the window, that tracers leave its barrels at every aim including the travel limits, that the scope is readable where it now sits low on the right, and that the pilot and gunner can see each other's seats through the open cabin. Check frame timing in the Lantern and Kestrel, which show the most airframe. [ADR 25](docs/adr/25-airframes-from-the-seat.md)
- **Briefing hub (ADR 23).** In the VR lobby, touch tiles with a fingertip and with each controller tip, then navigate with the thumbstick, **A** and **B**. Check that the panel is within reach while seated and standing, that hands stay visible in front of it, that the trigger never selects, and that aircraft pictures are legible. Fly one shared two-seater and one pair of wingmen, and drop a guest into a flight in progress.
- **Client module split (ADR 15).** Use the VR lobby to create, join, change comfort settings and buy unlocks. Take a seat, hand off with Assisted Crew, and return to the lobby from the lap tablet. Confirm that menu choices match the desktop page after exiting VR.
- **Briefing and relaunch (ADR 18).** Run one two-headset mission change, then repeat with a desktop guest. Check controller navigation, legibility, the launch transition, and whether both players can find the same mission and ready up after returning to the briefing. [Playtest steps](docs/guides/headset-playtest.md#play-on-quest-2-or-quest-3-over-wi-fi)
- **Shared unlocks (ADR 21).** A new profile hosts and a veteran joins from a headset. The veteran suggests a mission the host lacks from the VR briefing, the host accepts it, and the new player takes a seat aboard the veteran's aircraft. Check that both players can read **Shared by your crewmate** and the suggestion row. Have the veteran leave in the briefing and confirm the explanation, then choose another mission.
- **Guided weapon auto-lock (ADR 24).** In the Bulwark and Kestrel, use **A/X** to select Pulse or Glide bomb. Check lock box and weapon readout legibility, the lock and release tones, and trigger behavior before and after lock. Verify that the pilot sees the same target box and that switching to the turret clears it.
- **Bulwark gunner lesson (ADR 19).** Join a Bulwark crew sortie as a first-time Arcade gunner. Read or skip the lesson and reopen it from the cockpit **HELP** button. Check legibility, reach, and whether the gun stays quiet until the controller is released and pressed again. Have a partner keep flying while you read. [Lesson ADR](docs/adr/19-tandem-gunner-lesson.md)
- **Outer Island (ADR 20).** Unlock the Swift and fly the practice range and the finite sortie, then return to Starter Island on the same invite. Check the scout, the live shield, and the vault shell and exposed core from the cockpit. Record Swift approach time between objectives and frame timing over the coast at cruise speed. Try a solo Assisted Crew run in the Gunship or Bomber and compare unlock pacing with a two-player crew. [Outer Island ADR](docs/adr/20-outer-island-expansion.md)
- **Comfort and reach.** Check seated reach for the stick, throttle, aim grips, nose yoke handles, every cockpit switch and the lap tablet. Repeat with **Stick on left**. Check comfort when banking, climbing, hovering and translating, and during gunner views out the rear, port side and nose glazing.
- **Readability.** Check instruments, mission and ammo displays, target and convoy markers, the port scope at each zoom, and the nose sight optics.
- **Input interruptions.** Interrupt tracking, open the system menu, and release grip or trigger during sustained fire and during a seat handoff. Fire should stop and controls should not jump on regrab.
- **Frame timing.** Record FPS, peak frame time and slow frames from the lap tablet and Meta's Performance HUD for a low pass over water, a convoy escort and a bomber sortie with both players firing. Target stable 72 Hz on Quest 2 and check 90 Hz on Quest 3.
- **Two players.** Fly each mission with two headsets and with a headset plus desktop, swapping roles. Include a pilot disconnect during a helicopter climb and a dropout and rejoin on the target Wi-Fi.
- **Arcade pacing.** Check controller ergonomics in the lobby transition and whether credit rewards and unlock costs feel right over several sorties.
- **Feedback.** Check grab highlights, haptic pulses and strike audio cues.
- **Hosted play.** Confirm headset timing reports arrive in Workers Logs during hosted play.
- **LAN hosting.** When serving over your own Wi-Fi, confirm Quest Browser trusts the certificate, enters VR from the LAN hostname and keeps the WSS room open through firewall or WSL2 forwarding.

## Known limits

- The standard desktop gamepad mapping has not been tested with a physical controller.

# ADR 55 — Pilot status on the glare shield

**Owner decision.** On 2026-12-03, after a headset playtest of the convoy intercept, the owner asked to get mission text out of the pilot's forward view. The floating objective box squeezed long stage sentences sideways and stacked gun and health under them. The heading tape sat in a black box in the middle of the view. The owner approved this layout:
- Objective, weapons and health move onto the glare shield beside ASSIST | PWR.
- **STALL** and the autopilot taking the aircraft back into the flight area go in the middle of the view.
- **HIT CONFIRMED**, flak and **Leaving flight area** take the annunciator's place, where STALL was.
- The heading tape is dropped. The world marks the current waypoint only, and the map tablet gives the direction to it, so the aircraft carries no pointer.
- Mission failed keeps its own popup.
- The autopilot's return reads "Autopilot · returning to flight area". It clears without a message when the pilot gets the controls back.

**AI decision.** [`glareshield.ts`](../../src/client/glareshield.ts) adds three faces to the instrument mount (canvases until [ADR 91](91-painted-letters.md)):
- an objective strip on top of the glare shield, about 5° below eye level
- a weapons plate left of the annunciator
- a health plate right of the annunciator

The annunciator ([`instruments.ts`](../../src/client/instruments.ts)) shows the mode and power until a cue replaces it. Warnings take priority: an approaching stall, then leaving the flight area, then flak. **HIT CONFIRMED** shows in green when nothing else does.

[`hud-alert.ts`](../../src/client/hud-alert.ts) draws **STALL** or the autopilot's return 0.12 m above the line of sight at 1.14 m, which is about 6° up and clear of the gun sight. Nothing is drawn there otherwise.

Text that is too long now shrinks to fit (`fitText` in [`panel-surface.ts`](../../src/client/panel-surface.ts)) before the browser squeezes the letters. The gunner's station display keeps its place. It shows only the rows in use through the texture's repeat, instead of stretching the mesh.

A theater stage may carry `hud`, a short form of its text, and `tally`, which counts destroyed members of a group. The interdiction's stages read, for example, "Stop the column · Lead 1/3 · Any 4/8". The client counts from the unit health it already receives, so **`PROTOCOL_VERSION` stays 19** and the server ignores both fields. The full sentence stays in the briefing, on the map header and in the desktop panel.

The fixed gun reads **GUN** on the plate whatever the airframe calls it, so the Swift's "Arc repeater 72 · Bomb 4" fits. `WaypointCue` is removed. The waypoint diamond from [ADR 38](38-cockpit-map.md) gains its name and distance above it. The diamond and label draw over terrain, because the convoy waypoint at 6 km sat behind ridges.

The pilot seat gains three draw calls for the plates. The heading tape's one is gone, the waypoint label adds one, and the alert adds one only while it is shown.

**Verification.** Typecheck passed, and 187 Node tests passed. Two of them are new: the tally and short text, and the health plate. Emulated Quest views come from a script that overrides the aircraft's pose and state in the snapshots:
- [cruise](../hud-evidence/pilot-cruise.jpg)
- [stall](../hud-evidence/pilot-stall.jpg)
- [approaching stall](../hud-evidence/pilot-approaching-stall.jpg)
- [autopilot return](../hud-evidence/pilot-autopilot-return.jpg)
- [leaving the area at critical health](../hud-evidence/pilot-leaving-area-critical.jpg)
- [Portside gunner display](../hud-evidence/portside-gunner-display.jpg)

Text size and legibility on a physical headset are owner playtest checks.

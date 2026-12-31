# ADR 89 — Dispatch lobby

The slips, lamps and key are replaced by [ADR 98](98-two-desks.md).

**Owner decision.** Implement the approved hangar desk in the game incrementally. Give the relief map and aircraft the front of the desk, with flight slips and readiness on opposite sides. Move a model to a mission and show the chosen aircraft through the windows.

**AI decision.** Reuse the existing room messages, permissions and briefing. A choice made before hosting stays local until the first host snapshot. A drop sends one plan or a guest suggestion. The existing lobby remains available for accessibility, detailed briefings, progression, settings and mid-flight joins. The desk occupies a separate space in the same world and only appears outside flight.

**AI decision, 26 December: draw it like the rest of the game.** The desk adds no scene lights, because one light makes every shader compile again at launch. It uses the [visual pass](87-visual-pass.md) paint. Still parts are joined into one mesh for each finish, all lettering is one picture, and miniatures are thinned copies of the flying models. The flight's shaders are compiled with the desk out of the scene. The desk went from 427 draws and 411,000 triangles in view to 48 and 165,000, and from 10 shader programs compiled at launch to none.

**AI decision, 26 December: real places on the relief.** The map is carved from each mission's own terrain, with pegs at its targets and a dotted way from the home runway. Signs stand behind the land in sheets of three, grouped by place.

**AI decision, 26 December: answer at the desk.** A locked mission or aircraft, a seat or a key that will not turn says why on the plate beside it. A miniature held over a sign shows a refusal before it is let go. Slips show listed games. A guest's drop lies on the map as a suggestion the host accepts or the guest withdraws. Trading seats with a crewmate takes two presses, because the server does it at once.

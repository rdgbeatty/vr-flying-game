# ADR 102 — Touch an aircraft to swap it, grab it to carry it

**Owner decision, 1 January 2027.** This replaces "picking up an aircraft selects it" from [ADR 99](99-back-to-the-desk.md). That left the player with an aircraft in the hand that was already selected, so carrying it did nothing.

- **Touched on the shelf,** an aircraft changes places with the one on the map. Its stand is left empty, and the other flies back to its own.
- **Picked up,** it selects nothing until it is put on a mission. Then it sends the other one home. Let go anywhere else it goes back to its stand, and the plan stays as it was.

**AI decision: the toy shows which of the two it is.** It stays on its stand under a closed hand until the hand has pulled 5 cm, and then comes off with a click. A release before that is a touch, and after it a drop, even back at the stand. There is no timer. Brushing past with an open hand does nothing.

**AI decision: a player's own aircraft is in one place at a time.** ADR 99 had a second copy on the map so that no stand was ever empty.

- The empty stand stays lit green, because the map may be out of view behind the player.
- While the planned mission's map is rolled up in the bin, the aircraft waits on its stand. Otherwise it could not be put on a mission of the map that is out. It flies back when its own map is laid down again.
- A guest's own aircraft is off the shelf too while it stands on the map as a suggestion.
- A friend's aircraft is the exception. The one on the map is theirs, and the one on this shelf is for sale, so it stays where it can be carried to the till.
- An aircraft that is for sale says BUY FIRST when it is touched.
- The big aircraft outside still shows what is in the hand, and goes back when that is let go.

**Owner decision, later the same day.** A toy in the hand fires its guns with the trigger, with rounds to see, and drops a bomb with A. It was the first thing the owner tried.

**AI decision: how it plays.** Rounds leave the toy where the real aircraft's gun is, at that gun's rate. The Portside has no gun in the nose, so its side guns fire. There is no end of either. (Every toy had a bomb at first. [ADR 103](103-toy-throw.md) gives the Kestrel rockets and the Portside its cannon.) A bomb keeps the speed of the hand, so it can be thrown. The desk, the map, the cabinet and the floor stop both, and nothing is damaged. The trigger fires only while the grip holds the toy, since either can pick one up. X does it for a toy in the left hand. The friend does not see the shots, because that would need a change to the server.

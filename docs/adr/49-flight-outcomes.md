# 49 Flight outcomes in the cockpit

**Replaced in part in VR.** After a win the popup offers **Continue Flying** and **Return to Hangar**. A lost mission goes back to the dispatch desk by itself ([ADR 99](99-back-to-the-desk.md)).

**Owner decision.** Give completion a dimmed cockpit popup with **Continue Flying** and **Return to Menu**. Show the cause of an aircraft loss and a countdown while the aircraft is frozen. A mission-ending loss shows **Mission Failed** with the available retry and menu actions. Training keeps its immediate reset.

**AI decision.** The room keeps simulating aircraft in a successful debrief while the mission result and rewards stay final. Each player dismisses the completion popup independently. After completion, aircraft can still respawn without adding losses to the debrief. During a mission, the displayed cause and countdown come from the aircraft snapshot, so both seats see the same result and recover on the same server tick. [Architecture](../ARCHITECTURE.md)

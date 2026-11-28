# ADR 14 — Join listed games from inside VR

**Owner decision.** Give players a **Create game** and **Join game** flow so they can play together without typing or copying an invite code in a headset.

**AI decision.** List games by default in the new creation menu and let the host choose **Invite only**. Publish occupied, listed games on demand through the existing WebSocket room server shared by Node and the Cloudflare Worker. The server validates visibility and capacity at join time. Existing invite URLs and codes still work, including for invite-only games. [Play on Quest](../guides/headset-playtest.md#play-on-quest-2-or-quest-3-over-wi-fi)

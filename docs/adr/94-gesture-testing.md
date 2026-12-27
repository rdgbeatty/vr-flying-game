# ADR 94 — Test gestures in the emulator

**Owner decision.** Investigate and improve agents' ability to test reach, touch and grab-and-move before changing how the dispatch desk works.

**AI decision.** Use the existing IWSDK emulator for both interactive commands and a [repeatable browser test](../guides/gestures.md). Request hand tracking only in emulated development sessions. Supply live targets from the game's hit boxes, canvas tile layout and rendered controls, which the SDK's default target list misses. Keep the head fixed and measure delivered poses, visible movement and room messages. Keep the published game's input policy and the owner's physical comfort checks intact.

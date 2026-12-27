# ADR 91 — Cockpit text from letters painted once

**Owner decision.** On 26 December 2026 the owner approved fixing the ammunition display, so firing doesn't cost frames.

**Why.** The weapons plate was a canvas. Each round fired repainted it and sent the whole picture to the graphics chip. In a recorded battle the Lantern and Kestrel ran at 68 fps instead of 72, and [an earlier test](../quest-evidence/release.md#isolating-the-combat-hitches) had traced most of that loss to this display.

**AI decision.** [`lettering.ts`](../../src/client/lettering.ts) paints each letter once into a picture that every sign shares. A sign is a set of tiles, and new text only changes the tiles, which is a few kilobytes. It extends the idea of [ADR 84](84-flight-readout-atlas.md) from digits to words, in proportional type. A letter outside the usual set is painted, and the picture sent again, the first time a sign needs it.

The three glare-shield plates and the gunner's mission sign use it. Their layout, colours and type sizes stay the same, and each is still one draw call. Use it for any cockpit text that changes in flight. [ADR 92](92-less-work-each-frame.md) added the annunciator and the waypoint label.

**Result.** On a Quest 3 at 72 Hz, in the same recorded battle:

| Lantern pilot | Before | After |
| --- | --- | --- |
| Frames a second, two passes | 67.9, 67.9 | 71.2, 70.2 |
| Frames that took over 20 ms, both passes | 106 | 22 |

Level flight didn't change. One stall of 172 ms fell in the second pass. Stalls that long also appeared, rarely, [before this change](../quest-evidence/release.md#rare-stalls). They are [memory cleanup in the probe's development copy](../quest-evidence/late-frames.md#memory-cleanup), and the published game doesn't have them. In a browser, firing about 50 rounds sent the old plate 18 times and the new one never. Local report: `quest-probe-1798340446169.json`.

A later run confirmed the other two gun aircraft. The Kestrel went from 67.8 to 71.6 fps in battle. The Bulwark reached 71.5, against 68.5 before the visual pass.

**What remained.** The warning panel, the waypoint label, the horizon and the map still repainted whole pictures, and [they caused most of the late frames that were left](../quest-evidence/late-frames.md). [ADR 92](92-less-work-each-frame.md) fixes those. The gunners' seats are not measured.

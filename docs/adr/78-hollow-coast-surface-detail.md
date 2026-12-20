# ADR 78 — Surface detail for low flight over Hollow Coast

**Owner decision.** Add detail to Hollow Coast's plain surfaces to help pilots judge altitude.

**AI decision.** Keep the [tiled terrain and baked lighting](37-theater-build.md). The [ground material](../../src/scene-assets/hollow-coast-ground.ts) reads one additional [texture](../../src/scene-assets/hollow-coast-detail.ts) with separate channels for grain, broad patches, crop rows and ripples. A fixed scale in metres gives pilots consistent visual cues over land and water. Height breaks up the long faces of cliffs with rock layers. Mipmaps and a distance fade keep the repeating pattern from overwhelming distant landmarks. This adds shading work and 768 KiB of texture data including mipmaps, with no new geometry or draws. The [scenery test](../../tests/scenery.test.ts) checks the tile edges and average colour. Headset frame time and ease of judging height still need a physical playtest.

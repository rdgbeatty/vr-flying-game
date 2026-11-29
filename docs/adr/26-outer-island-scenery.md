# ADR 26 — Rebuild Outer Island scenery

**Owner decision.** Add textures and improve Outer Island's appearance, including the flicker on large ground surfaces.

**AI decision.** Use one textured terrain mesh per island, with grass, rock, sand, and range clearings blended into its surface. The ocean shares the terrain's coastline, and the runway occupies a cutout at its simulation height with markings built into its asphalt texture. This removes the overlapping ground layers and keeps the added scenery deterministic. Both Outer Island missions use the same scenery and keep their existing targets and flight rules. [Outer Island asset](../../src/scene-assets/outer-island.scene-asset.ts) · [Surface regression test](../../tests/scenery.test.ts)

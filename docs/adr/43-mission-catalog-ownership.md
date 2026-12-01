# ADR 43 — Mission catalog ownership

**AI decision.** Define each mission ID once as a key in the mission catalog and derive the picker order from its declaration order. The catalog keeps the existing order and checks each mission definition, including its unlock prerequisite. The plan reader and profile loader use the same list, preserving wire IDs and saved clears. [Catalog](../../src/shared/missions/catalog.ts) · [Catalog tests](../../tests/catalog.test.ts)

**AI decision.** Give the two-browser regression a `separate-aircraft` selector. It uses the same startup, assertions and teardown as the full run. The default run keeps the progression scenarios together so their unlocks carry across scenarios. [Development guide](../guides/development.md#test-and-develop)

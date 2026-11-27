# Source notes

- `shared/` is pure and deterministic. It has no DOM and no Three.js, and it runs in the browser, in Node and in the Worker. `server/` never imports `client/`.
- Node runs `shared/`, `server/`, the tests and the pure client modules by stripping types. Mark type-only imports with `import type`. Do not use parameter properties, enums or namespaces there.
- The pure client modules have no DOM and no `@iwsdk/core` imports, so `tests/client.test.ts` can cover them: `session.ts`, `seat-context.ts`, `settings.ts`, `cockpit-actions.ts`, `flight-text.ts` and `lobby/lobby-text.ts`. Put lobby, permission and HUD-text rules there, not in views.
- Views read state; they do not own it. Server state lives in `ClientSession`, preferences and sandbox choices in `Store`s, and seat permissions in `SeatCapabilities`. The desktop page and the VR menu call the same session methods.
- The app has one ECS system, `FlightSystem` in `client/game.ts`, and no custom components yet. Any new component must be declared in a system-free module and listed in `components.ts`.
- Procedural asset prototypes stay parentless and immutable after registration. Placed clones share geometry and materials, so never dispose them from a clone. Reuse materials within a module, and keep `castShadow` off unless a grounded focal mass needs it.
- Full ECS and asset-manifest reference: [docs/reference/iwsdk-src-guide.md](../docs/reference/iwsdk-src-guide.md).

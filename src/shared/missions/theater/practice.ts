import type { Vec3 } from '../../flight-math.ts';
import { armoredTruck, hardenedBunker, heavyFlak, hiddenFlak, mobileFlak } from './places.ts';
import type { TheaterData, Unit } from './types.ts';

const relay = { label: 'Relay', position: [-60, 0, -150] as Vec3 };
const approach = { label: 'Range entrance', position: [-63, 43, 8] as Vec3 };
const road: Vec3[] = [[-155, 0, 90], [-155, 0, -220], [-105, 0, -320]];
const airway: Vec3[] = [[50, 62, 60], [50, 72, -270], [175, 105, -430]];
const units: Unit[] = [];
function add(group: string, kind: Unit['kind'], position: Vec3, behavior: Unit['behavior'] = { kind: 'hold' },
  options: Partial<Unit> = {}) {
  units.push({ id: group + '-' + units.length, group, kind, position, behavior, health: 24, points: 5, ...options });
}
add('relay', 'unarmored', relay.position);
add('bonus', 'armored', [-92, 0, -120]);
for (let i = 0; i < 48; i++) {
  add('depot', i % 4 === 0 ? 'bunker' : 'unarmored', [-140 + (i % 8) * 22, 0, -200 - Math.floor(i / 8) * 26]);
}
for (let i = 0; i < 20; i++) {
  add('column', 'vehicle', road[0], { kind: 'route', route: 'road', speed: 7, offset: -i * 12 });
}
for (let i = 0; i < 8; i++) {
  add('patrol', 'air', airway[0], { kind: 'route', route: 'airway', speed: 18, offset: -i * 19 });
}
add('patrol', 'air', [35, 72, -200], { kind: 'orbit', center: [0, 72, -200], radius: 35, speed: 14, phase: 0 });
add('patrol', 'air', [-80, 66, -100], { kind: 'approach', destination: [-55, 80, -500], speed: 15 });
add('aa', 'armored', [-122, 0, -91], { kind: 'aa' });
// One of each Veteran enemy (ADR 64), east of the range. They appear once a crew flies through the proving ground.
const provingRoad: Vec3[] = [[95, 0, -60], [95, 0, -260]];
const proving: [Unit['kind'], Vec3, Partial<Unit>][] = [
  ['armored', [150, 0, -190], heavyFlak],
  ['armored', provingRoad[0], mobileFlak('proving', [0, 0.5, 1], 12, 8)],
  ['armored', [60, 0, -110], hiddenFlak],
  ['armored', [125, 0, -120], armoredTruck],
  ['bunker', [130, 0, -250], hardenedBunker],
];
for (const [kind, position, options] of proving) add('proving', kind, position, undefined, options);

export const practiceTheater: TheaterData = {
  units,
  groups: Object.fromEntries(['relay', 'bonus', 'depot', 'column', 'patrol', 'aa', 'proving'].map(id => [id, { site: 'range' }])),
  sites: { range: relay }, routes: { road, airway, proving: provingRoad },
  airfields: { home: { label: 'Starter airstrip', position: [0, 0, 0] } },
  zones: { entrance: { center: approach.position, radius: 35 }, abort: { center: [180, 43, 30], radius: 35 },
    proving: { center: [110, 90, -330], radius: 90 } },
  stages: {
    ingress: { text: 'Fly through the range entrance', waypoints: [approach] },
    strike: { text: 'Destroy the relay', waypoints: [relay] },
    convoy: { text: 'Watch the column advance toward the bend', hud: 'Watch the column advance', waypoints: [{ label: 'Road bend', position: road[1] }] },
  },
  objectives: { relay: 'primary', convoy: 'primary', bonus: 'secondary' },
};

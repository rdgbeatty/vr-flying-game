import { airstrip } from '../runway.ts';
import { outerTargets } from '../missions/outer-island.ts';
import { hill, pad, smoothstep } from './shapes.ts';
import type { Obstacle, TerrainDefinition } from './index.ts';

export const seaLevel = -5;
export const islandCenterZ = -130, grassRadius = 615, islandStretch = 1.12;
export const beachRadius = 658, beachHeight = -1.8;
export const outerRunway = { ...airstrip, x: 475, z: 135, length: 620, width: 43 };

const starterHills = [hill(-302,-381,93,28), hill(385,-245,118,35), hill(-390,52,78,23), hill(235,-562,74,22)];
const outerHills = [
  hill(-435,353,205,52), hill(-492,-125,247,79), hill(448,-692,260,89), hill(-378,-983,218,78),
  hill(36,-1126,238,64), hill(1430,-1090,209,97), hill(-1240,-652,193,63),
];
const runwayPad = (r: typeof airstrip) => pad(r.x, r.z, r.width+32, r.length+32, 0, 16);
const starterPad = runwayPad(airstrip), outerPad = runwayPad(outerRunway);

// Keep the convoy road level through the toe of the northwest hill.
const convoyRoad = pad(-233, -101, 40, 454, 0, 16);
export const starterTerrain: TerrainDefinition = {
  extent: 1024, seaLevel,
  elevation(x, z) {
    const r = Math.hypot(x, (z-islandCenterZ)/islandStretch);
    if (r > beachRadius) return seaLevel;
    if (r > grassRadius) return beachHeight;
    let y = 0;
    for (const stamp of starterHills) y = stamp(x,z,y);
    return convoyRoad(x, z, starterPad(x, z, y));
  },
};

export const outerLandmasses = [
  { name: 'Outer Island mainland', x: 0, z: -285, width: 880, length: 1240, phase: 0.6, airfield: true },
  { name: 'Lighthouse island', x: 1420, z: -990, width: 340, length: 590, phase: 2.1, airfield: false },
  { name: 'West skerry', x: -1220, z: -620, width: 270, length: 365, phase: 4.1, airfield: false },
] as const;

export const coastCore = 0.60;
export const coastEdge = (angle: number, phase: number) => 1 + 0.08*Math.cos(3*angle+phase) +
  0.04*Math.sin(5*angle) + 0.018*Math.sin(9*angle+phase);

export const outerTerrain: TerrainDefinition = {
  extent: 2048, seaLevel,
  elevation(x, z) {
    for (const site of outerLandmasses) {
      const u = (x-site.x)/site.width, v = (z-site.z)/site.length;
      const square = Math.max(Math.abs(u), Math.abs(v));
      if (square > 1.14) continue;
      let coast = 0;
      if (square > coastCore) {
        // Invert the renderer's radial interpolation between its square core and the shoreline.
        const r = Math.hypot(u,v), inner = r*coastCore/square;
        const edge = coastEdge(Math.atan2(v,u), site.phase);
        if (r > edge) continue;
        coast = (r-inner)/(edge-inner);
      }
      let y = 0;
      for (const stamp of outerHills) y = stamp(x,z,y);
      y = y*(1-smoothstep(0.62,0.88,coast)) + seaLevel*smoothstep(0.72,1,coast);
      return site.airfield ? outerPad(x,z,y) : y;
    }
    return seaLevel;
  },
};

const box = (id: string, x: number, z: number, width: number, length: number, bottom: number, top: number): Obstacle =>
  ({ id, kind: 'box', x, z, width, length, bottom, top });
export const starterObstacles: Obstacle[] = [
  ...[54,22,-10].flatMap(z => [box('hangar-'+z,85,z,24,20,0,11), box('roof-'+z,85,z,27,23,10,12)]),
  ...[[-120,-188],[280,122],[95,-452]].flatMap(([x,z]) =>
    [box('beacon-'+x,x,z,8,8,0,28), box('beacon-cap-'+x,x,z,10,10,25.5,32.5)]),
];
export function outerObstacles(lighthouseBase: number): Obstacle[] {
  return [
    ...[90,129,168].map(z => box('hangar-'+z,389,z,24,25.4,0,12.9)),
    ...outerTargets.map(({ id, position: [x,,z] }): Obstacle =>
      ({ id: 'mast-'+id, kind: 'cylinder', x: x+70, z, radius: 2.8, bottom: 0, top: 26.3 })),
    { id: 'lighthouse', kind: 'cylinder', x: 1433, z: -937, radius: 7.1, bottom: lighthouseBase-2, top: lighthouseBase+53.1 },
  ];
}

import { Group } from '@iwsdk/core';
import { rolePaint } from '../look/paint-material.ts';
import { box } from './geometry.ts';

const consolePaint = rolePaint('dash', 0x172426);

// Seat-local fittings that hold the gunner's switches and scope: eyepoint at the origin, station forward along
// negative Z. Each airframe's cabin, with its windows and frames, is part of its exterior model.
export const gunnerStations = new Group();
gunnerStations.name = 'Gunner station interiors';

function station(name: string) {
  const group = new Group();
  group.name = name;
  gunnerStations.add(group);
  box(group, [0.97, 0.085, 0.27], consolePaint, [-0.09, -0.53, -0.55], 'Low control console');
  return group;
}

const gunship = station('Port gunship station');
box(gunship, [0.30, 0.05, 0.36], consolePaint, [0.52, -0.50, -0.40], 'Scope shelf').rotation.y = -0.85;
station('Helicopter glazing');

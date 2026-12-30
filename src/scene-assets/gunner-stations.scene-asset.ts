import { Group } from '@iwsdk/core';
import { gunnerDash } from './dash-scope.scene-asset.ts';

// What stands round a gunner's seat besides the cabin, which is part of the aircraft's exterior model: seat-local, with the
// eyepoint at the origin and the station forward along negative Z.
export const gunnerStations = new Group();
gunnerStations.name = 'Gunner station interiors';

const kestrel = new Group();
kestrel.name = 'Helicopter glazing';
gunnerStations.add(kestrel);
gunnerDash(kestrel);

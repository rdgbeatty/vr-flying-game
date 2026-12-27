import { Room } from '../../src/server/room.ts';
import { PROTOCOL_VERSION as v, type Snapshot } from '../../src/shared/protocol.ts';
import type { Archetype } from '../../src/shared/aircraft.ts';
import { neutralFlight, SIM_HZ } from '../../src/shared/flight.ts';
import { orientationFromEuler } from '../../src/shared/flight-math.ts';

// Real Room combat, prescribed trajectory. Serialize once on the host rather
// than running simulation on the headset. One clip is reused for all views.
export function strikeClip(archetype: Archetype = 'bulwark') {
  const room = new Room('0123456789', { mode: 'sandbox',
    plan: { mission: 'theater-strike', aircraft: [archetype] } });
  room.begin();
  room.join('pilot');
  if (room.handle('pilot', { v, type: 'claim', seat: 'blue/pilot' }, 0)) throw new Error('No pilot');
  const craft = room['aircraft'].get('blue')!;
  const frames: Snapshot[] = [];
  for (let tick = 0; tick < 16 * SIM_HZ; tick++) {
    const now = tick * 1000 / SIM_HZ;
    const state = craft.state;
    state.position = [1500, 535, -1970 - tick * 46 / SIM_HZ];
    state.velocity = [0, 0, -46];
    state.orientation = orientationFromEuler(-Math.atan2(170, 3000 + state.position[2]), 0, 0);
    if (state.model === 'fixed-wing') state.angularVelocity = [0, 0, 0];
    const error = room.handle('pilot', { v, type: 'flight', seq: tick + 1, generation: craft.generation,
      command: neutralFlight(0.55), weapons: { gun: tick % 36 < 17, assist: true } }, now);
    if (error) throw new Error('Combat input failed');
    room.step(now);
    if (tick % 3 !== 2) frames.push(structuredClone(room.snapshot()));
  }
  return frames;
}

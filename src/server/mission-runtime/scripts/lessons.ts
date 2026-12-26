import { rotateVector, type Vec3 } from '../../../shared/flight-math.ts';
import { bombOrRearm, firstBombs, firstFlak, firstStrike, lineUp, timeOnTarget } from '../../../shared/missions/lessons.ts';
import type { TheaterData } from '../../../shared/missions/theater/types.ts';
import type { MissionApi, MissionScript } from '../script.ts';

/** A tip changes once the crew has needed the new one for this long, so it never flickers. */
const settleTicks = 20;
/** Within this angle of the nose, a truck counts as ahead: close enough to be lined up on. */
const ahead = Math.cos(20 * Math.PI / 180);

/** What a lesson's tips depend on. */
interface Flying {
  /** Some aircraft has a live truck ahead, within `range` metres. */
  attacking(range: number): boolean;
  /** Trucks destroyed. */
  kills: number;
  armorLeft: boolean;
  /** Some aircraft has bombs, or gun rounds. */
  bombsLeft: boolean;
  roundsLeft: boolean;
}

/** Completes once every truck is destroyed, and keeps the tip that fits what the crew is doing on the pilot's strip. */
function lessonScript(data: TheaterData, tip: (flying: Flying) => string): MissionScript {
  return function* (api) {
    const groups = Object.keys(data.groups);
    for (const group of groups) api.spawn(group);
    const wanted = Object.values(data.siteObjectives!).filter(({ secondary }) => !secondary).flatMap((site) => site.groups);
    const trucks = wanted.flatMap((group) => api.members(group));
    const armor = trucks.filter((unit) => data.units[unit].kind === 'armored');
    const flying: Flying = {
      attacking: (range) => attacking(api, trucks, range),
      get kills() { return trucks.reduce((count, unit) => count + (api.unitAlive(unit) ? 0 : 1), 0); },
      get armorLeft() { return armor.some((unit) => api.unitAlive(unit)); },
      get bombsLeft() { return api.aircraft.some(({ weapons }) => weapons && weapons.bomb !== 0); },
      get roundsLeft() { return api.aircraft.some(({ weapons }) => weapons && weapons.gun !== 0); },
    };
    let shown = '', waited = 0;
    while (!wanted.every((group) => api.groupDestroyed(group))) {
      const next = tip(flying);
      waited = next === shown ? 0 : waited + 1;
      if (!shown || waited >= settleTicks) {
        api.stage(shown = next);
        waited = 0;
      }
      yield;
    }
    api.achieve('cleared');
  };
}

const nose: Vec3 = [0, 0, 0];
function attacking(api: MissionApi, trucks: readonly number[], range: number) {
  for (const { state: { position: [x, , z], orientation } } of api.aircraft) {
    rotateVector(orientation, 0, 0, -1, nose);
    const level = Math.hypot(nose[0], nose[2]) || 1;
    for (const unit of trucks) {
      if (!api.unitAlive(unit)) continue;
      const [tx, , tz] = api.unitPosition(unit);
      const dx = tx - x, dz = tz - z, distance = Math.hypot(dx, dz);
      if (distance <= range && dx * nose[0] + dz * nose[2] >= ahead * distance * level) return true;
    }
  }
  return false;
}

/** Guns reach 360 m, and a bomb run starts farther out. */
const gunRun = 340, bombRun = 420;
const afterBombs = ({ attacking: near, roundsLeft }: Flying) => !roundsLeft ? 'empty' : near(gunRun) ? 'guns' : 'choice';

export const lessonScripts = {
  'first-strike': lessonScript(firstStrike, ({ attacking: near, kills }) => !kills ? 'aim' : near(500) ? 'walk' : 'again'),
  'line-up': lessonScript(lineUp, ({ attacking: near }) => near(gunRun) ? 'kick' : 'turn'),
  'time-on-target': lessonScript(timeOnTarget, ({ attacking: near, armorLeft }) => !armorLeft ? 'sweep' : near(gunRun) ? 'hold' : 'turn'),
  'first-bombs': lessonScript(firstBombs, (flying) => !flying.bombsLeft ? afterBombs(flying) : flying.attacking(bombRun) ? 'drop' : 'dive'),
  'first-flak': lessonScript(firstFlak, ({ attacking: near }) => near(gunRun) ? 'attack' : 'approach'),
  'bomb-or-rearm': lessonScript(bombOrRearm, (flying) => flying.bombsLeft ? 'bomb' : afterBombs(flying)),
} as const satisfies Record<string, MissionScript>;

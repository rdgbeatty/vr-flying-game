import { aircraftDefinitions, type AircraftDefinition, type Station } from '../shared/aircraft.ts';
import { fittedAircraft } from '../shared/upgrades.ts';
import { crewWeaponLabels, firesRockets, weapons } from '../shared/weapons.ts';
import { mission } from '../shared/missions/catalog.ts';
import { armorUp, outerTargets } from '../shared/missions/outer-island.ts';
import { criticalHealth } from '../shared/missions/theater/damage.ts';
import type { StageTally, TheaterData, TheaterSnapshot } from '../shared/missions/theater/types.ts';
import { KNOTS_PER_MPS } from '../shared/flight-math.ts';
import type { MapDefinition } from '../shared/maps.ts';
import type { AircraftSnapshot } from '../shared/protocol.ts';
import type { StrikeSnapshot } from '../shared/strike.ts';
import type { SeatCapabilities } from './seat-context.ts';

// Text shown on the desktop flight panel and the cockpit mission display.

/** Each friendly asset's health as a percentage, such as " · Fort Lowen 80%". */
function assetText(assets: NonNullable<TheaterData['assets']>, state: NonNullable<TheaterSnapshot['assets']>) {
  let text = '';
  let index = 0;
  for (const { label, health } of Object.values(assets)) {
    const left = state[index++]?.[0] ?? health;
    text += ` · ${label} ${Math.ceil(left * 100 / health)}%`;
  }
  return text;
}

/** Stopped members of a tally's group, as `LEAD 1/3 · ANY 4/8`. Units are in catalog order, as the targets are. */
function tallyText({ group, lead, any }: StageTally, units: TheaterData['units'], targets: StrikeSnapshot['targets']) {
  let leads = 0, stopped = 0, member = 0;
  for (let i = 0; i < units.length; i++) {
    if (units[i].group !== group) continue;
    const down = targets[i]?.health === 0;
    if (down && member < lead) leads++;
    if (down) stopped++;
    member++;
  }
  return ` · Lead ${leads}/${lead} · Any ${Math.min(stopped, any)}/${any}`;
}

/**
 * The objective in a line. `short` is the pilot's glare-shield form: a stage's `hud` text and its tally in place of
 * the full instruction (ADR 55). A tracked site can supply its own instruction while keeping the asset status.
 */
export function strikeProgress(strike: StrikeSnapshot, debrief = false, short = false, siteObjective?: string) {
  if (strike.theater) {
    if (strike.activity === 'escort') {
      if (strike.theater.failed) return 'Convoy lost';
      if (strike.complete) return 'Convoy secured';
    }
    if (strike.theater.failed || strike.complete || debrief) {
      const result = strike.theater.failed ? 'Mission failed' : strike.complete ? 'Mission complete' : 'Mission ended';
      const losses = strike.aircraftLosses;
      return losses === undefined ? result : `${result} · ${losses} ${losses === 1 ? 'loss' : 'losses'}`;
    }
    const data = mission(strike.activity).theater;
    const stage = data?.stages[strike.theater.stage];
    let text = siteObjective ?? (short ? stage?.hud ?? stage?.text : stage?.text) ?? 'Starting mission';
    if (short && stage?.tally) text += tallyText(stage.tally, data!.units, strike.targets);
    return data?.assets && strike.theater.assets ? text + assetText(data.assets, strike.theater.assets) : text;
  }
  if (strike.defense) {
    const { stage, hull, wave } = strike.defense;
    if (stage === 'secured') return 'Mission complete';
    if (stage === 'lost') return 'Bomber lost';
    return `Hull ${hull}% · Wave ${wave}${mission(strike.activity).endless ? '' : '/2'}`;
  }
  let destroyed = 0;
  for (const target of strike.targets) if (target.health === 0) destroyed++;
  if (strike.activity === 'outer-strike' && !strike.complete) {
    const health = strike.targets[2]?.health;
    if (health) return `Targets ${destroyed}/${strike.targets.length} · Vault ${armorUp(health, outerTargets[2].health) ? 'sealed' : 'exposed'}`;
  }
  return mission(strike.activity).objective === 'range' ? 'Free play' :
    strike.complete ? 'Strike complete' : `Targets ${destroyed}/${strike.targets.length}`;
}

/** The crew's weapons line. `gunner` is the gunner's own seat, whose tools it lists, or undefined for the pilot. */
export function crewArsenal(flight: AircraftSnapshot, gunner: SeatCapabilities | undefined, tick: number,
  pilotPresent: boolean, glide = false, dropReady = false) {
  const crew = flight.crew!;
  const guided = aircraftDefinitions[flight.archetype].crewMounts?.[crew.weapon]?.kind === 'guided';
  const lock = crew.designation ? `Lock ${crew.designation.toUpperCase()}` : 'No lock';
  if (!gunner && flight.route) return `Route ${flight.headingHold ? 'on' : 'off'} · Leg ${flight.route.leg}/${flight.route.total}`;
  if (!gunner) {
    // The pilot's own bombs and their cooldown come first: the crew pilot drops them (ADR 62).
    const { weapons } = flight;
    const mounts = aircraftDefinitions[flight.archetype].weaponMounts;
    const rockets = firesRockets(mounts);
    const bombs = weapons && mounts ? ` · ${rockets ? 'Rockets' : 'Bomb'} ${weapons.bomb ?? '∞'}` : '';
    const hold = flight.rotaryHold ? flight.rotaryHold === 'hover' ? 'Hover hold' : 'Alt hold' : '';
    const state = bombs && weapons!.bombReadyAt > tick ? (rockets ? 'Reloading' : 'Bomb cooling') :
      bombs && dropReady ? (rockets ? 'Fire now' : 'Drop now') :
      hold || (flight.headingHold ? 'Hold on' : guided ? lock : 'Ready');
    return `Gun ${weapons?.gun ?? 0}${bombs} · ${state}`;
  }
  const state = glide ? 'In flight' : !pilotPresent ? 'Pilot away' : guided && !crew.designation ? lock :
    crew.readyAt[crew.weapon] > tick ? 'Cooling' : guided ? lock : 'Ready';
  // The handheld tools are held rather than cycled (ADR 63), so their missiles follow whatever weapon is selected.
  const laser = gunner.designator ? ` · Laser ${crew.ammo.laser}` : '';
  const tone = flight.seeker?.locked ? ' locked' : flight.seeker?.target ? ' tone' : '';
  const seeker = gunner.seeker ? ` · Seeker ${crew.ammo.seeker}${tone}` : '';
  return `${crewWeaponLabels[crew.weapon]} ${crew.ammo[crew.weapon]} · ${state}${laser}${seeker}`;
}

export function defenseCue(strike: StrikeSnapshot, ready: boolean) {
  switch (strike.defense?.stage) {
    case 'survive': return 'Defend the bomber';
    case 'checkpoint': return 'Fly through checkpoint';
    case 'payload': return ready ? 'Drop payload now' : 'Fly to payload gate';
    case 'delivery': return 'Payload away';
    case 'exit': return 'Fly through exit gate';
    default: return 'Retry mission';
  }
}

export const stationTitle = (definition: AircraftDefinition, station: Station, seat: SeatCapabilities) =>
  `${definition.name} · ${seat.gunner ? 'Gunner' : station.label}`;

export const holdLabel = (seat: SeatCapabilities, flight?: AircraftSnapshot) =>
  seat.rotaryPilot ? 'Hover / altitude hold' : flight?.route ? 'Route Assist' : 'Heading Hold';

export const dropLabel = (seat: SeatCapabilities) => seat.payloadPilot ? 'Drop payload' : seat.rockets ? 'Fire rockets' : 'Drop bomb';

/** Shows the strike panel to anyone with a weapon or a crew role. */
export const showsStrikePanel = (seat: SeatCapabilities) =>
  seat.armedAircraft || (seat.crewPilot && !seat.payloadPilot) || seat.gunner;

const fixedWingKeys = 'W/S pitch · A/D roll · Q/E yaw · Shift/Ctrl power · drag to fly · right-drag to look · C chase · R reset · F Assist/Direct · V recenter.';
const rotaryKeys = 'W/S and A/D translate · Q/E yaw · Shift/Ctrl collective · H cycles Hover Hold, Altitude Hold, and off · R reset.';
const holdAndFire = ' In VR, hold the stick and squeeze trigger.';

/**
 * The pilot's health plate (ADR 55). Flak and the flight-area warning go to the annunciator and the autopilot's
 * return to the head-up alert, so only the aircraft's own state is here.
 */
export function pilotHealth(flight: AircraftSnapshot) {
  if (flight.health === undefined) return '';
  const health = flight.health / fittedAircraft(flight.archetype, flight.fit).health;
  const cue = flight.respawnAt !== undefined ? ' · Respawning' : flight.health === 0 ? ' · Aircraft lost' :
    health < criticalHealth ? ' · Critical' : '';
  return `Health ${Math.round(health * 100)}%${cue}`;
}

export const healthAlarm = (flight: AircraftSnapshot) => flight.health !== undefined &&
  flight.health < criticalHealth * fittedAircraft(flight.archetype, flight.fit).health;

export function aircraftStatus(flight: AircraftSnapshot, direction: string) {
  if (flight.health === undefined) return '';
  const health = flight.health / fittedAircraft(flight.archetype, flight.fit).health;
  const cue = flight.respawnAt !== undefined ? 'Respawning' : flight.health === 0 ? 'Aircraft lost' :
    flight.boundary === 'returning' ? 'Assisted Crew turning back' :
    flight.boundary === 'warning' ? 'Leaving flight area' :
    direction ? `Flak ${direction}` : health < criticalHealth ? 'Critical' : '';
  return `Health ${Math.round(health * 100)}%${cue ? ` · ${cue}` : ''}`;
}

/** The gunner's first-use lesson. Its second step covers the glide bomb only for a gunner who has it. */
export const gunnerLesson = (step: 0 | 1, { glideAvailable }: SeatCapabilities) =>
  gunnerLessons[step === 0 ? 'aim' : glideAvailable ? 'glide' : 'fire'];

const gunnerLessons = {
  aim: {
    title: 'Aim the turret',
    desktop: 'Move the mouse over the flight view to aim.',
    immersive: 'Hold either yoke handle and push it the way you want to turn. Your seat turns with the guns.',
  },
  fire: {
    title: 'Fire the turret',
    desktop: 'Hold Space to fire. Lead a moving target. The Hangar shop sells more weapons for gunners.',
    immersive: 'Trigger on the yoke fires. Lead a moving target. The Hangar shop sells handheld tools for gunners.',
  },
  glide: {
    title: 'Fire the turret',
    desktop: 'Hold Space for turret fire. G cycles weapons. Wait for the lock box and tone, then press Space. Fly Glide with the mouse or arrow keys and press X to detonate.',
    immersive: 'Trigger on the yoke fires. For a Glide bomb, throw the red lever on its console toward you and keep the yoke on a target until the lock box and tone, then pull the trigger on the console’s stick. Lean the stick to fly the bomb. Let go and you are back in your seat while it flies straight. B or Y detonates it.',
  },
} as const;

/** Short VR control reminders for the crew screen's Help page. */
export function crewHelp(seat: SeatCapabilities, flight?: AircraftSnapshot): string[] {
  if (seat.flies) {
    const lines = [seat.rotaryPilot ? 'Grip the cyclic to fly and the collective for lift.' :
      'Grip the stick to fly and the throttle for power.'];
    if (seat.armedAircraft) lines.push('Trigger on the held stick fires the guns.');
    if (seat.armedAircraft && !seat.payloadLocked) {
      // Crew pilots have no BOMB switch on the console (ADR 29); their triggers and A/X still drop (ADR 62).
      const bombSwitch = !seat.crewPilot || seat.payloadPilot ? ', or the guarded BOMB switch' : '';
      lines.push(`Trigger on the held ${seat.rotaryPilot ? 'collective' : 'throttle'} ${seat.payloadPilot ? 'drops the payload' : seat.rockets ? 'fires a pair of rockets' : 'drops a bomb'}. ` +
        `So does A or X on the stick hand${bombSwitch}.`);
      if (seat.rockets) lines.push('Rockets fly straight along the nose for 600 m. Put the square on the target; green means on target.');
      else if (!seat.payloadPilot) lines.push('Bombs keep your speed as they fall. Dive at the target to see the ring; green means on target.');
    }
    if (seat.crewPilot || seat.rotaryPilot) {
      lines.push(`A or X on the other hand: ${holdLabel(seat, flight)}, the HOLD switch.`);
    }
    lines.push(seat.rotaryPilot ? 'The ASSIST switch flies a steadier, assisted aircraft.' :
      'The ASSIST switch holds your bank and climb angle when you let go.', 'B or Y recenters the view.');
    return lines;
  }
  if (!seat.gunner) return ['Grab the amber grip to point, or hold trigger and point.', 'B or Y recenters the view.'];
  if (seat.windowGun) return [
    'Grip the amber lever. Move sideways to turn, push away to lower, and pull back to raise the guns.',
    `Trigger on the held lever fires.${seat.gunChoice ? ' A or X cycles weapons.' : ''}`,
    'Press the thumbstick or the ZOOM button for 1×, 2× and 4×.', 'B or Y recenters the view.',
  ];
  const lines = [seat.poweredTurret ? 'Hold either yoke handle and push it the way to turn.' : 'Grab the amber grip to aim.',
    `Squeeze the trigger to fire.${seat.gunChoice ? ' A or X cycles weapons.' : ''}`];
  if (seat.glideAvailable) {
    lines.push('Throw the red lever toward you to arm the Glide bomb. Hold the yoke on a target for the box and tone, then pull the trigger on the console\'s stick.',
      'Lean the stick to fly the bomb, and let go to fly straight. RIDE puts you in its view, and SCREEN keeps you in your seat.');
  }
  if (seat.laserScope) {
    lines.push('Haul the yellow handle down for the laser scope. Push a grip to steer, and pull its trigger: missiles fly to the dot.',
      'Let go and the beam stays on its spot. A hand at the + or − key and a trigger pull zoom. Push the handle up to fold it away.');
  } else if (seat.designator) lines.push('Squeeze at the designator\'s clip and point: missiles fly to its dot.');
  if (seat.seekerLid) {
    lines.push('Lift the yellow handle between the yoke\'s grips for the Seeker, and aim with the yoke. When the growl turns steady, pull its trigger. Push the lid shut for the guns.');
  } else if (seat.seeker) lines.push('Squeeze at the Seeker\'s clip and point at a target. When the growl turns steady, pull the trigger.');
  lines.push('B or Y recenters the view.');
  return lines;
}

function pilotMissionHint(seat: SeatCapabilities, flight?: AircraftSnapshot, strike?: StrikeSnapshot) {
  if (strike && mission(strike.activity).endless) return ' Keep the aircraft inside the island flight area. Use R to retry.';
  if (seat.payloadPilot) return ' Follow the gates. Space fires guns. B drops the payload when the display is ready. R retries the mission.';
  if (flight?.route) {
    const faces = flight && aircraftDefinitions[flight.archetype].gunner?.faces;
    const view = faces && faces !== 'forward' ? ` Give the gunner a clear view to ${faces}.` : '';
    return ` H toggles Route Assist.${view} Steer to take over. T restarts (host).`;
  }
  const bomb = !seat.armedAircraft || seat.payloadLocked ? '' : seat.rockets ? ' B fires a pair of rockets.' : seat.crewPilot ? ' B drops a bomb.' : ' B or BOMB drops a bomb.';
  if (seat.crewPilot) return ` Space fires · H toggles Heading Hold · T restarts (host).${holdAndFire}${bomb}`;
  if (strike) return ` Space fires guns · T restarts (host).${holdAndFire}${bomb}`;
  return '';
}

const mapKeys = ' M opens the large map · N turns it north-up or track-up · K changes its range.';

/** The desktop control guide for the current seat. */
export function controlGuide(seat: SeatCapabilities, flight?: AircraftSnapshot, strike?: StrikeSnapshot) {
  return seatGuide(seat, flight, strike) + mapKeys;
}

function seatGuide(seat: SeatCapabilities, flight?: AircraftSnapshot, strike?: StrikeSnapshot) {
  if (seat.flies) {
    if (seat.rotaryPilot) {
      return (flight?.health === undefined ? rotaryKeys : rotaryKeys.replace(' · R reset', '')) +
        (seat.armedAircraft ? ' Space fires the fixed guns. In VR, squeeze trigger while grabbing the cyclic.' : '') +
        (seat.armedAircraft && !seat.payloadLocked ? ` B ${seat.rockets ? 'fires a pair of rockets' : 'drops a bomb'}.` : '');
    }
    return (flight?.health === undefined ? fixedWingKeys : fixedWingKeys.replace(' · R reset', '')) +
      pilotMissionHint(seat, flight, strike);
  }
  if (!seat.gunner) {
    return 'Move mouse to aim · right-drag to look · C chase · V recenter. In VR, squeeze the amber grip or hold trigger to point.';
  }
  if (strike?.glides?.some((glide) => glide.aircraftId === flight?.id)) {
    return 'Fly Glide with the mouse, WASD or arrows · X detonates and returns to the seat.';
  }
  const grip = seat.poweredTurret
    ? 'In VR, grip either or both yoke handles, push them the way you want to turn, and press trigger. You can also use the thumbstick.'
    : 'In VR, grab the amber grip to aim and squeeze the trigger to fire.';
  const lockHint = seat.glideAvailable ?
    ' Guide the sight onto a target and wait for the lock box and tone before launching the Glide bomb.' : '';
  const laserHint = seat.laserScope ? ' L pulls the laser scope down: Space then launches a laser missile at its dot, and Z zooms. In VR, haul its yellow handle down, push a grip to steer the beam, pull its trigger to launch, and pull the trigger at its + or − key to zoom.' :
    seat.designator ? ' L takes the laser designator: Space then launches a laser missile at its dot. In VR, squeeze at the designator\'s clip and point.' : '';
  const seekerHint = seat.seekerLid ? ' J opens the Seeker\'s lid: hold the sight on a target until the growl turns to a steady tone, then Space launches. In VR, lift the yellow handle between the yoke\'s grips, aim with the yoke and pull its trigger.' :
    seat.seeker ? ' J takes the Seeker: hold it on a target until the growl turns to a steady tone, then Space launches. In VR, squeeze at the Seeker\'s clip, point and pull the trigger.' : '';
  const cycles = seat.glideAvailable || seat.gunChoice;
  const vrCycle = seat.gunChoice ? ' Press A or X in VR to cycle weapons.' :
    seat.glideAvailable ? ' In VR, throw the red lever on the console toward you to select the Glide bomb, pull its stick\'s trigger to launch, and lean the stick to fly the bomb.' : '';
  return `Mouse aims${cycles ? ' · G cycles weapons' : ''} · Space fires. ` + grip + vrCycle + lockHint + laserHint + seekerHint +
    (seat.scopeAvailable ? ' Z or ZOOM switches the port scope between 1×, 2×, and 4×.' : '');
}

/** The active waypoint for the desktop panel: its name, distance and the turn to it. */
export function waypointText(label: string, distance: string, turnDegrees: number) {
  const turn = Math.round(turnDegrees);
  const steer = Math.abs(turn) <= 3 ? 'ahead' : `${Math.abs(turn)}° ${turn > 0 ? 'right' : 'left'}`;
  return `Waypoint: ${label} · ${distance.toLowerCase()} · ${steer}`;
}

export function flightMode(flight: AircraftSnapshot) {
  if (flight.autopilot === 'take-controls') return 'Take controls';
  if (flight.autopilot === 'active') return 'Straight & Level';
  if (flight.rotaryHold === 'hover') return 'Hover Hold';
  if (flight.rotaryHold === 'altitude') return 'Altitude Hold';
  if (flight.headingHold) return flight.route ? 'Route Assist' : 'Heading Hold';
  return flight.assist ? 'Assist' : 'Direct';
}

export const enemyFieldApproach = 'ENEMY FIELD · NO REARM';
export const enemyFieldGround = 'NO REARM HERE · ENEMY FIELD';
export type AirfieldWarning = typeof enemyFieldApproach | typeof enemyFieldGround | '';
export type HudAlertKind = 'stall' | 'autopilot' | typeof enemyFieldGround | '';

/** Use height above the field and distance from its footprint, so the cue covers either runway threshold. */
export function airfieldWarning(flight: AircraftSnapshot, map: MapDefinition): AirfieldWarning {
  if (flight.health === 0) return '';
  const grounded = flight.landed || flight.aero?.onRunway;
  const [x, y, z] = flight.position;
  const [vx, vy, vz] = flight.velocity;
  const aircraft = aircraftDefinitions[flight.archetype];
  const cruise = aircraft.model === 'fixed-wing' ? aircraft.aerodynamics.cruiseSpeed : aircraft.speed.max;
  const belowCruise = vx * vx + vy * vy + vz * vz < cruise * cruise;

  for (const point of map.servicePoints) {
    if (point.friendly) continue;
    const field = point.kind === 'runway' ? point.runway : point;
    const dx = Math.abs(x - field.x) - (point.kind === 'runway' ? point.runway.width : point.size) / 2;
    const dz = Math.abs(z - field.z) - (point.kind === 'runway' ? point.runway.length : point.size) / 2;
    if (grounded) {
      if (dx <= 0 && dz <= 0) return enemyFieldGround;
    } else if (belowCruise && Math.max(0, dx) ** 2 + Math.max(0, dz) ** 2 <= 2000 ** 2) {
      const elevation = point.kind === 'runway' ? point.runway.surface : map.terrain.heightAt(point.x, point.z);
      if (y - elevation <= 300) return enemyFieldApproach;
    }
  }
  return '';
}

export function hudAlert(flight: AircraftSnapshot, field: AirfieldWarning): HudAlertKind {
  if (flight.aero?.stall === 'stalled') return 'stall';
  if (flight.boundary === 'returning') return 'autopilot';
  return field === enemyFieldGround ? field : '';
}

/** Altitude, airspeed, the pilot's power setting, mode and any stall or runway cue. */
export function telemetry(flight: AircraftSnapshot, pilot: boolean, throttle: number, field: AirfieldWarning = '') {
  const speed = Math.hypot(...flight.velocity);
  const { aero } = flight;
  const airspeed = aero ? `${Math.round(speed * KNOTS_PER_MPS)} kt` : `${Math.round(speed)} m/s`;
  const stats = `${Math.round(flight.position[1])} m  ·  ${airspeed}${pilot ? `  ·  ${Math.round(throttle * 100)}%` : ''}`;
  // A stall outranks the airfield warning, as on the annunciator and the head-up alert.
  const stall = aero?.stall === 'stalled' ? 'STALL' : aero?.stall === 'approaching' ? 'Approaching stall' : '';
  const cue = stall || field || serviceStatus(flight.service) || (flight.landed ? 'Landed' : aero?.onRunway ? 'On runway' : '');
  return `${stats}  ·  ${flightMode(flight)}${cue ? `  ·  ${cue}` : ''}`;
}

export function serviceStatus(service: AircraftSnapshot['service']): string {
  if (!service) return '';
  return service.percent === 100 ? 'Service complete' : `Servicing ${service.percent}%`;
}

/** Ammunition, cooldown and mission cue for the seat. Only called during a mission. */
export function weaponStatus(strike: StrikeSnapshot, flight: AircraftSnapshot, seat: SeatCapabilities, tick: number,
  pilotPresent: boolean, hit: boolean, dropReady: boolean) {
  if (strike.defense && !seat.gunner) return defenseCue(strike, dropReady);
  const confirmed = hit ? ' · Hit confirmed' : '';
  if (flight.crew) return crewArsenal(flight, seat.gunner ? seat : undefined, tick, pilotPresent,
    seat.gunner && strike.glides?.some((glide) => glide.aircraftId === flight.id), dropReady) + confirmed;
  const { gun, bomb, bombReadyAt } = flight.weapons ?? { gun: 0, bomb: 0, bombReadyAt: 0 };
  return `${pilotGunLabel(flight)} ${gun ?? '∞'} · Bomb ${bomb ?? '∞'}` +
    (confirmed || (bombReadyAt > tick ? ' · Bomb cooling' : dropReady ? ' · Drop now' : ''));
}

export function pilotGunLabel(flight: AircraftSnapshot) {
  const mount = aircraftDefinitions[flight.archetype].weaponMounts?.gun;
  return mount ? weapons[mount.id].label : 'Gun';
}

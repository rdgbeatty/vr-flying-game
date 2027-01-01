import { SIM_HZ } from '../../shared/flight.ts';
import { clamp, type Vec3 } from '../../shared/flight-math.ts';
import { criticalHealth, flakGuns } from '../../shared/missions/theater/damage.ts';
import type { AircraftSnapshot, Snapshot } from '../../shared/protocol.ts';
import type { StrikeEvent, StrikeSnapshot } from '../../shared/strike.ts';
import { seekerFlight } from '../../shared/weapons.ts';
import type { GlidePlace } from '../glide-view.ts';
import type { MomentKind } from '../mission-moments.ts';
import type { SeatContext } from '../seat-context.ts';
import type { Mix } from './mixer.ts';

const pitch = { trainer: 1, swift: 1.17, bulwark: 0.92, bomber: 0.8, fortress: 0.74, helicopter: 1 };
const grounded = (craft: AircraftSnapshot) => craft.landed || craft.aero?.onRunway;
const distance = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Audio follows authoritative flight state, even in Free Play where there are no strike events. */
export class FlightAudio {
  private readonly mix: Mix;
  private powerChange = 0;
  private criticalAt = 0;
  private stallAt = 0;
  private warningAt = 0;
  private releaseAt = 0;
  private trackingSince = 0;
  // A missile or Glide impact carries its launch id, just as a gun impact carries its shot id.
  // Keep recent releases bounded even when a projectile expires without an impact.
  private readonly releases = new Uint32Array(32);
  private nextRelease = 0;
  // World-space right vector from the rendered view. Keep cockpit and instrument cues centered.
  rightX = 1;
  rightY = 0;
  rightZ = 0;
  /** Where the player hears events from, if not their aircraft. */
  ear?: Vec3;

  constructor(mix: Mix) {
    this.mix = mix;
    this.rest(true);
  }

  private pan(at: Vec3, from: Vec3, range: number) {
    const side = (at[0] - from[0]) * this.rightX + (at[1] - from[1]) * this.rightY + (at[2] - from[2]) * this.rightZ;
    return 0.78 * clamp(side / Math.max(1, range));
  }

  rest(lobby: boolean) {
    this.mix.loop('hangar', lobby ? 0.068 : 0);
    this.mix.loop('prop', 0);
    this.mix.loop('rotor', 0);
    this.mix.loop('air', 0);
    this.mix.loop('runway', 0);
    this.mix.loop('wingman', 0);
    this.mix.loop('track', 0);
    this.mix.loop('steady', 0);
    this.mix.loop('servo', 0);
    this.criticalAt = this.stallAt = this.warningAt = this.releaseAt = this.powerChange = 0;
    this.releases.fill(0);
  }

  receive(snapshot: Snapshot, seat: SeatContext, before: SeatContext, now: number, place: GlidePlace) {
    const ridingGlide = place !== 'seat';
    const { flight, definition, capabilities } = seat;
    if (!flight || !definition) return this.rest(true);
    const prior = before.flight;
    const same = prior?.id === flight.id && prior.generation === flight.generation;
    if (same && flight.health === 0 && prior.health !== 0) {
      this.mix.play('damage', 0.6, 0.71);
      this.mix.play('blast', 0.64, 0.84, 0, 0.08);
    }
    if (flight.health === 0 || snapshot.phase !== 'flying' && !snapshot.strike?.complete) return this.rest(false);
    if (!same) {
      this.rest(false);
      this.powerChange = 1;
      this.mix.play('latch', 0.36, 0.83);
    }
    const { velocity, throttle, archetype } = flight;
    const speed = Math.hypot(...velocity);
    const rotary = definition.model === 'rotary-wing';
    const ground = grounded(flight);
    const wind = clamp(speed / (rotary ? definition.speed.max : definition.aerodynamics.cruiseSpeed), 0, 1.65);
    // Give a power change a little presence, then settle well back under speech at steady throttle.
    const change = same ? Math.abs(throttle - prior.throttle) : 0;
    this.powerChange = Math.min(1, this.powerChange * 0.96 + change * 4);
    const level = ridingGlide ? 0 : 0.096 + 0.092 * throttle + this.powerChange * 0.11;
    this.mix.loop('prop', rotary ? 0 : level, pitch[archetype] * (0.75 + 0.44 * throttle));
    this.mix.loop('rotor', rotary ? level * 0.78 : 0, 0.93 + 0.09 * throttle);
    this.mix.loop('air', ridingGlide ? (place === 'bomb' ? 0.24 : 0.05) : 0.109 * wind ** 2, ridingGlide ? 1.26 : 0.7 + 0.32 * wind);
    this.mix.loop('runway', ground && !rotary ? 0.29 * clamp(speed / 25, 0, 1) : 0, 0.61 + wind * 0.66);

    // Only the single-seat fixed-wing aircraft fly as a pair.
    const other = snapshot.aircraft[0] === flight ? snapshot.aircraft[1] : snapshot.aircraft[0];
    const range = other && other.health !== 0 ? distance(other.position, flight.position) : Infinity;
    if (other && range < 155 && !ridingGlide) {
      this.mix.loop('wingman', 0.19 * (1 - range / 155) ** 2, pitch[other.archetype] * (0.85 + other.throttle * 0.5),
        this.pan(other.position, flight.position, range));
    } else this.mix.loop('wingman', 0);

    if (same) {
      if (ground && !grounded(prior)) this.mix.play('touch', 0.32 + Math.min(0.29, Math.abs(prior.velocity[1]) * 0.055));
      if (flight.service && !prior.service) this.mix.play('latch', 0.32);
      if (flight.service?.percent === 100 && prior.service?.percent !== 100) this.confirm(1.04);
      const empty = capabilities.gunner ? flight.crew?.ammo.turret === 0 && prior.crew?.ammo.turret :
        flight.weapons?.gun === 0 && prior.weapons?.gun;
      if (empty) {
        this.mix.play('switch', 0.46, 0.66, 0, 0.14);
      }
      if (seat.seatSwap && seat.seatSwap.id !== before.seatSwap?.id && seat.seatSwap.by !== seat.seat?.occupant) {
        this.confirm(0.83);
      }
      if (capabilities.flies && (flight.assist !== prior.assist || flight.rotaryHold !== prior.rotaryHold ||
        flight.headingHold !== prior.headingHold)) this.mix.play('radio', 0.24);
    }
    if (!snapshot.strike?.complete) this.warnings(flight, definition.health, seat, before, now);
    const gunner = capabilities.gunner && !ridingGlide;
    const wasGunner = same && before.capabilities.gunner;
    const seeker = gunner ? flight.seeker : undefined;
    if (!wasGunner || seeker?.target !== prior.seeker?.target) this.trackingSince = now;
    const progress = clamp((now - this.trackingSince) * SIM_HZ / (1000 * seekerFlight.lockTicks), 0, 1);
    this.mix.loop('track', seeker?.target && !seeker.locked ? 0.21 : 0, 0.8 + progress * 0.66);
    this.mix.loop('steady', seeker?.locked ? (now - this.trackingSince < 2400 ? 0.16 : 0.09) : 0);
    if (seeker?.locked && (!wasGunner || !prior.seeker?.locked)) this.mix.play('radio', 0.32);
  }

  /** A brief release-window cue. Don't chatter as the rocket sight crosses the edge of a target. */
  releaseWindow(now: number) {
    if (now < this.releaseAt) return;
    this.mix.play('radio', 0.3, 1.23);
    this.releaseAt = now + 1400;
  }

  private warnings(flight: AircraftSnapshot, maxHealth: number, seat: SeatContext, before: SeatContext, now: number) {
    const stall = flight.aero?.stall;
    if (stall === 'stalled' && !grounded(flight)) {
      if (now >= this.stallAt) {
        this.mix.duck(0.47);
        this.mix.play('stall', 0.29);
        this.stallAt = now + 1550;
      }
      return;
    }
    const critical = flight.health !== undefined && flight.health < criticalHealth * maxHealth;
    if (critical && now >= this.criticalAt) {
      this.mix.duck(0.48);
      this.mix.play('caution', 0.27, 0.88);
      this.mix.play('caution', 0.27, 0.88, 0, 0.23);
      this.criticalAt = now + 4000;
    } else if (now >= this.warningAt && (stall === 'approaching' && before.flight?.aero?.stall === 'normal' && !grounded(flight) ||
      flight.boundary && flight.boundary !== before.flight?.boundary ||
      seat.airfieldWarning && seat.airfieldWarning !== before.airfieldWarning)) {
      this.mix.duck(0.23);
      this.mix.play('caution', 0.24);
      this.warningAt = now + 2100;
    }
    if (!critical) this.criticalAt = 0;
  }

  /** Only the replay-filtered events accepted by StrikeView reach this method. */
  event(event: StrikeEvent, strike: StrikeSnapshot, flight: AircraftSnapshot, own: boolean) {
    const { kind, position, aircraftId, id } = event;
    const aboard = aircraftId === flight.id;
    const ear = this.ear ?? flight.position;
    const range = distance(position, ear);
    const pan = this.pan(position, ear, range);
    const near = (reach: number) => Math.max(0, 1 - range / reach);
    const variation = 0.96 + (id * 7 % 11) * 0.008;
    switch (kind) {
      case 'gun':
      case 'burst':
        this.mix.play(kind === 'gun' ? 'gun' : 'cannon', own ? 0.33 : aboard ? 0.19 : 0.16 * near(400),
          variation * (event.station ? 0.85 : flight.archetype === 'swift' ? 1.16 : 1), aboard ? 0 : pan);
        break;
      case 'drop': {
        this.releases[this.nextRelease++ % this.releases.length] = id;
        const missile = strike.missiles?.find(m => m.id === id);
        if (missile) this.mix.play('launch', aboard ? 0.43 : 0.26 * near(400), missile.kind === 'rocket' ? 1.19 : 1, aboard ? 0 : pan);
        else if (aboard) this.mix.play('latch', 0.52, event.station ? 0.79 : 0.93);
        break;
      }
      case 'impact':
        if (strike.defense && !event.shot) {
          this.confirm(1);
        } else if (!event.shot || this.releases.includes(event.shot) || event.blast) {
          this.mix.play('blast', 0.43 * near(1100), variation, pan);
        } else this.mix.play('tap', 0.12 * near(290), 0.76 * variation, pan);
        break;
      case 'hit':
        if (own) this.mix.play('tap', 0.28, 1.45 * variation);
        if (event.blast) this.mix.play('blast', 0.24 * near(480), 1.31, pan);
        break;
      case 'destroyed':
        this.mix.play('blast', 0.44 * near(1100), 0.85 * variation, pan);
        if (own) this.mix.play('tap', 0.34, 1.12);
        break;
      case 'aa-fire':
        this.mix.play('cannon', (aboard ? 0.26 : 0.135) * near(flakGuns.heavy.range), variation * 0.78, pan);
        break;
      case 'asset-fire':
        this.mix.play('gun', 0.18 * near(450), variation, pan);
        break;
      case 'flak-burst':
        this.mix.play('blast', 0.4 * near(430), 1.38 * variation, pan);
        break;
      case 'incoming':
        this.mix.duck(0.19);
        this.mix.play('caution', 0.23, 1.32, pan);
        break;
      case 'aircraft-hit':
      case 'hull':
        if (aboard || kind === 'hull') {
          this.mix.duck(0.29);
          this.mix.play('damage', 0.58, variation, event.end ? this.pan(event.end, flight.position, distance(event.end, flight.position)) : 0);
        }
    }
  }

  private confirm(rate: number) {
    this.mix.duck(0.25);
    this.mix.play('radio', 0.23);
    this.mix.play('chime', 0.21, rate, 0, 0.06);
  }

  moment(kind: MomentKind) {
    if (kind === 'complete') {
      this.mix.duck(2.4);
      this.mix.play('complete', 0.48);
    } else if (kind === 'alarm') {
      this.mix.duck(0.25);
      this.mix.play('caution', 0.3, 0.8);
      this.mix.play('caution', 0.3, 0.8, 0, 0.5);
    } else if (kind === 'wave') {
      this.mix.play('radio', 0.36, 0.85);
    } else {
      this.confirm(kind === 'bonus' ? 1.18 : 0.93);
      if (kind === 'site') this.mix.play('chime', 0.3, 1.23, 0, 0.32);
    }
  }
}

import { CylinderGeometry, Mesh, MeshBasicMaterial, Vector3 } from '@iwsdk/core';
import type { StrikeEvent } from '../shared/strike.ts';
import { tracerSpeed, tracerStart } from '../shared/weapons.ts';
import { cueGold } from './objective-views.ts';

const up = new Vector3(0, 1, 0);
type Weapon = 'gun' | 'turret' | 'burst';

/** The near end of the local streak. The server alone supplies impacts and the rest of the flight. */
export class ShotPreview {
  readonly mesh = new Mesh(new CylinderGeometry(0.065, 0.065, 1, 6), new MeshBasicMaterial({ toneMapped: false }));
  private readonly direction = new Vector3();
  private readonly from = new Vector3();
  private readonly next = { gun: 0, turret: 0, burst: 0 };
  // A delayed command can reach the server many cooldowns after the displayed tick.
  // Allow one unacknowledged prediction per weapon and match in delivery order.
  private readonly predicted = { gun: false, turret: false, burst: false };
  private pending?: Weapon;
  private count = 0;
  private weapon?: Weapon;
  private started = 0;
  private distance = 0;
  private front = 0;
  private speed = tracerSpeed;

  constructor() {
    this.mesh.name = 'Local first light';
    this.mesh.visible = false;
  }

  clear() {
    this.mesh.visible = false;
    this.pending = this.weapon = undefined;
    this.predicted.gun = this.predicted.turret = this.predicted.burst = false;
    this.count = 0;
    this.next.gun = this.next.turret = this.next.burst = 0;
  }

  confirm(event: StrikeEvent) {
    const weapon = event.kind === 'burst' ? 'burst' : event.station ? 'turret' : 'gun';
    // Under sustained fire every snapshot can already contain the NEXT cooldown.
    // A confirmation supplies the missing launch unless we already showed this round.
    if (!this.predicted[weapon]) {
      // A slow frame can receive several snapshots. Consume one launch per
      // frame, oldest first, so each uses the correct alternating barrel.
      this.count = this.pending === weapon ? this.count + 1 : 1;
      this.pending = weapon;
    }
    this.predicted[weapon] = false;
    this.speed = event.speed ?? tracerSpeed;
  }

  /** The snapshot has already spent a confirmed round. Select the barrel that just fired. */
  sightAmmo(weapon: Weapon, ammo: number) {
    return this.pending === weapon ? ammo + this.count : ammo;
  }

  discardPending() {
    // Do not replay a confirmation later if the player left this view or changed weapons.
    this.pending = undefined;
  }

  render(now: number, tick: number, origin: Vector3, impact: Vector3, weapon: Weapon,
    trigger: boolean, ammo: number | null, readyAt: number, cooldown: number) {
    const { mesh, direction } = this;
    const confirmed = this.pending === weapon;
    if (!confirmed || --this.count === 0) this.pending = undefined;
    if (confirmed || (trigger && !this.predicted[weapon] && ammo !== 0 && tick >= readyAt && tick >= this.next[weapon])) {
      if (!confirmed) {
        this.next[weapon] = tick + cooldown;
        this.predicted[weapon] = true;
        this.speed = tracerSpeed;
      }
      this.weapon = weapon;
      this.started = now;
      this.from.copy(origin);
      this.distance = direction.subVectors(impact, origin).length();
      direction.normalize();
      this.front = Math.min(tracerStart, this.distance / 2);
      mesh.material.color.setHex(weapon === 'burst' ? 0x80eaff : cueGold);
    }

    // Sweep all the way from the previous frame's tip. At 72 Hz a round moves
    // about ten metres per frame, enough to skip the entire near field.
    const age = now - this.started;
    mesh.visible = this.weapon === weapon && age < 45 && this.front < this.distance;
    if (!mesh.visible) return;
    const length = weapon === 'burst' ? 3 : 2;
    const start = Math.min(tracerStart, this.distance / 2);
    const head = Math.min(this.distance, start + length + age * this.speed / 1000);
    const tail = Math.max(start, Math.min(this.front, head - length));
    this.front = head;
    const width = weapon === 'burst' ? 1.7 : 1;
    mesh.position.copy(this.from).addScaledVector(direction, (tail + head) / 2);
    mesh.scale.set(width, head - tail, width);
    mesh.quaternion.setFromUnitVectors(up, direction);
  }
}

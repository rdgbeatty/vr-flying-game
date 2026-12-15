import { CylinderGeometry, Mesh, MeshBasicMaterial, Vector3 } from '@iwsdk/core';
import type { StrikeEvent } from '../shared/strike.ts';
import { tracerStart } from '../shared/weapons.ts';
import { cueGold } from './objective-views.ts';

const up = new Vector3(0, 1, 0);

/**
 * First light on the local gun sight's cast. This lives for only a couple of frames and
 * never advances, plays sounds or declares hits. The server event owns the moving tracer.
 */
export class ShotPreview {
  readonly mesh = new Mesh(new CylinderGeometry(0.065, 0.065, 1, 6), new MeshBasicMaterial({ toneMapped: false }));
  private readonly direction = new Vector3();
  private readonly next = { gun: 0, turret: 0, burst: 0 };
  private until = 0;
  private weapon?: 'gun' | 'turret' | 'burst';

  constructor() {
    this.mesh.name = 'Local first light';
    this.mesh.visible = false;
  }

  clear() {
    this.mesh.visible = false;
    this.until = this.next.gun = this.next.turret = this.next.burst = 0;
  }

  confirm(event: StrikeEvent) {
    const weapon = event.kind === 'burst' ? 'burst' : event.station ? 'turret' : 'gun';
    if (this.weapon === weapon) {
      this.until = 0;
      this.mesh.visible = false;
    }
  }

  render(now: number, tick: number, origin: Vector3, impact: Vector3, weapon: 'gun' | 'turret' | 'burst',
    trigger: boolean, ammo: number | null, readyAt: number, cooldown: number) {
    const { mesh, direction } = this;
    if (trigger && ammo !== 0 && tick >= readyAt && tick >= this.next[weapon]) {
      this.next[weapon] = tick + cooldown;
      this.weapon = weapon;
      this.until = now + 25;
      mesh.material.color.setHex(weapon === 'burst' ? 0x80eaff : cueGold);
    }
    mesh.visible = this.weapon === weapon && now < this.until;
    if (!mesh.visible) return;

    // Follow the displayed barrel through the brief flash, even during a turn.
    const distance = direction.subVectors(impact, origin).length();
    if (distance <= 0) {
      mesh.visible = false;
      return;
    }
    direction.divideScalar(distance);
    const start = Math.min(tracerStart, distance * 0.5);
    const length = Math.min(distance - start, weapon === 'burst' ? 3 : 2);
    const width = weapon === 'burst' ? 1.7 : 1;
    mesh.position.copy(origin).addScaledVector(direction, start + length / 2);
    mesh.scale.set(width, length, width);
    mesh.quaternion.setFromUnitVectors(up, direction);
  }
}

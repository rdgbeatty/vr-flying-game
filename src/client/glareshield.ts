import type { Group } from '@iwsdk/core';
import { Lettering } from './lettering.ts';
import { ink } from './panel-surface.ts';

/** The pilot's mission status along the glare shield, out of the forward view (ADR 55). */
export interface GlareshieldText {
  /** The short objective and its progress; empty hides the strip. */
  objective: string;
  /** Gun, bomb and hold state; empty hides the plate. */
  weapons: string;
  /** Lit green while the bomb cue is ready. */
  weaponsLit: boolean;
  /** Health and its cue; empty hides the plate. */
  health: string;
  /** Amber while health is critical or the aircraft is down. */
  healthAlarm: boolean;
}

const frame = '#566461';
const face = '#131f23';
const amber = '#ffc485';
const gold = '#ffdb91';

class Plate {
  private readonly display: Lettering;
  private shown = '';
  private tone = '';
  private readonly width: number;
  private readonly height: number;
  private readonly size: number;

  constructor(parent: Group, name: string, width: number, height: number,
    physicalWidth: number, x: number, y: number, size: number, drawOverWaypoint = false) {
    this.width = width;
    this.height = height;
    this.size = size;
    this.display = new Lettering(width, physicalWidth, 80);
    this.display.mesh.name = name;
    if (drawOverWaypoint) {
      // Keep the objective readable when the world waypoint draws through terrain and crosses the strip.
      this.display.mesh.material.transparent = true;
      this.display.mesh.renderOrder = 11;
    }
    this.display.mesh.position.set(x, y, 0.018);
    this.display.mesh.visible = false;
    parent.add(this.display.mesh);
  }

  update(value: string, tone: 'plain' | 'lit' | 'alarm' | 'gold') {
    this.display.mesh.visible = value !== '';
    if (value === this.shown && tone === this.tone) return;
    this.shown = value;
    this.tone = tone;
    if (!value) return;
    const { display } = this;
    display.clear(this.height);
    display.box(0, 0, this.width, this.height, tone === 'alarm' ? amber : frame);
    display.box(5, 5, this.width - 10, this.height - 10, tone === 'lit' ? '#164539' : tone === 'alarm' ? '#5e2817' : face);
    const color = tone === 'lit' ? '#bbffdc' : tone === 'alarm' ? '#fff5e5' : tone === 'gold' ? gold : ink;
    display.line(value, this.width / 2, this.height / 2 + 2, this.width - 28, this.size, Math.round(this.size * 0.72), color);
    display.show();
  }
}

/**
 * Three faces in the instrument mount's frame: the objective strip on top of the glare shield and a plate either
 * side of the annunciator, weapons on the left and health on the right.
 */
export class GlareshieldStatus {
  private readonly objective: Plate;
  private readonly weapons: Plate;
  private readonly health: Plate;
  private status?: Readonly<GlareshieldText>;
  private gunOnTarget = false;

  constructor(mount: Group) {
    this.objective = new Plate(mount, 'Objective strip', 1024, 72, 0.60, 0, 0.214, 50, true);
    this.weapons = new Plate(mount, 'Weapons plate', 400, 84, 0.25, -0.33, 0.160, 39);
    this.health = new Plate(mount, 'Health plate', 400, 84, 0.25, 0.33, 0.160, 39);
  }

  update(status: Readonly<GlareshieldText> | undefined) {
    this.status = status;
    this.objective.update(status?.objective ?? '', 'plain');
    this.updateWeapons();
    this.health.update(status?.health ?? '', status?.healthAlarm ? 'alarm' : 'plain');
  }

  setGunOnTarget(onTarget: boolean) {
    if (onTarget === this.gunOnTarget) return;
    this.gunOnTarget = onTarget;
    this.updateWeapons();
  }

  private updateWeapons() {
    this.weapons.update(this.status?.weapons ?? '', this.gunOnTarget || this.status?.weaponsLit ? 'lit' : 'gold');
  }
}

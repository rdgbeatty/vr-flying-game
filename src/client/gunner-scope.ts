import {
  CanvasTexture, Euler, Group, LinearFilter, Mesh, MeshBasicMaterial,
  PlaneGeometry, Quaternion, SRGBColorSpace, Vector3,
} from '@iwsdk/core';
import { aimPitch, aimYaw, type AircraftDefinition } from '../shared/aircraft.ts';
import { mission } from '../shared/missions/catalog.ts';
import type { AimCommand, AircraftSnapshot } from '../shared/protocol.ts';
import { airMarkerHeight, type StrikeSnapshot } from '../shared/strike.ts';
import { crewWeaponLabels } from '../shared/weapons.ts';
import { cueGold, cueReady } from './objective-views.ts';

const width = 384;
const height = 216;
const up = new Vector3(0, 1, 0);
const onTargetColor = '#' + cueReady.toString(16);
const gunColor = '#' + cueGold.toString(16);
const scaleMarks = [-96, -48, 48, 96];

export class GunnerScope {
  private readonly canvas = document.createElement('canvas');
  private readonly ink = this.canvas.getContext('2d', { alpha: false })!;
  private readonly texture = new CanvasTexture(this.canvas);
  readonly screen = new Mesh(new PlaneGeometry(0.40, 0.225),
    new MeshBasicMaterial({ map: this.texture, toneMapped: false }));
  private readonly origin = new Vector3();
  private readonly point = new Vector3();
  private readonly inverse = new Quaternion();
  private readonly rotation = new Quaternion();
  private readonly angles = new Euler(0, 0, 0, 'YXZ');
  private nextUpdate = 0;
  private lastZoom = 0;
  private lastOnTarget = false;
  private lastDesignation?: string | null;
  private lastWeapon?: NonNullable<AircraftSnapshot['crew']>['weapon'];

  constructor(parent: Group) {
    this.canvas.width = width;
    this.canvas.height = height;
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.generateMipmaps = false;
    this.texture.minFilter = LinearFilter;
    this.screen.name = 'Port scope screen';
    // Low on the right, below the port window and clear of the gun, turned up towards the eye.
    this.screen.position.set(0.50, -0.36, -0.40);
    this.screen.rotation.set(-0.55, -0.85, 0, 'YXZ');
    this.screen.visible = false;
    parent.add(this.screen);
  }

  update(now: number, mount: NonNullable<AircraftDefinition['aimMount']>, aim: AimCommand, zoom: number,
    position: Vector3, attitude: Quaternion, strike: StrikeSnapshot | undefined, crew: AircraftSnapshot['crew'],
    impact: Vector3 | undefined, onTarget: boolean) {
    const designation = crew?.designation;
    const weapon = crew?.weapon;
    if (!this.screen.visible || (now < this.nextUpdate && zoom === this.lastZoom &&
      designation === this.lastDesignation && weapon === this.lastWeapon && onTarget === this.lastOnTarget)) return;
    this.lastOnTarget = onTarget;
    this.lastDesignation = designation;
    this.lastWeapon = weapon;
    this.nextUpdate = now + 100;
    this.lastZoom = zoom;
    this.origin.set(...mount.position).applyQuaternion(attitude).add(position);
    this.inverse.copy(attitude).multiply(this.rotation.setFromAxisAngle(up, mount.heading ?? 0));
    this.rotation.setFromEuler(this.angles.set(aimPitch(mount, aim.pitch), -aimYaw(mount, aim.yaw), 0));
    this.inverse.multiply(this.rotation).invert();

    const { ink } = this;
    ink.fillStyle = '#111f22';
    ink.fillRect(0, 0, width, height);
    ink.strokeStyle = '#42636a';
    ink.lineWidth = 2;
    ink.strokeRect(10, 35, width - 20, height - 62);
    ink.beginPath();
    for (const offset of scaleMarks) {
      ink.moveTo(width / 2 + offset, height / 2 - 5);
      ink.lineTo(width / 2 + offset, height / 2 + 5);
    }
    ink.stroke();
    const focal = 176 * zoom;
    const definition = strike && mission(strike.activity);
    if (strike && definition) for (let i = 0; i < strike.targets.length; i++) {
      const target = strike.targets[i];
      const position = target.position ?? definition.targets[i]?.position;
      if (!position || target.active === false || !target.health || target.unmarked) continue;
      const cueHeight = definition.theater ? position[1] +
        (definition.targets[i].kind === 'air' ? airMarkerHeight : definition.markerHeight!) : definition.markerHeight ?? position[1] + airMarkerHeight;
      this.point.set(position[0], target.id === designation ? cueHeight : position[1], position[2])
        .sub(this.origin).applyQuaternion(this.inverse);
      const depth = -this.point.z;
      if (depth < 1) continue;
      const x = width / 2 + this.point.x / depth * focal;
      const y = height / 2 - this.point.y / depth * focal;
      if (x < 22 || x > width - 22 || y < 46 || y > height - 39) continue;
      ink.lineWidth = 3;
      if (target.id === designation) {
        ink.strokeStyle = '#74eff2';
        ink.strokeRect(x - 11, y - 11, 22, 22);
        continue;
      }
      ink.strokeStyle = '#ffce78';
      ink.beginPath();
      ink.moveTo(x, y - 9);
      ink.lineTo(x + 9, y);
      ink.lineTo(x, y + 9);
      ink.lineTo(x - 9, y);
      ink.closePath();
      ink.stroke();
    }
    const gun = weapon === 'turret' || weapon === 'burst';
    let x = width / 2, y = height / 2;
    if (impact && gun) {
      this.point.copy(impact).sub(this.origin).applyQuaternion(this.inverse);
      const depth = -this.point.z;
      if (depth > 1) {
        x += this.point.x / depth * focal;
        y -= this.point.y / depth * focal;
      }
    }
    ink.strokeStyle = onTarget ? onTargetColor : gun ? gunColor : '#b3e3d2';
    ink.beginPath();
    ink.arc(x, y, 14, 0, Math.PI * 2);
    ink.moveTo(x - 9, y);
    ink.lineTo(x + 9, y);
    ink.moveTo(x, y - 9);
    ink.lineTo(x, y + 9);
    ink.stroke();
    ink.fillStyle = '#d9eee1';
    ink.font = 'bold 20px system-ui';
    ink.fillText(weapon ? crewWeaponLabels[weapon] : 'PORT SCOPE', 12, 25);
    ink.textAlign = 'right';
    ink.fillText(`${zoom}×`, width - 12, 25);
    ink.textAlign = 'left';
    this.texture.needsUpdate = true;
  }
}

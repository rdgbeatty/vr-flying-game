import {
  DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry, ShaderMaterial, Sprite, Vector3, type Camera, type SpriteMaterial,
} from '@iwsdk/core';
import type { MissionTarget } from '../shared/missions/catalog.ts';
import type { GunTarget } from './gun-aim.ts';
import { Lettering, outlinedText } from './lettering.ts';

// What a Seeker is on, out in the world ([ADR 85](../../docs/adr/85-gunner-stations.md)): brackets that close on the target as
// the lock builds and turn green once it is set, over a plate that reads LOCKED and how far it is. Small marks show the
// gunner what else it could take. The marks keep their size on screen.

const marks = 24;
/** Sizes as the tangent of half their angle. */
const wide = 0.080, building = 0.036, locked = 0.032, small = 0.0115;
const plate = { across: 0.074, high: 0.0135, below: 0.0195 } as const;
const amber = [1, 0.40, 0.068], green = [0.205, 1, 0.254], cream = [1, 0.92, 0.74];
const style = { mark: 0, brackets: 1, closing: 2, plate: 3 } as const;
const inkOn = '#0c140d', paper = '#7dff8a', white = '#fff6df', edge = '#07151e';

const material = new ShaderMaterial({
  transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
  vertexShader: /* glsl */ `
    attribute vec3 spot, tone;
    // Half its width, its thickness, how far below the target it is, and its style.
    attribute vec4 frame;
    varying vec2 at;
    varying vec3 color;
    varying vec4 shape;
    void main() {
      shape = frame;
      color = tone;
      float high = frame.w > 2.5 ? ${plate.high} : frame.x * 0.82;
      at = position.xy * (vec2(frame.x, high) + 0.008);
      vec4 seen = modelViewMatrix * vec4(spot, 1.0);
      seen.xy += (at - vec2(0.0, frame.z)) * -seen.z;
      gl_Position = projectionMatrix * seen;
    }
  `,
  fragmentShader: /* glsl */ `
    varying vec2 at;
    varying vec3 color;
    varying vec4 shape;
    float inside(float d, float soft) { return 1.0 - smoothstep(0.0, soft, d); }
    void main() {
      vec2 p = abs(at), box = vec2(shape.x, shape.x * 0.82);
      float soft = fwidth(at.x), far;
      if (shape.w > 2.5) {
        vec2 out_ = p - vec2(shape.x, ${plate.high}) + 0.003;
        gl_FragColor = vec4(color, inside(length(max(out_, 0.0)) - 0.003, soft));
      } else {
        vec2 arm = box * (shape.w > 0.5 && shape.w < 1.5 ? 0.72 : 0.44);
        far = min(max(abs(p.x - box.x), max(box.y - arm.y - p.y, p.y - box.y)), max(abs(p.y - box.y), max(box.x - arm.x - p.x, p.x - box.x))) - shape.y;
        if (shape.w > 1.5) {
          // Four jaws on their way in.
          vec2 q = p.x / box.x > p.y / box.y ? p : vec2(p.y / 0.82, p.x);
          float along = q.x - box.x * 0.56;
          far = min(far, max(max(-along, along - 0.0100), q.y - along * 0.62));
        }
        float ink = inside(far, soft), edge = inside(far - shape.y * 0.9, soft) * 0.8;
        gl_FragColor = vec4(mix(vec3(0.002, 0.008, 0.012), color, ink), max(ink, edge));
      }
      if (gl_FragColor.a < 0.01) discard;
      #include <colorspace_fragment>
    }
  `,
});

/** What to call a target, or nothing for one that is only a target. */
export function targetWord(target: MissionTarget | undefined) {
  if (!target) return '';
  const { model } = target;
  if (model === 'heavy-flak' || model === 'mobile-flak') return 'FLAK GUN';
  if (model === 'armored-truck') return 'ARMORED TRUCK';
  if (model === 'gun-truck') return 'GUN TRUCK';
  if (model === 'parked' || target.kind === 'air') return 'AIRCRAFT';
  return target.kind === 'vehicle' ? 'TRUCK' : target.kind === 'armored' ? 'ARMOR' : target.kind === 'bunker' ? 'BUNKER' : '';
}

export class LockCue {
  readonly root = new Group();
  private readonly spot = new InstancedBufferAttribute(new Float32Array(marks * 3), 3).setUsage(DynamicDrawUsage);
  private readonly tone = new InstancedBufferAttribute(new Float32Array(marks * 3), 3).setUsage(DynamicDrawUsage);
  private readonly frame = new InstancedBufferAttribute(new Float32Array(marks * 4), 4).setUsage(DynamicDrawUsage);
  private readonly geometry = new InstancedBufferGeometry();
  private readonly sign = new Lettering(512, 1, 64);
  private readonly label = new Sprite(outlinedText());
  private shown = '';
  private count = 0;
  private readonly eye = new Vector3();

  constructor() {
    const quad = new PlaneGeometry(2, 2);
    this.geometry.index = quad.index;
    this.geometry.setAttribute('position', quad.getAttribute('position'));
    this.geometry.setAttribute('spot', this.spot);
    this.geometry.setAttribute('tone', this.tone);
    this.geometry.setAttribute('frame', this.frame);
    this.geometry.instanceCount = 0;
    const mesh = new Mesh(this.geometry, material);
    mesh.name = 'Seeker lock marks';
    mesh.frustumCulled = false;
    mesh.renderOrder = 9;
    this.label.geometry = this.sign.mesh.geometry;
    this.label.name = 'Seeker lock label';
    this.label.scale.setScalar(0.22);
    this.label.center.set(0.5, 0.5);
    this.label.renderOrder = 10;
    this.root.name = 'Seeker lock';
    this.root.visible = false;
    this.root.add(mesh, this.label);
    (this.label.material as SpriteMaterial).depthTest = false;
  }

  hide() { this.root.visible = false; }

  private put({ x, y, z }: { readonly x: number; readonly y: number; readonly z: number }, up: number, size: number, thick: number, below: number, kind: number, tone: readonly number[]) {
    if (this.count === marks) return;
    const at = this.count++;
    this.spot.setXYZ(at, x, y + up, z);
    this.tone.setXYZ(at, tone[0], tone[1], tone[2]);
    this.frame.setXYZW(at, size, thick, below, kind);
  }

  /**
   * Marks `targets[on]`, whose lock has built to `built`, from 0 to 1, with its `name`. The gunner passes `reach`, within which the
   * others get small marks. Ground targets are marked `up` metres over their feet, where the Seeker looks.
   */
  show(targets: readonly GunTarget[], on: number, isLocked: boolean, built: number, name: string, up: number, reach: number, camera: Camera) {
    this.count = 0;
    const from = camera.getWorldPosition(this.eye), target = targets[on] as GunTarget | undefined;
    for (let i = 0; i < targets.length; i++) {
      const { live, position } = targets[i];
      if (!live || i === on || !reach) continue;
      if (Math.hypot(position.x - from.x, position.y - from.y, position.z - from.z) < reach) this.put(position, up, small, 0.0010, 0, style.mark, cream);
    }
    this.label.visible = Boolean(target && isLocked);
    if (target) {
      const { position } = target, range = Math.hypot(position.x - from.x, position.y + up - from.y, position.z - from.z);
      if (isLocked) {
        this.put(position, up, locked, 0.0034, 0, style.brackets, green);
        this.put(position, up, plate.across, 0, locked * 0.82 + plate.below, style.plate, green);
        this.label.position.set(position.x, position.y + up, position.z);
        this.write(name, Math.round(range / 5) * 5);
      } else this.put(position, up, wide + (building - wide) * built, 0.0022, 0, style.closing, amber);
    }
    this.root.visible = this.count > 0;
    if (!this.count) return;
    this.geometry.instanceCount = this.count;
    for (const attribute of [this.spot, this.tone, this.frame]) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, this.count * attribute.itemSize);
      attribute.needsUpdate = true;
    }
  }

  private write(name: string, range: number) {
    const text = `LOCKED  ${range} m`, key = name + text;
    if (key === this.shown) return;
    this.shown = key;
    const { sign } = this, high = 400, unit = 512 / 0.22, middle = high / 2;
    sign.clear(high);
    if (name) sign.line(name, 256, middle - (locked * 0.82 + 0.016) * unit, 320, 36, 26, white, edge);
    sign.line(text, 256, middle + (locked * 0.82 + plate.below) * unit, 320, 42, 30, inkOn, paper);
    sign.show();
  }
}

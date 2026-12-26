import {
  BoxGeometry, BufferGeometry, CanvasTexture, CylinderGeometry, DoubleSide, ExtrudeGeometry,
  Float32BufferAttribute, Group, LatheGeometry, Material, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, PlaneGeometry,
  RepeatWrapping, Shape, ShapeGeometry, SphereGeometry, SRGBColorSpace, TorusGeometry, Vector2, Vector3,
} from '@iwsdk/core';

export const pi = Math.PI, deg = pi / 180;
export const teal = 0x164b50, dark = 0x122f36, ivory = 0xf8e8c2, red = 0xca4224;
export function randomSource(seed: number) {
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
}

export function join<T extends Object3D>(parent: Object3D, obj: T, x = 0, y = 0, z = 0) {
  obj.position.set(x, y, z);
  parent.add(obj);
  return obj;
}
export function group(p: Object3D, x = 0, y = 0, z = 0) { return join(p, new Group(), x, y, z); }
/** Angle measured right from centre. Local +Z always points back to the player. */
export function station(p: Object3D, angle: number, r: number, h: number) {
  const a = angle * deg;
  const g = group(p, Math.sin(a) * r, h, -Math.cos(a) * r);
  g.rotation.y = -a;
  return g;
}
export const metal = (color: number, metalness = .62, roughness = .32) =>
  new MeshStandardMaterial({ color, metalness, roughness });
export const brass = metal(0xe9ac51), edge = metal(0xffd187, .48, .43), steel = metal(0xb5c3bd);
export const enamel = metal(0x15555b, .21, .42);
type Paint = number | Material;
const paints = new Map<number, Material>();
function paint(value: Paint) {
  if (typeof value !== 'number') return value;
  if (!paints.has(value)) paints.set(value, metal(value, 0, .68));
  return paints.get(value)!;
}
export function body(p: Object3D, shape: BufferGeometry, color: Paint, x = 0, y = 0, z = 0) {
  const m = join(p, new Mesh(shape, paint(color)), x, y, z);
  return m;
}
const cube = new BoxGeometry(), sphere = new SphereGeometry(1, 22, 14);
export function box(p: Object3D, w: number, h: number, d: number, c: Paint, x = 0, y = 0, z = 0) {
  const m = body(p, cube, c, x, y, z);
  m.scale.set(w, h, d);
  return m;
}
export function ball(p: Object3D, a: number, b: number, d: number, c: Paint, x = 0, y = 0, z = 0) {
  const m = body(p, sphere, c, x, y, z);
  m.scale.set(a, b, d);
  return m;
}
export function drum(p: Object3D, r: number, h: number, c: Paint, x = 0, y = 0, z = 0, top = r, n = 48) {
  return body(p, new CylinderGeometry(top, r, h, n), c, x, y, z);
}
export function ring(p: Object3D, r: number, t: number, c: Paint, x = 0, y = 0, z = 0) {
  const m = body(p, new TorusGeometry(r, t, 8, 64), c, x, y, z);
  m.rotation.x = -pi / 2;
  return m;
}
export function shapeMesh(p: Object3D, shape: Shape, height: number, bevel: number, c: Paint, x = 0, y = 0, z = 0) {
  const geo = new ExtrudeGeometry(shape, {
    depth: height - 2 * bevel, bevelEnabled: !!bevel,
    bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 8
  });
  geo.rotateX(-pi / 2).translate(0, bevel - height / 2, 0);
  return body(p, geo, c, x, y, z);
}
export function slab(p: Object3D, w: number, h: number, d: number, r: number, c: Paint, x = 0, y = 0, z = 0) {
  const s = new Shape(), b = Math.min(.003, h * .23, r * .48);
  const a = w / 2 - b, f = d / 2 - b;
  s.moveTo(-a + r, -f).lineTo(a - r, -f).quadraticCurveTo(a, -f, a, -f + r)
    .lineTo(a, f - r).quadraticCurveTo(a, f, a - r, f).lineTo(-a + r, f)
    .quadraticCurveTo(-a, f, -a, f - r).lineTo(-a, -f + r).quadraticCurveTo(-a, -f, -a + r, -f);
  return shapeMesh(p, s, h, b, c, x, y, z);
}
/** Rounded apron in the XZ plane. The lid and trim use concentric arcs. */
export function arc(p: Object3D, inner: number, outer: number, start: number, end: number, y: number, h: number, c: Paint) {
  // Sweep a rounded profile. Short radial strips avoid long, nearly flat
  // triangles across the curved edge when the camera looks along the brass inlay.
  const b = Math.min(.006, h * .25, (outer - inner) * .2);
  const profile: Vector2[] = [];
  for (const [i, r, v] of [[0, outer - b, h / 2 - b], [1, inner + b, h / 2 - b], [2, inner + b, -h / 2 + b], [3, outer - b, -h / 2 + b]]) {
    for (let j = 0; j <= 3; j++) {
      const t = (i + j / 3) * pi / 2;
      profile.push(new Vector2(r + b * Math.cos(t), v + b * Math.sin(t)));
    }
  }
  profile.push(profile[0]);
  const g = new LatheGeometry(profile, 160, pi - end * deg, (end - start) * deg);
  const { position, uv } = g.attributes;
  for (let i = 0; i < position.count; i++) {
    uv.setXY(i, position.getX(i), -position.getZ(i) + position.getY(i));
  }
  const cap = new ShapeGeometry(new Shape(profile));
  for (const side of [-1, 1]) {
    const a = (side < 0 ? start : end) * deg;
    const endFace = body(p, side < 0 ? cap.clone().rotateX(pi) : cap, c, 0, y, 0);
    endFace.rotation.y = pi / 2 - a;
  }
  return body(p, g, c, 0, y, 0);
}
export function beam(p: Object3D, a: Vector3, b: Vector3, w: number, c: Paint) {
  const v = b.clone().sub(a), mid = a.clone().lerp(b, .5);
  const m = box(p, w, v.length(), w, c, mid.x, mid.y, mid.z);
  m.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), v.normalize());
  return m;
}
export function screw(p: Object3D, x: number, y: number, z: number, r = .0055) {
  drum(p, r, .002, brass, x, y, z, r * .86, 12);
  box(p, r * 1.35, .0005, r * .23, 0x65432a, x, y + .0011, z).rotation.y = 10 * x + 15 * z;
}

export function texture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  draw(canvas.getContext('2d')!);
  const t = new CanvasTexture(canvas);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
export function lettering(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, color: string, w: number) {
  ctx.font = '900 ' + size + 'px "DejaVu Sans",Arial,sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = color;
  ctx.fillText(text, x, y, w);
}
export function badge(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.save(); ctx.translate(x, y); ctx.scale(r, r);
  ctx.fillStyle = '#ef7334';
  for (const side of [1, -1]) {
    ctx.scale(side, 1);
    for (let i = 0; i < 3; i++) ctx.fillRect(.65, -.52 + i * .32, 1.58 - i * .24, .23);
  }
  ctx.fillStyle = '#163950'; ctx.beginPath(); ctx.arc(0, 0, 1, 0, pi * 2); ctx.fill();
  ctx.fillStyle = '#fff2cc'; ctx.beginPath(); ctx.moveTo(-.87, -.42);
  ctx.quadraticCurveTo(-.4, -.43, 0, -.04); ctx.quadraticCurveTo(.4, -.43, .87, -.42);
  ctx.quadraticCurveTo(.5, -.21, 0, .5); ctx.quadraticCurveTo(-.52, -.22, -.87, -.42); ctx.fill(); ctx.restore();
}
export function decal(p: Object3D, w: number, h: number, t: CanvasTexture, x: number, y: number, z: number) {
  const mesh = join(p, new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ map: t, transparent: true, depthWrite: false })), x, y, z);
  mesh.rotation.x = -pi / 2;
  return mesh;
}
export function label(p: Object3D, text: string, w: number, h: number, x: number, y: number, z: number, color = '#fff0c5') {
  const wide = Math.ceil(112 * w / h);
  const t = texture(wide, 112, ctx => lettering(ctx, text, wide / 2, 60, 108, color, wide - 4));
  return decal(p, w, h, t, x, y, z);
}
export function walnut() {
  const random = randomSource(817);
  const map = texture(1024, 1024, ctx => {
    const image = ctx.createImageData(1024, 1024);
    const { sin, cos } = Math;
    for (let i = 0; i < image.data.length; i += 4) {
      const u = (i / 4 % 1024) / 1024 * pi * 2, v = Math.floor(i / 4096) / 1024 * pi * 2;
      const curl = v + .018 * sin(u * 2 + v * 5) + .023 * sin(3 * u - 4 * v) + .016 * cos(2 * u + 11 * v);
      const grain = .56 * sin(curl * 31 + sin(u * 4 + v) * 1.2) + .3 * sin(curl * 96) + .22 * cos(curl * 255 + sin(6 * u));
      const value = 12 * grain + 4 * sin(curl * 8) + 5 * cos(v * 3 + sin(u)) + random() * 7;
      image.data[i] = 151 + value; image.data[i + 1] = 79 + value * .85; image.data[i + 2] = 39 + value * .72; image.data[i + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
  });
  map.wrapS = map.wrapT = RepeatWrapping; map.repeat.set(.62, 1.4);
  return new MeshStandardMaterial({ map, roughness: .46, metalness: .04 });
}
export const flat = (color: number) => new MeshBasicMaterial({ color, side: DoubleSide });
const soft = texture(128, 128, c => {
  const g = c.createRadialGradient(64, 64, 1, 64, 64, 64);
  g.addColorStop(0, '#000'); g.addColorStop(.47, '#0009'); g.addColorStop(1, '#0000');
  c.fillStyle = g; c.fillRect(0, 0, 128, 128);
});
export function shadow(p: Object3D, w: number, d: number, x: number, y: number, z: number, opacity = .42) {
  const m = decal(p, w, d, soft, x, y, z);
  m.material.opacity = opacity;
  return m;
}
/** Bake static batches in parent space. Keep moving parts, targets and printed surfaces separate. */
export function batch(parent: Group) {
  const buckets = new Map<Material, Mesh[]>();
  for (const child of parent.children) {
    if (!(child instanceof Mesh) || child.material.transparent || child.material.map) continue;
    if (!buckets.has(child.material)) buckets.set(child.material, []);
    buckets.get(child.material)!.push(child);
  }
  for (const [mat, all] of buckets) {
    if (all.length < 3) continue;
    const positions: number[] = [], normals: number[] = [];
    for (const m of all) {
      m.updateMatrix();
      const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      g.applyMatrix4(m.matrix);
      positions.push(...g.attributes.position.array);
      normals.push(...g.attributes.normal.array);
      parent.remove(m);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(positions, 3));
    g.setAttribute('normal', new Float32BufferAttribute(normals, 3));
    body(parent, g, mat);
  }
}

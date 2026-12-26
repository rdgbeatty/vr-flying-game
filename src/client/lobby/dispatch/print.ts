import { CanvasTexture, DynamicDrawUsage, BufferAttribute, BufferGeometry, Mesh, MeshBasicMaterial, Object3D, SRGBColorSpace, Vector3 } from '@iwsdk/core';
import { pi } from './parts.ts';

const width = 2048, height = 1024, gutter = 4;
type Ink = CanvasRenderingContext2D;

/** One printed face: a patch of the shared picture, and where it lies. It faces up in its parent. */
export class Sheet {
  /** What is printed, so an unchanged face costs nothing. */
  private stamp = '';
  shown = true;
  readonly node = new Object3D();
  readonly corners: number;
  private readonly owner: Print;
  private readonly box: readonly [number, number, number, number];

  constructor(owner: Print, corners: number, box: readonly [number, number, number, number]) {
    this.owner = owner;
    this.corners = corners;
    this.box = box;
  }

  draw(stamp: string, paint: (ink: Ink, w: number, h: number) => void) {
    if (stamp === this.stamp) return;
    this.stamp = stamp;
    const [x, y, w, h] = this.box, { ink } = this.owner;
    ink.save();
    ink.beginPath(); ink.rect(x, y, w, h); ink.clip();
    ink.clearRect(x, y, w, h);
    ink.translate(x, y);
    paint(ink, w, h);
    ink.restore();
    this.owner.changed = true;
  }
}

/**
 * Every word and picture printed on the desk, in one texture and one draw. A face follows its node, so slips can lift
 * out of the holder; `lay` places the corners again after a node moves.
 */
export class Print {
  readonly ink: Ink;
  readonly mesh: Mesh<BufferGeometry, MeshBasicMaterial>;
  changed = false;
  private readonly sheets: { sheet: Sheet; w: number; d: number }[] = [];
  private readonly positions: BufferAttribute;
  private readonly places: BufferAttribute;
  /** Blank rectangles of the picture. */
  private blank = [{ x: 0, y: 0, wide: width, tall: height }];

  constructor(limit = 48) {
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    this.ink = canvas.getContext('2d')!;
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    map.anisotropy = 4;
    const geometry = new BufferGeometry();
    this.positions = new BufferAttribute(new Float32Array(limit * 12), 3).setUsage(DynamicDrawUsage);
    this.places = new BufferAttribute(new Float32Array(limit * 8), 2);
    geometry.setAttribute('position', this.positions).setAttribute('uv', this.places);
    geometry.setIndex(Array.from({ length: limit }, (_, i) => [0, 1, 2, 0, 2, 3].map((corner) => i * 4 + corner)).flat());
    this.mesh = new Mesh(geometry, new MeshBasicMaterial({ map, transparent: true, depthWrite: false }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.name = 'Print';
  }

  /** A face `w` by `d` metres, printed `pixels` wide. */
  sheet(parent: Object3D, w: number, d: number, pixels: number, x = 0, y = 0, z = 0) {
    const tall = Math.round(pixels * d / w);
    const spare = this.blank.filter((area) => area.wide >= pixels && area.tall >= tall).sort((a, b) => a.tall - b.tall)[0];
    if (!spare || this.sheets.length * 4 >= this.positions.count) throw new Error('The desk has run out of paper');
    // What is left becomes the strip beside this face and everything below them both.
    const { x: left, y: top } = spare, right = pixels + gutter, below = tall + gutter;
    this.blank = this.blank.filter((area) => area !== spare).concat(
      { x: left + right, y: top, wide: spare.wide - right, tall }, { x: left, y: top + below, wide: spare.wide, tall: spare.tall - below });
    const corner = this.sheets.length * 4;
    [[0, 1], [1, 1], [1, 0], [0, 0]].forEach(([u, v], i) =>
      this.places.setXY(corner + i, (left + u * pixels) / width, 1 - (top + v * tall) / height));
    const sheet = new Sheet(this, corner, [left, top, pixels, tall]);
    sheet.node.position.set(x, y, z);
    sheet.node.rotation.x = -pi / 2;
    parent.add(sheet.node);
    this.sheets.push({ sheet, w, d });
    return sheet;
  }

  /** Puts every face where its node is now, and sends new print to the graphics chip. */
  lay() {
    const { mesh, positions } = this;
    mesh.parent?.updateWorldMatrix(true, true);
    for (const { sheet, w, d } of this.sheets) {
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([u, v], i) => {
        spot.set(u * w / 2, v * d / 2, 0).multiplyScalar(sheet.shown ? 1 : 0).applyMatrix4(sheet.node.matrixWorld);
        mesh.worldToLocal(spot);
        positions.setXYZ(sheet.corners + i, spot.x, spot.y, spot.z);
      });
    }
    positions.needsUpdate = true;
    if (this.changed) mesh.material.map!.needsUpdate = true;
    this.changed = false;
  }
}
const spot = new Vector3();

const font = (size: number) => `900 ${size}px "DejaVu Sans", Arial, sans-serif`;

/** One line, narrowed to fit. */
export function line(ink: Ink, text: string, x: number, y: number, size: number, color: string, room: number) {
  ink.font = font(size);
  ink.textAlign = 'center'; ink.textBaseline = 'middle'; ink.fillStyle = color;
  ink.fillText(text, x, y, room);
}

/** A title over a note. A title too long to read on one line takes both. */
export function words(ink: Ink, w: number, h: number, { title, note }: { title: string; note: string }, color: string, second: string) {
  const size = h * .5, room = w * .96, upper = title.toUpperCase();
  ink.font = font(size);
  if (ink.measureText(upper).width > room * 1.45) {
    const list = upper.split(' ');
    let cut = 1;
    while (cut < list.length - 1 && list.slice(0, cut + 1).join(' ').length <= upper.length * .54) cut++;
    line(ink, list.slice(0, cut).join(' '), w / 2, h * .27, h * .4, color, room);
    line(ink, list.slice(cut).join(' '), w / 2, h * .75, h * .4, color, room);
    return;
  }
  if (!note) { line(ink, upper, w / 2, h * .53, h * .6, color, room); return; }
  line(ink, upper, w / 2, h * .33, size, color, room);
  line(ink, note.toUpperCase(), w / 2, h * .79, h * .3, second, room);
}

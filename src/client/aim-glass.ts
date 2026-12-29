import { CanvasTexture, Group, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from '@iwsdk/core';
import { Lettering, outlinedSign } from './lettering.ts';

// What is on the glass of the bomb's picture and its cockpit: brackets round the way it flies, with the range to the point
// under them ([ADR 85](../../docs/adr/85-gunner-stations.md)). Every range is in metres, as the guns' are.

/** How far the crosshair's point is, and how far the bomb still flies, in metres. */
export interface BombRange {
  /** Undefined over open sky and sea too far off to measure. */
  point?: number;
  left: number;
  /** A full flight. */
  total: number;
}
/** Shown in steps, so the numbers can be read while they run. */
const step = 10;
export const rounded = (metres: number) => Math.max(0, Math.round(metres / step) * step);
/** Whether the bomb gets there. */
export const reaches = ({ point, left }: BombRange) => point !== undefined && point <= left;

export const inReach = '#7dff8a', tooFar = '#ffab4a', plain = '#fff6df';
const edge = '#07151e';

let brackets: CanvasTexture | undefined;
/** Four units wide and as high, with the brackets 0.78 as high as wide. */
function bracketSheet() {
  if (brackets) return brackets;
  const canvas = document.createElement('canvas'), size = canvas.width = canvas.height = 256, unit = size / 4.4, middle = size / 2;
  const pen = canvas.getContext('2d')!, x = unit * 2, y = unit * 1.56;
  pen.lineCap = 'round';
  for (const [color, width] of [['rgba(7,21,30,.8)', 0.26], ['#fff', 0.13]] as const) {
    pen.strokeStyle = color;
    pen.lineWidth = width * unit;
    pen.beginPath();
    for (const a of [-1, 1]) for (const b of [-1, 1]) {
      pen.moveTo(middle + a * x, middle + b * y * 0.36);
      pen.lineTo(middle + a * x, middle + b * y);
      pen.lineTo(middle + a * x * 0.36, middle + b * y);
    }
    pen.moveTo(middle - unit * 0.45, middle);
    pen.lineTo(middle + unit * 0.45, middle);
    pen.moveTo(middle, middle - unit * 0.45);
    pen.lineTo(middle, middle + unit * 0.45);
    pen.stroke();
  }
  brackets = new CanvasTexture(canvas);
  brackets.colorSpace = SRGBColorSpace;
  return brackets;
}

const wide = 400, tall = 84;

export class AimGlass {
  readonly root = new Group();
  private readonly marks: MeshBasicMaterial;
  private readonly sign: Lettering;
  private shown = '';

  /** The brackets are four `unit`s wide, in metres. `over` draws them over everything else. */
  constructor(unit: number, over = false) {
    this.root.name = 'Bomb sight';
    this.marks = new MeshBasicMaterial({ map: bracketSheet(), transparent: true, depthTest: !over, depthWrite: false, toneMapped: false, fog: false });
    const mark = new Mesh(new PlaneGeometry(unit * 4.4, unit * 4.4), this.marks), material = outlinedSign();
    material.depthTest = !over;
    this.sign = new Lettering(wide, unit * 6.6, 24, material);
    this.sign.mesh.position.y = -unit * 2.6;
    mark.renderOrder = this.sign.mesh.renderOrder = over ? 980 : 3;
    this.root.add(mark, this.sign.mesh);
  }

  /** `flying` says the bomb is on its way, and not on its rack. */
  show(range: BombRange, flying: boolean) {
    const text = range.point === undefined ? '' : `${rounded(range.point)} m`;
    const color = range.point === undefined ? plain : !reaches(range) ? tooFar : flying ? inReach : plain, key = text + color;
    if (key === this.shown) return;
    this.shown = key;
    this.marks.color.set(color);
    this.sign.clear(tall);
    if (text) this.sign.line(text, wide / 2, tall / 2, wide - 20, 70, 50, color, edge);
    this.sign.show();
  }
}

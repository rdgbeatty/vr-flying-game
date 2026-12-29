import { inReach, reaches, rounded, tooFar, type BombRange } from './aim-glass.ts';
import { Lettering } from './lettering.ts';

// The bar on the bomb station's lid and on the panel in the bomb ([ADR 85](../../docs/adr/85-gunner-stations.md)): how far
// the bomb can still fly, and where the point under its crosshairs falls on that.

const wide = 500, high = 100, start = 16, long = wide - start * 2, top = 44, deep = 26;
const paper = '#0f1719', trough = '#30373a', white = '#fff6df', soft = '#d9d2bd';

export class RangeBar {
  readonly mesh;
  private readonly sign: Lettering;
  private shown = '';

  /** `width` is in metres. It is a fifth as high. */
  constructor(width: number) {
    this.sign = new Lettering(wide, width, 170);
    this.mesh = this.sign.mesh;
    this.mesh.name = 'Range bar';
  }

  /** `live` off leaves the bar dark. */
  show(range: BombRange, live: boolean) {
    const { sign } = this, total = range.total, left = rounded(Math.min(range.left, total));
    const point = range.point === undefined ? undefined : rounded(range.point), good = reaches(range);
    const key = live ? `${left} ${point} ${total} ${good}` : 'dark';
    if (key === this.shown) return;
    this.shown = key;
    sign.clear(high);
    sign.box(0, 0, wide, high, paper);
    if (live) {
      const at = (metres: number) => start + long * Math.min(1, metres / total), color = good || point === undefined ? inReach : tooFar;
      sign.box(start, top, long, deep, trough);
      if (left) sign.box(start, top, at(left) - start, deep, color);
      // The part it cannot reach, in stripes.
      if (point !== undefined && !good) for (let x = at(left) + 5; x < at(point) - 2; x += 10) sign.box(x, top, 4, deep, tooFar, true);
      sign.on(paper);
      for (let metres = 0; metres <= total; metres += 100) {
        const numbered = metres % 400 === 0, x = at(metres);
        sign.box(x - 0.8, top + deep + 3, 1.6, numbered ? 7 : 4, soft, true);
        if (numbered && metres < total - 100) sign.line(`${metres}`, Math.max(start + 5, x), top + deep + 18, 60, 15, 12, soft);
      }
      if (point !== undefined) {
        const x = at(point);
        sign.box(x - 3.4, top - 2, 6.8, deep + 2, paper);
        sign.box(x - 1.4, top, 2.8, deep, white, true);
        for (let row = 0; row < 5; row++) sign.box(x - 11 + row * 2, top - 10 + row * 2.6, 22 - row * 4, 2.8, white, true);
        // How far short, in the wider clear part of the bar.
        if (!good) {
          const inside = at(left) - start > 170;
          sign.on(inside ? tooFar : trough);
          sign.line(`${point - left} m SHORT`, inside ? (start + at(left)) / 2 : (Math.min(x + 12, start + long - 150) + start + long) / 2,
            top + deep / 2, 148, 21, 16, inside ? paper : tooFar);
          sign.on(paper);
        }
      }
      sign.line(point === undefined ? 'TARGET  –' : `TARGET ${point} m`, start + 108, 18, 216, 26, 20, white);
      sign.line(`LEFT ${left} m`, wide - start - 100, 18, 200, 26, 20, color);
    }
    sign.show();
  }
}

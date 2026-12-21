import { CanvasTexture, Group, LinearFilter, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from '@iwsdk/core';
import { ink, text } from './panel-surface.ts';

// One row for each HUD size. Cell 10 is the degree sign, cell 11 the frame.
const cell = 48, height = 88;
let atlas: CanvasTexture | undefined;
function digits() {
  if (atlas) return atlas;
  const canvas = document.createElement('canvas');
  canvas.width = cell * 12;
  canvas.height = height * 2;
  const ctx = canvas.getContext('2d', { alpha: false })!;
  ctx.fillStyle = '#0c171a';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#526463';
  ctx.fillRect(cell * 11, 0, cell, canvas.height);
  for (let row = 0; row < 2; row++) {
    for (let i = 0; i <= 10; i++) {
      text(ctx, i === 10 ? '°' : String(i), (i + 0.5) * cell, row * height + 46,
        row ? 66 : 55, ink, 'ui-monospace, monospace');
    }
  }
  atlas = new CanvasTexture(canvas);
  atlas.colorSpace = SRGBColorSpace;
  atlas.minFilter = LinearFilter;
  atlas.generateMipmaps = false;
  return atlas;
}

/** One plane per dial. Only the glyph indices and layout change in flight. */
export class Readout {
  readonly mesh = new Mesh(new PlaneGeometry(0.113, 0.044),
    new MeshBasicMaterial({ map: digits(), toneMapped: false }));
  private readonly glyphs = new Float32Array(6);
  private readonly count = { value: 1 };
  private readonly large = { value: false };
  private value = -1;

  private readonly heading: boolean;

  constructor(parent: Group, y: number, name: string, heading = false) {
    this.heading = heading;
    this.mesh.name = name;
    this.mesh.position.set(0, y, 0.025);
    parent.add(this.mesh);
    this.mesh.material.onBeforeCompile = shader => {
      shader.uniforms.dialGlyphs = { value: this.glyphs };
      shader.uniforms.dialCount = this.count;
      shader.uniforms.dialLarge = this.large;
      shader.fragmentShader = `
uniform float dialGlyphs[6];
uniform float dialCount;
uniform bool dialLarge;
` + shader.fragmentShader.replace('#include <map_fragment>', `
vec2 pixel = vMapUv * vec2(224., 88.);
float advance = min(dialLarge ? 40. : 33., 208. / dialCount);
float slotX = (pixel.x - 112.) / advance + dialCount * .5;
float glyph = dialGlyphs[int(clamp(floor(slotX), 0., 5.))];
float u = glyph + .5 + (fract(slotX) - .5) * advance / 48.;
if (slotX < 0. || slotX >= dialCount) u = .02;
if (pixel.x < 5. || pixel.x >= 219. || pixel.y < 5. || pixel.y >= 83.) u = 11.5;
diffuseColor *= texture2D(map, vec2(u / 12., (vMapUv.y + (dialLarge ? 0. : 1.)) * .5));
`);
    };
  }

  update(value: number, large: boolean) {
    if (value === this.value && large === this.large.value) return;
    this.value = value;
    this.large.value = large;
    this.count.value = fillDigits(this.glyphs, value, this.heading);
  }
}

/** Inputs are rounded nonnegative readings. Heading always has three digits and a degree sign. */
export function fillDigits(out: Float32Array, value: number, heading: boolean) {
  let n = value, length = heading ? 3 : 1;
  if (!heading) while (length < out.length && n >= 10 ** length) length++;
  for (let i = length - 1; i >= 0; i--) {
    out[i] = n % 10;
    n = Math.floor(n / 10);
  }
  if (heading) out[length++] = 10;
  return length;
}

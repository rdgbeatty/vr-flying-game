import {
  BufferAttribute, BufferGeometry, CanvasTexture, Color, DynamicDrawUsage, LinearFilter, Mesh, MeshBasicMaterial, Sphere, SpriteMaterial, SRGBColorSpace, Vector3,
} from '@iwsdk/core';
import { font } from './panel-surface.ts';

// Letters are painted once at this size, near the size the displays show them: the letter in red, and the letter with a
// `border` around it in green. A tile shows `body` pixels of a letter's row, so it stays inside the frame of a narrow
// sign. Outlined text stands on nothing and shows the whole row.
const em = 44, row = 60, body = 48, border = 4, gap = border + 2, wide = 1024, high = 256;
/** How solid an outline is. */
const edgeStrength = 0.85;
const usual = ' 0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ·∞%&/-–—.,:!?\'’()+m';

interface Letter { x: number; y: number; advance: number }

class Alphabet {
  readonly texture: CanvasTexture;
  private readonly context: CanvasRenderingContext2D;
  private readonly letters = new Map<string, Letter>();
  private x = 8;
  private y = 0;

  constructor() {
    const canvas = document.createElement('canvas');
    canvas.width = wide;
    canvas.height = high;
    this.context = canvas.getContext('2d', { alpha: false })!;
    this.context.fillStyle = '#000';
    this.context.fillRect(0, 0, wide, high);
    this.texture = new CanvasTexture(canvas);
    this.texture.minFilter = LinearFilter;
    this.texture.generateMipmaps = false;
    for (const letter of usual) this.find(letter);
  }

  /** Paints a letter the first time a display needs it, and sends the picture to the graphics chip only then. */
  find(value: string): Letter {
    const known = this.letters.get(value);
    if (known) return known;
    const ctx = this.context;
    ctx.font = `700 ${em}px ${font}`;
    const advance = ctx.measureText(value).width;
    if (this.x + advance + gap > wide) { this.x = gap; this.y += row; }
    const letter = { x: this.x, y: this.y, advance };
    if (this.y + row <= high) {
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = border * 2;
      ctx.strokeStyle = '#0f0';
      ctx.strokeText(value, this.x, this.y + row / 2);
      ctx.fillStyle = '#ff0';
      ctx.fillText(value, this.x, this.y + row / 2);
      this.x += Math.ceil(advance) + gap * 2;
      this.texture.needsUpdate = true;
    } else Object.assign(letter, this.letters.get(' '), { advance });
    this.letters.set(value, letter);
    return letter;
  }
}

let shared: Alphabet | undefined;
const alphabet = () => shared ??= new Alphabet();

/** Blends each letter over the box behind it in display colours, as a canvas does. */
function tint(shader: { vertexShader: string; fragmentShader: string }) {
  shader.vertexShader = 'attribute vec3 ink;\nattribute vec3 paper;\nvarying vec3 vInk;\nvarying vec3 vPaper;\n' +
    shader.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\nvInk = ink;\nvPaper = paper;');
  shader.fragmentShader = 'varying vec3 vInk;\nvarying vec3 vPaper;\n' + shader.fragmentShader.replace('#include <map_fragment>',
    'diffuseColor.rgb = sRGBTransferEOTF(vec4(mix(vPaper, vInk, texture2D(map, vMapUv).r), 1.)).rgb;');
}

function plainSign() {
  const material = new MeshBasicMaterial({ map: alphabet().texture, toneMapped: false });
  material.onBeforeCompile = tint;
  return material;
}

/** Draws each letter and its painted border with nothing behind them. */
function outline(shader: { vertexShader: string; fragmentShader: string }) {
  tint(shader);
  shader.fragmentShader = shader.fragmentShader.replace(/diffuseColor\.rgb = .*;/,
    'diffuseColor = vec4(sRGBTransferEOTF(vec4(vInk, 1.)).rgb, dot(texture2D(map, vMapUv).rg, vPaper.rg));');
}

/** For a sprite with a sign's geometry: outlined text over the world, with nothing behind it. */
export function outlinedText() {
  const material = new SpriteMaterial({ map: alphabet().texture, sizeAttenuation: false, toneMapped: false,
    depthTest: false, depthWrite: false, transparent: true });
  material.onBeforeCompile = outline;
  return material;
}

/** For a sign of outlined text fixed to something, such as the laser scope's glass. */
export function outlinedSign() {
  const material = new MeshBasicMaterial({ map: alphabet().texture, toneMapped: false, depthWrite: false, transparent: true, fog: false });
  material.onBeforeCompile = outline;
  return material;
}

const parsed = new Color();

/**
 * A sign of flat boxes and lines of text, laid out in pixels like a canvas. New text moves tiles over letters that
 * are already painted. Repainting a canvas and sending it for every round fired cost the Quest a frame each time (ADR 91).
 */
export class Lettering {
  readonly mesh: Mesh<BufferGeometry, MeshBasicMaterial>;
  private readonly position: BufferAttribute;
  private readonly uv: BufferAttribute;
  private readonly ink: BufferAttribute;
  private readonly paper: BufferAttribute;
  private readonly metres: number;
  private readonly inkTone = { r: 0, g: 0, b: 0 };
  private readonly paperTone = { r: 0, g: 0, b: 0 };
  private height = 0;
  private tiles = 0;
  private layer = 0;
  private readonly width: number;
  private readonly capacity: number;

  constructor(width: number, physicalWidth: number, capacity: number, material = plainSign()) {
    this.width = width;
    this.capacity = capacity;
    this.metres = physicalWidth / width;
    const geometry = new BufferGeometry(), index = new Uint16Array(capacity * 6);
    for (let i = 0; i < capacity; i++) index.set([0, 1, 2, 2, 1, 3].map((corner) => i * 4 + corner), i * 6);
    geometry.setIndex(new BufferAttribute(index, 1));
    const add = (name: string, array: Float32Array | Uint8Array, size: number) => {
      const attribute = new BufferAttribute(array, size, array instanceof Uint8Array);
      attribute.setUsage(DynamicDrawUsage);
      geometry.setAttribute(name, attribute);
      return attribute;
    };
    this.position = add('position', new Float32Array(capacity * 12), 3);
    this.uv = add('uv', new Float32Array(capacity * 8), 2);
    this.ink = add('ink', new Uint8Array(capacity * 16), 4);
    this.paper = add('paper', new Uint8Array(capacity * 16), 4);
    // The tiles move, so the bounds are the whole sign's.
    geometry.boundingSphere = new Sphere(new Vector3(), physicalWidth * 0.75);
    geometry.setDrawRange(0, 0);
    this.mesh = new Mesh(geometry, material);
  }

  /** Starts again on a sign this many pixels high. */
  clear(height: number) {
    this.height = height;
    this.tiles = this.layer = 0;
  }

  /** What follows lies over it, and text stands on its colour. A `mark` covers nothing that follows, and has no text on it. */
  box(x: number, y: number, width: number, height: number, color: string, mark = false) {
    const { paperTone } = this, { r, g, b } = paperTone;
    displayTone(color, paperTone);
    this.tile(x, y, width, height, 1, 1, 1, 1);
    if (!mark) this.layer++;
    else [paperTone.r, paperTone.g, paperTone.b] = [r, g, b];
  }

  /** Text that follows stands on this colour. */
  on(color: string) { displayTone(color, this.paperTone); }

  /**
   * Centred text that fits `width`: it shrinks to `minimum` pixels before the letters are squeezed. An `edge` colour
   * outlines it, for `outlinedText` or `outlinedSign`.
   */
  line(value: string, x: number, y: number, width: number, size: number, minimum: number, color: string, edge = '') {
    const letters = alphabet();
    let natural = 0;
    for (const letter of value) natural += letters.find(letter).advance;
    const needed = natural * size / em;
    const fitted = needed > width ? Math.max(minimum, Math.floor(size * width / needed)) : size;
    const tall = fitted / em, across = Math.min(tall, width / Math.max(1, natural));
    const left = x - natural * across / 2;
    if (!edge) return this.letters(value, left, y, across, tall, color);
    // An outlined sign has no paper. Its paper attribute picks the painted border, then the letter, instead.
    this.paperTone.r = 0;
    this.paperTone.g = edgeStrength;
    this.letters(value, left, y, across, tall, edge, border + 1, row);
    this.paperTone.r = 1;
    this.paperTone.g = 0;
    this.letters(value, left, y, across, tall, color, 0, row);
  }

  private letters(value: string, left: number, y: number, across: number, tall: number, color: string, around = 0, height = body) {
    const letters = alphabet();
    displayTone(color, this.inkTone);
    for (const letter of value) {
      const { x: u, y: v, advance } = letters.find(letter);
      if (letter !== ' ') {
        this.tile(left - around * across, y - height * tall / 2, (advance + around * 2) * across, height * tall,
          u - around, v + (row - height) / 2, advance + around * 2, height);
      }
      left += advance * across;
    }
  }

  /** Sends only the tiles in use. */
  show() {
    const { geometry } = this.mesh;
    for (const attribute of [this.position, this.uv, this.ink, this.paper]) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, this.tiles * 4 * attribute.itemSize);
      attribute.needsUpdate = true;
    }
    geometry.setDrawRange(0, this.tiles * 6);
  }

  private tile(x: number, y: number, width: number, height: number, u: number, v: number, across: number, down: number) {
    if (this.tiles === this.capacity) return;
    const first = this.tiles++ * 4, z = this.layer * 0.0005, { inkTone, paperTone } = this;
    for (let corner = 0; corner < 4; corner++) {
      const right = corner & 1, top = corner >> 1, at = first + corner;
      this.position.setXYZ(at, (x + right * width - this.width / 2) * this.metres, (this.height / 2 - y - (1 - top) * height) * this.metres, z);
      this.uv.setXY(at, (u + right * across) / wide, 1 - (v + (1 - top) * down) / high);
      this.ink.setXYZ(at, inkTone.r, inkTone.g, inkTone.b);
      this.paper.setXYZ(at, paperTone.r, paperTone.g, paperTone.b);
    }
  }
}

function displayTone(color: string, out: { r: number; g: number; b: number }) {
  parsed.set(color).getRGB(out as Color, SRGBColorSpace);
}

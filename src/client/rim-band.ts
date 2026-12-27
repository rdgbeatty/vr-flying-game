import { CanvasTexture, type Group, LinearFilter, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from '@iwsdk/core';
import { rimMargin, slotRim } from '../shared/missions/theater/valley-run.ts';
import { sendPicture } from './pictures.ts';

// The valley run's rim band on the head-up display (task 9.8): a vertical scale beside the waypoint cue with the canyon
// rim across its middle, and a caret for the aircraft. Green below the rim, amber at the edge, red above. Redrawn only
// when the shown height changes by 5 m.

const WIDTH = 96;
const HEIGHT = 256;
/** Metres from the rim to either end of the scale. */
const SPAN = 150;
const labels: string[] = [];

export class RimBand {
  private readonly canvas = document.createElement('canvas');
  private readonly context: CanvasRenderingContext2D;
  private readonly texture: CanvasTexture;
  readonly mesh: Mesh;
  private shown = NaN;

  constructor(parent: Group) {
    this.canvas.width = WIDTH;
    this.canvas.height = HEIGHT;
    this.context = this.canvas.getContext('2d', { alpha: false })!;
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.generateMipmaps = false;
    this.texture.minFilter = LinearFilter;
    this.mesh = new Mesh(new PlaneGeometry(0.075, 0.075 * HEIGHT / WIDTH), new MeshBasicMaterial({ map: this.texture, toneMapped: false }));
    this.mesh.name = 'Rim band';
    // Right of the waypoint cue, inside the head-up area.
    this.mesh.position.set(0.30, 0.37, -1.14);
    this.mesh.visible = false;
    parent.add(this.mesh);
  }

  /** Shows the band while `active`, for the aircraft at (x, y, z). */
  update(active: boolean, x: number, y: number, z: number) {
    this.mesh.visible = active;
    if (!active) return;
    const above = Math.round((y - slotRim(x, z)) / 5) * 5;
    if (above === this.shown) return;
    this.shown = above;
    this.draw(above);
  }

  private draw(above: number) {
    const ctx = this.context;
    const middle = HEIGHT / 2;
    const scale = (HEIGHT / 2 - 24) / SPAN;
    ctx.fillStyle = '#172a30';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    // Above the rim is red, below green, with a band for the margin that skimming the edge allows.
    ctx.fillStyle = '#5a2320';
    ctx.fillRect(30, 20, 26, middle - rimMargin * scale - 20);
    ctx.fillStyle = '#5c4a1c';
    ctx.fillRect(30, middle - rimMargin * scale, 26, rimMargin * scale);
    ctx.fillStyle = '#1e4a33';
    ctx.fillRect(30, middle, 26, HEIGHT - 20 - middle);
    ctx.fillStyle = '#f0efd9';
    ctx.fillRect(24, middle - 1, 38, 3);
    ctx.font = '600 18px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('RIM', WIDTH / 2, 10);
    const clamped = Math.max(-SPAN, Math.min(SPAN, above));
    const caretY = middle - clamped * scale;
    const color = above > rimMargin ? '#ff6c48' : above > 0 ? '#ffcf76' : '#9ff4c4';
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(62, caretY);
    ctx.lineTo(84, caretY - 10);
    ctx.lineTo(84, caretY + 10);
    ctx.closePath();
    ctx.fill();
    ctx.fillText(labels[above + 2000] ??= `${above > 0 ? '+' : ''}${above}`, WIDTH / 2, HEIGHT - 9);
    sendPicture(this.texture);
  }
}

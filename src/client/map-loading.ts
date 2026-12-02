import {
  BackSide, CanvasTexture, Group, LinearFilter, Mesh, MeshBasicMaterial, PlaneGeometry, SphereGeometry, SRGBColorSpace,
  type World,
} from '@iwsdk/core';

// A dim room with a progress panel, shown while a large map finishes loading after launch. It is fixed to the player's
// seat rather than the head, so if a frame stalls the headset's reprojection keeps it steady as the head turns.

const WIDTH = 512;
const HEIGHT = 160;
const ink = '#f0efd9';
const dim = '#8d9aa3';
const accent = '#69e2d5';
const FADE_MS = 400;
const percents: string[] = [];

export class MapLoadingView {
  readonly root = new Group();
  private readonly world: World;
  private readonly canvas = document.createElement('canvas');
  private readonly context: CanvasRenderingContext2D;
  private readonly texture: CanvasTexture;
  private readonly room = new MeshBasicMaterial({
    color: 0x0d1318, side: BackSide, transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
  });
  private readonly panel: MeshBasicMaterial;
  private label = '';
  private percent = -1;
  private hiddenAt = Infinity;

  constructor(world: World) {
    this.world = world;
    this.canvas.width = WIDTH;
    this.canvas.height = HEIGHT;
    this.context = this.canvas.getContext('2d', { alpha: false })!;
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.generateMipmaps = false;
    this.texture.minFilter = LinearFilter;
    this.panel = new MeshBasicMaterial({ map: this.texture, transparent: true, depthTest: false, depthWrite: false, toneMapped: false });
    const room = new Mesh(new SphereGeometry(1.4, 24, 12), this.room);
    room.name = 'Map loading room';
    room.renderOrder = 1990;
    const panel = new Mesh(new PlaneGeometry(0.64, 0.64 * HEIGHT / WIDTH), this.panel);
    panel.name = 'Map loading panel';
    panel.renderOrder = 1991;
    panel.position.set(0, -0.08, -0.95);
    this.root.name = 'Map loading';
    this.root.add(room, panel);
    this.root.visible = false;
    world.createTransformEntity(this.root);
    world.player.add(this.root);
  }

  get visible() { return this.root.visible; }

  /** Shows the room around the current eye position, facing the seat's forward direction. */
  show(label: string) {
    if (!this.root.visible) this.root.position.copy(this.world.camera.position);
    this.root.visible = true;
    this.hiddenAt = Infinity;
    this.room.opacity = this.panel.opacity = 1;
    if (label !== this.label) {
      this.label = label;
      this.percent = -1;
    }
  }

  /** Redraws only when the whole percentage changes. */
  progress(fraction: number) {
    const percent = Math.floor(fraction * 100);
    if (percent === this.percent) return;
    this.percent = percent;
    const context = this.context;
    context.fillStyle = '#0d1318';
    context.fillRect(0, 0, WIDTH, HEIGHT);
    context.fillStyle = ink;
    context.font = '600 38px system-ui, sans-serif';
    context.textAlign = 'left';
    context.textBaseline = 'alphabetic';
    context.fillText(this.label, 28, 58);
    const bar = WIDTH - 56 - 84;
    context.fillStyle = '#26323a';
    context.fillRect(28, 84, bar, 14);
    context.fillStyle = accent;
    context.fillRect(28, 84, bar * fraction, 14);
    context.fillStyle = dim;
    context.font = '500 26px system-ui, sans-serif';
    context.textAlign = 'right';
    context.fillText(percents[percent] ??= `${percent}%`, WIDTH - 28, 100);
    context.textAlign = 'left';
    context.fillText('Flight continues while the map loads', 28, 140);
    this.texture.needsUpdate = true;
  }

  /** Starts the fade back to the world. */
  hide(now: number) {
    if (this.root.visible && this.hiddenAt === Infinity) this.hiddenAt = now;
  }

  /** Hides at once, for leaving the flight. */
  clear() {
    this.root.visible = false;
    this.hiddenAt = Infinity;
  }

  update(now: number) {
    if (!this.root.visible || this.hiddenAt === Infinity) return;
    const opacity = 1 - (now - this.hiddenAt) / FADE_MS;
    if (opacity <= 0) this.clear();
    else this.room.opacity = this.panel.opacity = opacity;
  }
}

import { CanvasTexture, type Group, LinearFilter, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from '@iwsdk/core';
import { distanceLabel, waypointBearing, type MapWaypoint } from './map-model.ts';

// The pilot's waypoint cue on the head-up display (ADR 38): a heading tape with a caret at the active waypoint's
// bearing, and the waypoint's name and distance. Drawn only when what it shows changes.

const WIDTH = 512;
const HEIGHT = 112;
const ROW = 50;
/** Degrees of heading across the tape's half width. */
const HALF_SPAN = 40;
const pixelsPerDegree = (WIDTH / 2 - 24) / HALF_SPAN;
const ink = '#f0efd9';
const caret = '#ff7ae8';
const font = 'system-ui, sans-serif';
const labelFont = `700 30px ${font}`;
const tapeFont = `700 21px ${font}`;
const tapeLabels = Array.from({ length: 36 }, (_, index) => index % 9 === 0 ? 'NESW'[index / 9] : String(index).padStart(2, '0'));
const degrees = 180 / Math.PI;

export class WaypointCue {
  private readonly canvas = document.createElement('canvas');
  private readonly context: CanvasRenderingContext2D;
  private readonly texture: CanvasTexture;
  readonly mesh: Mesh;
  private readonly bearing = { bearing: 0, turn: 0, distance: 0 };
  private label = '';
  private distance = '';
  private heading = NaN;
  private turn = NaN;

  constructor(parent: Group) {
    this.canvas.width = WIDTH;
    this.canvas.height = HEIGHT;
    this.context = this.canvas.getContext('2d', { alpha: false })!;
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.generateMipmaps = false;
    this.texture.minFilter = LinearFilter;
    this.mesh = new Mesh(new PlaneGeometry(0.40, 0.40 * HEIGHT / WIDTH), new MeshBasicMaterial({ map: this.texture, toneMapped: false }));
    this.mesh.name = 'Waypoint cue';
    // Just above the mission display, inside the head-up area.
    this.mesh.position.set(0, 0.398, -1.14);
    this.mesh.visible = false;
    parent.add(this.mesh);
  }

  /** Shows the cue for the pilot while a waypoint is active; `heading` is radians clockwise from north. */
  update(waypoint: MapWaypoint | undefined, x: number, z: number, heading: number) {
    this.mesh.visible = Boolean(waypoint);
    if (!waypoint) return;
    const { distance, turn } = waypointBearing({ x, z }, heading, waypoint, this.bearing);
    const shownDistance = distanceLabel(distance);
    const shownHeading = Math.round(heading * degrees);
    const shownTurn = Math.round(turn * degrees);
    if (waypoint.label === this.label && shownDistance === this.distance && shownHeading === this.heading && shownTurn === this.turn) return;
    this.label = waypoint.label;
    this.distance = shownDistance;
    this.heading = shownHeading;
    this.turn = shownTurn;
    this.draw(waypoint.label, shownDistance, (shownHeading + 360) % 360, shownTurn);
  }

  private draw(label: string, distance: string, heading: number, turn: number) {
    const ctx = this.context;
    ctx.fillStyle = '#172a30';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.textBaseline = 'middle';
    ctx.font = labelFont;
    ctx.textAlign = 'left';
    ctx.fillStyle = caret;
    ctx.fillText(label.toUpperCase(), 16, ROW / 2 + 2, 330);
    ctx.textAlign = 'right';
    ctx.fillStyle = ink;
    ctx.fillText(distance, WIDTH - 16, ROW / 2 + 2, 150);
    // The tape: a tick every 5°, a label every 10°, the aircraft's heading under the centre index.
    ctx.fillStyle = '#0d1b20';
    ctx.fillRect(0, ROW, WIDTH, HEIGHT - ROW);
    ctx.font = tapeFont;
    ctx.textAlign = 'center';
    ctx.fillStyle = ink;
    for (let mark = Math.ceil((heading - HALF_SPAN) / 5) * 5; mark <= heading + HALF_SPAN; mark += 5) {
      const x = WIDTH / 2 + (mark - heading) * pixelsPerDegree;
      const major = mark % 10 === 0;
      ctx.fillRect(x - 1, HEIGHT - (major ? 18 : 10), 2, major ? 18 : 10);
      if (major) ctx.fillText(tapeLabels[((mark % 360 + 360) % 360) / 10], x, HEIGHT - 34);
    }
    ctx.beginPath();
    ctx.moveTo(WIDTH / 2, HEIGHT - 20);
    ctx.lineTo(WIDTH / 2 - 8, HEIGHT - 2);
    ctx.lineTo(WIDTH / 2 + 8, HEIGHT - 2);
    ctx.closePath();
    ctx.fill();
    // The caret, held at the edge and turned outward while the waypoint lies beyond the tape.
    const beyond = Math.abs(turn) > HALF_SPAN;
    const x = WIDTH / 2 + Math.max(-HALF_SPAN, Math.min(HALF_SPAN, turn)) * pixelsPerDegree;
    ctx.fillStyle = caret;
    ctx.beginPath();
    if (beyond) {
      const side = Math.sign(turn);
      ctx.moveTo(x + side * 14, ROW + 16);
      ctx.lineTo(x - side * 8, ROW + 4);
      ctx.lineTo(x - side * 8, ROW + 28);
    } else {
      ctx.moveTo(x, ROW + 24);
      ctx.lineTo(x - 12, ROW + 4);
      ctx.lineTo(x + 12, ROW + 4);
    }
    ctx.closePath();
    ctx.fill();
    this.texture.needsUpdate = true;
  }
}

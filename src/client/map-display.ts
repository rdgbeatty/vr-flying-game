import {
  type Camera, CanvasTexture, LinearFilter, Mesh, MeshBasicMaterial, PlaneGeometry, type Quaternion, SRGBColorSpace,
} from '@iwsdk/core';
import type { MapId } from '../shared/maps.ts';
import { mapLineUpButton, mapScreenSize } from '../scene-assets/control-panel.scene-asset.ts';
import {
  blankRelief, chartLayers, contentsSignature, openSea, distanceLabel, shadeRelief, waypointBearing, type ChartLayers,
  type MapContents, type Relief,
} from './map-model.ts';
import { ViewCheck } from './view-check.ts';
import { pictures, sendPicture } from './pictures.ts';

// The moving map (ADR 38): a canvas drawn a few times a second, shown on a console screen in the cockpit and as a
// desktop overlay. The terrain is shaded once per map into its own canvas; each redraw only places that image and draws
// symbols over it, without allocating. In VR the screen redraws only while its face is in view and something on it has
// changed (ADR 68).

const SIZE: number = mapScreenSize.pixels;
const HEADER = 58;
const FOOTER = 58;
/** Redraw interval in milliseconds. */
export const MAP_REDRAW_MS = 200;
/** Distance from the aircraft to the side edge of the screen at each zoom, in metres. */
export const mapRanges = [1000, 2500, 6000] as const;
/** The mode and range badge, by mode (track-up, north-up) and zoom. */
const badges = [['TRK  1 KM', 'TRK  2.5 KM', 'TRK  6 KM'], ['N-UP  1 KM', 'N-UP  2.5 KM', 'N-UP  6 KM']];
const ringLabels = ['500 M', '1.25 KM', '3 KM'];
const font = 'system-ui, sans-serif';
const headerFont = `700 33px ${font}`;
const footerFont = `700 35px ${font}`;
const labelFont = `700 25px ${font}`;
const smallFont = `700 22px ${font}`;
/** Labels are skipped where they would overlap one already drawn on this redraw. */
const maxLabels = 24;
const dash = [10, 8];
const fine = [5, 6];
const solid: number[] = [];
const waypointInk = '#ff7ae8';
const halo = 'rgba(6, 14, 18, 0.85)';
const seaInk = `rgb(${openSea[0]}, ${openSea[1]}, ${openSea[2]})`;
const padFont = `800 15px ${font}`;
const yesFont = `800 64px ${font}`;
/** The line-up prompt flashes for this long after it appears (ADR 61), then stays lit. */
const LINE_UP_FLASH_MS = 4000;
/** Pixels per metre of the face, for the YES button's size and place. */
const facePixels = SIZE / mapScreenSize.width;
/**
 * The sphere round the face for the in-view test, in metres. The face's half-diagonal is 0.156 m; the rest covers a
 * fast head turn during the frame the camera pose lags.
 */
const VIEW_RADIUS = 0.18;
const friendlyInk = '#55e39a';
const enemyInk = '#ff403b';

interface Chart {
  layers: ChartLayers;
  image: HTMLCanvasElement;
  minX: number;
  minZ: number;
  metresPerPixel: number;
  /** The drawing still to do. Until it is done the chart shows open sea. */
  work?: Generator<void, void>;
}
const charts = new Map<MapId, Chart>();

/** One chart per map, drawn once by its `work`. */
function chartFor(id: MapId): Chart {
  const cached = charts.get(id);
  if (cached) return cached;
  const layers = chartLayers(id);
  const relief = blankRelief(layers);
  const image = document.createElement('canvas');
  image.width = image.height = relief.size;
  const { minX, minZ, metresPerPixel } = relief;
  const chart: Chart = { layers, image, minX, minZ, metresPerPixel, work: drawChart(image, layers, relief) };
  charts.set(id, chart);
  return chart;
}

/** Draws the relief, then the roads, towns, water, obstacles and a 1 km grid over it. */
function* drawChart(image: HTMLCanvasElement, layers: ChartLayers, relief: Relief): Generator<void, void> {
  const ink = image.getContext('2d')!;
  ink.fillStyle = seaInk;
  ink.fillRect(0, 0, relief.size, relief.size);
  yield* shadeRelief(relief, layers);
  ink.putImageData(new ImageData(relief.pixels as Uint8ClampedArray<ArrayBuffer>, relief.size, relief.size), 0, 0);
  const { minX, minZ, metresPerPixel } = relief;
  const u = (x: number) => (x - minX) / metresPerPixel;
  const v = (z: number) => (z - minZ) / metresPerPixel;
  const outline = (points: readonly (readonly [number, number])[], close: boolean) => {
    ink.beginPath();
    points.forEach(([x, z], index) => index ? ink.lineTo(u(x), v(z)) : ink.moveTo(u(x), v(z)));
    if (close) ink.closePath();
  };
  ink.fillStyle = 'rgba(196, 180, 160, 0.8)';
  for (const town of layers.towns) { outline(town.outline, true); ink.fill(); }
  ink.fillStyle = seaInk;
  for (const water of layers.water) { outline(water, true); ink.fill(); }
  ink.strokeStyle = '#e4d6ae';
  ink.lineWidth = Math.max(1.5, 9 / metresPerPixel);
  ink.lineJoin = ink.lineCap = 'round';
  for (const road of layers.roads) { outline(road, false); ink.stroke(); }
  ink.fillStyle = '#34383a';
  ink.strokeStyle = '#d7dbd4';
  ink.lineWidth = 1;
  for (const solid of layers.obstacles) {
    ink.beginPath();
    if (solid.kind === 'box') ink.rect(u(solid.x - solid.width / 2), v(solid.z - solid.length / 2), solid.width / metresPerPixel, solid.length / metresPerPixel);
    else ink.arc(u(solid.x), v(solid.z), Math.max(1.5, solid.radius / metresPerPixel), 0, Math.PI * 2);
    ink.fill();
    ink.stroke();
  }
  ink.strokeStyle = 'rgba(255, 255, 255, 0.13)';
  for (let line = Math.ceil(minX / 1000) * 1000; line < -minX; line += 1000) {
    ink.beginPath();
    ink.moveTo(u(line), 0);
    ink.lineTo(u(line), relief.size);
    ink.moveTo(0, v(line));
    ink.lineTo(relief.size, v(line));
    ink.stroke();
  }
}

export class MapDisplay {
  readonly canvas = document.createElement('canvas');
  private readonly ink: CanvasRenderingContext2D;
  readonly texture: CanvasTexture;
  /** The face shown on a console's map mount. */
  readonly screen: Mesh;
  northUp = false;
  range = 1;
  /** Smoothed redraw time in milliseconds, and how many redraws so far. */
  drawMs = 0;
  draws = 0;
  /** Due redraws skipped because nothing on the screen changed, and texture uploads so far. */
  unchanged = 0;
  uploads = 0;
  private chart?: Chart;
  private contents?: MapContents;
  private contentsKey = 0;
  private drawAt = 0;
  /** Something that is not in the redraw key changed, such as the mode, the range or the line-up prompt. */
  private dirty = true;
  // What the last redraw showed: the aircraft to half a pixel, its heading and the contents' signature.
  private drawnX = 0;
  private drawnZ = 0;
  private drawnHeading = 0;
  private drawnContents = 0;
  private drawnFlash = 0;
  /** A redraw has not reached the cockpit screen's texture yet. */
  private uploadPending = false;
  private readonly view = new ViewCheck();
  private readonly bearing = { bearing: 0, turn: 0, distance: 0 };
  private readonly own = { x: 0, z: 0 };
  // The current projection: screen = origin + scale × rotate(world − centre).
  private centreX = 0;
  private centreZ = 0;
  private originX = 0;
  private originY = 0;
  private scale = 1;
  private cos = 1;
  private sin = 0;
  private rotation = 0;
  private upperSource = '';
  private shownLabel = '';
  private readonly labels = new Float32Array(maxLabels * 2);
  private labelCount = 0;
  private drawnAt = 0;
  /** The runway offered for a line-up, in capitals, or empty. */
  private lineUp = '';
  private lineUpSource: string | undefined;
  private lineUpSince = 0;
  private lineUpHover = false;
  private lineUpHint = '';

  constructor() {
    this.canvas.width = this.canvas.height = SIZE;
    this.canvas.className = 'flight-map';
    this.ink = this.canvas.getContext('2d', { alpha: false, willReadFrequently: true })!;
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.generateMipmaps = false;
    this.texture.minFilter = LinearFilter;
    this.texture.onUpdate = () => { this.uploads++; };
    this.screen = new Mesh(new PlaneGeometry(mapScreenSize.width, mapScreenSize.width),
      new MeshBasicMaterial({ map: this.texture, toneMapped: false }));
    this.screen.name = 'Moving map';
    this.screen.position.z = -0.001;
  }

  /** Chooses the chart. The first use of each map leaves `prepare` to draw it. */
  setMap(id: MapId) {
    if (this.chart?.layers.id === id) return;
    this.chart = chartFor(id);
    this.drawAt = 0;
    this.dirty = true;
    // A new map starts zoomed in on a small island, otherwise at the middle range.
    const { area, radius } = this.chart.layers.bounds;
    this.range = (area ? Math.max(area.east - area.west, area.south - area.north) / 2 : radius) <= 2500 ? 0 : 1;
  }

  /** Works on the chart until `until` on the `performance.now()` clock. Shading Hollow Coast at once would stop the headset for seconds. */
  prepare(until: number) {
    const chart = this.chart;
    if (!chart?.work) return;
    while (performance.now() < until) {
      if (!chart.work.next().done) continue;
      chart.work = undefined;
      this.drawAt = 0;
      this.dirty = true;
      return;
    }
  }

  receive(contents: MapContents) {
    this.contents = contents;
    this.contentsKey = contentsSignature(contents);
  }

  /**
   * True while the cockpit face could be in view: it is mounted and visible, and its sphere meets `camera`'s frustum. In
   * VR the camera carries the headset pose and a projection that covers both eyes, from the last frame.
   */
  inView(camera: Camera) {
    if (!this.screen.parent || !this.screen.visible) return false;
    return this.view.sees(camera, this.screen, VIEW_RADIUS);
  }

  /**
   * Offers a line-up on the face (ADR 61): the runway's label, or undefined to withdraw it. `hovered` lights YES while a
   * hand is at it. A change redraws at once.
   */
  offerLineUp(label: string | undefined, hovered: boolean, hint: string, now: number) {
    if (label === this.lineUpSource && hovered === this.lineUpHover && hint === this.lineUpHint) return;
    if (label !== this.lineUpSource) {
      if (label && !this.lineUpSource) this.lineUpSince = now;
      this.lineUpSource = label;
      this.lineUp = label ? label.toUpperCase() : '';
    }
    this.lineUpHover = hovered;
    this.lineUpHint = hint;
    this.drawAt = 0;
    this.dirty = true;
  }

  cycleMode() {
    this.northUp = !this.northUp;
    this.drawAt = 0;
    this.dirty = true;
  }

  cycleRange() {
    this.range = (this.range + 1) % mapRanges.length;
    this.drawAt = 0;
    this.dirty = true;
  }

  /**
   * Redraws when due, centred on the aircraft at `x`, `z` with the attitude `orientation`, unless nothing on the screen
   * has changed. Returns true after a redraw. `upload` lets a redraw go to the cockpit screen, in the first later update
   * where no other picture was sent. With `draw` false, as while the cockpit face is out of view, it skips the redraw and
   * redraws at once when called with `draw` again.
   */
  update(now: number, x: number, z: number, orientation: Quaternion, draw: boolean, upload: boolean) {
    if (!draw) {
      this.drawAt = 0;
      return false;
    }
    if (!this.chart || !this.contents) return false;
    if (now < this.drawAt) return this.send(upload);
    this.drawAt = now + MAP_REDRAW_MS;
    const { x: qx, y: qy, z: qz, w: qw } = orientation;
    const heading = Math.atan2(-2 * (qx * qz + qw * qy), 1 - 2 * (qx * qx + qy * qy));
    // Half a pixel of movement at this range, and half a pixel of turn at the screen's edge.
    const step = mapRanges[this.range] / SIZE;
    const keyX = Math.round(x / step), keyZ = Math.round(z / step), keyHeading = Math.round(heading * SIZE);
    // The line-up prompt's flash: on, off, or steady once it ends.
    const since = now - this.lineUpSince;
    const flash = this.lineUp && since < LINE_UP_FLASH_MS ? Math.floor(since / MAP_REDRAW_MS) % 2 : 2;
    if (!this.dirty && keyX === this.drawnX && keyZ === this.drawnZ && keyHeading === this.drawnHeading &&
      this.contentsKey === this.drawnContents && flash === this.drawnFlash) {
      this.unchanged++;
      return this.send(upload);
    }
    this.dirty = false;
    this.drawnX = keyX;
    this.drawnZ = keyZ;
    this.drawnHeading = keyHeading;
    this.drawnContents = this.contentsKey;
    this.drawnFlash = flash;
    this.drawnAt = now;
    const start = performance.now();
    this.draw(x, z, heading);
    this.uploadPending = true;
    const spent = performance.now() - start;
    this.drawMs = this.draws++ ? this.drawMs + (spent - this.drawMs) * 0.1 : spent;
    return true;
  }

  /** Sends the last redraw, once, in a frame with no other picture. It never repaints, so it returns false. */
  private send(allowed: boolean) {
    if (allowed && this.uploadPending && !pictures.sent) {
      this.uploadPending = false;
      sendPicture(this.texture);
    }
    return false;
  }

  private sx(x: number, z: number) {
    const dx = x - this.centreX, dz = z - this.centreZ;
    return this.originX + this.scale * (dx * this.cos + dz * this.sin);
  }

  private sy(x: number, z: number) {
    const dx = x - this.centreX, dz = z - this.centreZ;
    return this.originY + this.scale * (dz * this.cos - dx * this.sin);
  }

  private draw(x: number, z: number, heading: number) {
    const ink = this.ink;
    const chart = this.chart!;
    const contents = this.contents!;
    const rotation = this.rotation = this.northUp ? 0 : heading;
    this.centreX = this.own.x = x;
    this.centreZ = this.own.z = z;
    this.cos = Math.cos(rotation);
    this.sin = Math.sin(rotation);
    this.scale = SIZE / 2 / mapRanges[this.range];
    this.originX = SIZE / 2;
    this.originY = this.northUp ? (HEADER + SIZE - FOOTER) / 2 : SIZE - FOOTER - 118;

    ink.setTransform(1, 0, 0, 1, 0, 0);
    ink.fillStyle = seaInk;
    ink.fillRect(0, 0, SIZE, SIZE);
    // The relief, placed by the same projection: image pixel (u, v) is world (minX + u·m, minZ + v·m).
    const m = chart.metresPerPixel, s = this.scale, c = this.cos, n = this.sin;
    const ex = chart.minX - x, ez = chart.minZ - z;
    ink.imageSmoothingEnabled = true;
    ink.setTransform(s * m * c, -s * m * n, s * m * n, s * m * c,
      this.originX + s * (ex * c + ez * n), this.originY + s * (ez * c - ex * n));
    ink.drawImage(chart.image, 0, 0);
    ink.setTransform(1, 0, 0, 1, 0, 0);
    this.labelCount = 0;
    ink.lineJoin = 'round';
    ink.lineCap = 'round';

    // The play area's edge.
    ink.setLineDash(dash);
    ink.strokeStyle = 'rgba(255, 255, 255, 0.4)';
    ink.lineWidth = 2;
    ink.beginPath();
    const { area, radius } = chart.layers.bounds;
    if (area) {
      const { west, east, north, south } = area;
      ink.moveTo(this.sx(west, north), this.sy(west, north));
      ink.lineTo(this.sx(east, north), this.sy(east, north));
      ink.lineTo(this.sx(east, south), this.sy(east, south));
      ink.lineTo(this.sx(west, south), this.sy(west, south));
      ink.closePath();
    } else {
      ink.arc(this.sx(0, 0), this.sy(0, 0), radius * s, 0, Math.PI * 2);
    }
    ink.stroke();

    // A range ring at half the screen's range.
    ink.setLineDash(fine);
    ink.strokeStyle = 'rgba(230, 245, 255, 0.45)';
    ink.beginPath();
    ink.arc(this.originX, this.originY, SIZE / 4, 0, Math.PI * 2);
    ink.stroke();
    ink.setLineDash(solid);
    const ringLabelX = this.originX + SIZE / 4 * 0.72 + 4;
    const ringLabelY = this.originY - SIZE / 4 * 0.72 - 6;
    if (!contents.distinguishUnits) {
      this.text(ringLabels[this.range], ringLabelX, ringLabelY, smallFont, 'rgba(230, 245, 255, 0.85)', 'left');
    }

    for (const ring of contents.rings) {
      ink.beginPath();
      ink.arc(this.sx(ring.x, ring.z), this.sy(ring.x, ring.z), ring.radius * s, 0, Math.PI * 2);
      ink.fillStyle = 'rgba(255, 70, 60, 0.13)';
      ink.fill();
      ink.setLineDash(dash);
      ink.strokeStyle = '#ff5a4a';
      ink.lineWidth = 2.5;
      ink.stroke();
      ink.setLineDash(solid);
    }

    for (const { x, z, kind, alive, locked, optional } of contents.units) this.unit(x, z, kind, alive, locked, optional);
    for (const point of chart.layers.service) this.servicePoint(point);
    for (const town of chart.layers.towns) {
      this.label(town.label, this.sx(town.x, town.z) + 8, this.sy(town.x, town.z), smallFont, '#f1dec2');
    }
    for (const convoy of contents.convoys) {
      const cx = this.sx(convoy.x, convoy.z), cy = this.sy(convoy.x, convoy.z);
      ink.lineWidth = 3;
      ink.strokeStyle = convoy.friendly ? '#69e2d5' : '#ff6a5a';
      ink.strokeRect(cx - 13, cy - 13, 26, 26);
      this.label(convoy.label ?? 'CONVOY', cx + 18, cy, smallFont, convoy.friendly ? '#9ff4ea' : '#ffb0a6');
    }
    for (const site of contents.sites) {
      const cx = this.sx(site.x, site.z), cy = this.sy(site.x, site.z);
      // Place the check beside the site so it does not cover a runway's own symbol.
      const markerX = site.destroyed ? cx - 23 : cx;
      if (site.destroyed) {
        ink.fillStyle = halo;
        ink.fillRect(markerX - 11, cy - 11, 22, 22);
      }
      ink.lineWidth = 3.5;
      ink.strokeStyle = site.destroyed ? '#838e88' : '#ffb347';
      ink.strokeRect(markerX - 11, cy - 11, 22, 22);
      if (site.destroyed) {
        ink.beginPath();
        ink.moveTo(markerX - 7, cy);
        ink.lineTo(markerX - 2, cy + 5);
        ink.lineTo(markerX + 7, cy - 5);
        ink.strokeStyle = '#c4c9c5';
        ink.stroke();
      }
      this.label(site.label, cx + 16, cy - 16, labelFont, site.destroyed ? '#c4c9c5' : '#ffd08a');
    }

    if (contents.distinguishUnits) this.label(ringLabels[this.range], ringLabelX, ringLabelY, smallFont, '#e6f5ff');

    // The course to the active waypoint and the stage's later waypoints.
    const waypoint = contents.waypoint;
    if (waypoint) {
      ink.strokeStyle = waypointInk;
      ink.lineWidth = 3;
      ink.beginPath();
      ink.moveTo(this.originX, this.originY);
      for (const point of contents.route) ink.lineTo(this.sx(point.x, point.z), this.sy(point.x, point.z));
      ink.stroke();
      for (const point of contents.route) {
        const wx = this.sx(point.x, point.z), wy = this.sy(point.x, point.z);
        ink.lineWidth = point === waypoint ? 4 : 2.5;
        ink.beginPath();
        ink.arc(wx, wy, point === waypoint ? 13 : 9, 0, Math.PI * 2);
        ink.stroke();
      }
      this.edgeArrow(this.sx(waypoint.x, waypoint.z), this.sy(waypoint.x, waypoint.z));
    }

    for (const craft of contents.aircraft) {
      if (craft.own) continue;
      this.aircraft(this.sx(craft.x, craft.z), this.sy(craft.x, craft.z), craft.heading - rotation, 15, '#7fe6ff');
    }
    this.aircraft(this.originX, this.originY, heading - rotation, 19, '#fff3b0');

    // Header: the stage or objective. Footer: the waypoint, then the mode and range.
    ink.fillStyle = 'rgba(8, 18, 24, 0.86)';
    ink.fillRect(0, 0, SIZE, HEADER);
    ink.fillRect(0, SIZE - FOOTER, SIZE, FOOTER);
    this.text(contents.objective, 14, HEADER / 2 + 1, headerFont, '#f2f5ea', 'left', SIZE - 28);
    const footer = SIZE - FOOTER / 2 + 1;
    if (waypoint) {
      waypointBearing(this.own, heading, waypoint, this.bearing);
      const titleY = waypoint.objective ? footer - 12 : footer;
      this.text(this.upper(waypoint.label), 14, titleY, waypoint.objective ? labelFont : footerFont, waypointInk, 'left', 320);
      if (waypoint.objective) this.text(this.upper(waypoint.objective), 14, footer + 15, smallFont, '#f2f5ea', 'left', 345);
      this.text(distanceLabel(this.bearing.distance), SIZE - 14, footer, footerFont, '#ffffff', 'right', 150);
    } else this.text(this.upper(chart.layers.label), 14, footer, footerFont, '#cfe0e4', 'left', SIZE - 28);
    this.text(badges[this.northUp ? 1 : 0][this.range], 12, HEADER + 22, labelFont, '#9fe9ff', 'left');
    if (contents.distinguishUnits) this.text('● OBJECTIVE   ○ OPTIONAL', 12, HEADER + 50, smallFont, '#ffb0a6', 'left');
    if (!this.northUp) this.northArrow(SIZE - 34, HEADER + 34, rotation);
    if (this.lineUp) this.lineUpPrompt();
  }

  /** "Line up for takeoff?" over the chart, with YES where a hand presses it. It flashes when it first appears. */
  private lineUpPrompt() {
    const ink = this.ink;
    const since = this.drawnAt - this.lineUpSince;
    const flash = since < LINE_UP_FLASH_MS && Math.floor(since / MAP_REDRAW_MS) % 2 === 0;
    const width = mapLineUpButton.width * facePixels, height = mapLineUpButton.height * facePixels;
    const cx = SIZE / 2, cy = SIZE / 2 + mapLineUpButton.drop * facePixels;
    const top = cy - height / 2 - 112, bottom = cy + height / 2 + 46;
    ink.fillStyle = 'rgba(8, 18, 24, 0.92)';
    ink.fillRect(16, top, SIZE - 32, bottom - top);
    ink.lineWidth = 5;
    ink.strokeStyle = flash ? '#ffffff' : '#5fd474';
    ink.strokeRect(16, top, SIZE - 32, bottom - top);
    this.text('LINE UP FOR TAKEOFF?', cx, top + 36, headerFont, '#f2f5ea', 'center', SIZE - 64);
    this.text(this.lineUp, cx, top + 76, labelFont, '#cfe0e4', 'center', SIZE - 64);
    ink.fillStyle = this.lineUpHover ? '#ffffff' : flash ? '#c4ffcb' : '#43c45e';
    ink.fillRect(cx - width / 2, cy - height / 2, width, height);
    ink.lineWidth = 3;
    ink.strokeStyle = '#0b1a0f';
    ink.strokeRect(cx - width / 2, cy - height / 2, width, height);
    ink.font = yesFont;
    ink.textAlign = 'center';
    ink.textBaseline = 'middle';
    ink.fillStyle = '#0b1a0f';
    ink.fillText('YES', cx, cy + 3);
    this.text(this.lineUpHint, cx, cy + height / 2 + 24, smallFont, '#9fe9ff', 'center', SIZE - 64);
  }

  /** A label in capitals, converted only when it changes. */
  private upper(label: string) {
    if (label !== this.upperSource) {
      this.upperSource = label;
      this.shownLabel = label.toUpperCase();
    }
    return this.shownLabel;
  }

  /** A map label, left out where it would overlap one already drawn or the header and footer. */
  private label(value: string, x: number, y: number, style: string, color: string) {
    if (y < HEADER + 12 || y > SIZE - FOOTER - 12 || x > SIZE - 30 || x < -100) return;
    for (let i = 0; i < this.labelCount; i++) {
      if (Math.abs(this.labels[i * 2] - x) < 120 && Math.abs(this.labels[i * 2 + 1] - y) < 24) return;
    }
    if (this.labelCount < maxLabels) {
      this.labels[this.labelCount * 2] = x;
      this.labels[this.labelCount * 2 + 1] = y;
      this.labelCount++;
    }
    this.text(value, x, y, style, color, 'left', 200);
  }

  private text(value: string, x: number, y: number, style: string, color: string, align: CanvasTextAlign, width = SIZE) {
    const ink = this.ink;
    ink.font = style;
    ink.textAlign = align;
    ink.textBaseline = 'middle';
    ink.lineWidth = 5;
    ink.strokeStyle = halo;
    ink.strokeText(value, x, y, width);
    ink.fillStyle = color;
    ink.fillText(value, x, y, width);
  }

  private servicePoint({ point, label }: ChartLayers['service'][number]) {
    const ink = this.ink;
    const { x, z } = point.kind === 'runway' ? point.runway : point;
    const cx = this.sx(x, z), cy = this.sy(x, z);
    const color = point.friendly ? friendlyInk : enemyInk;
    ink.save();
    ink.translate(cx, cy);
    ink.fillStyle = color;
    ink.strokeStyle = '#2b3236';
    ink.lineWidth = 1.5;
    if (point.kind === 'runway') {
      ink.rotate(-this.rotation);
      const w = Math.max(7, point.runway.width * this.scale), l = Math.max(16, point.runway.length * this.scale);
      ink.fillRect(-w / 2, -l / 2, w, l);
      ink.strokeRect(-w / 2, -l / 2, w, l);
      if (!point.friendly) {
        // Keep the closed-runway X readable even at the farthest zoom.
        ink.beginPath();
        ink.moveTo(-5, -6);
        ink.lineTo(5, 6);
        ink.moveTo(5, -6);
        ink.lineTo(-5, 6);
        ink.lineWidth = 6;
        ink.stroke();
        ink.strokeStyle = '#fff';
        ink.lineWidth = 3;
        ink.stroke();
      }
    } else {
      const r = Math.max(8, point.size / 2 * this.scale);
      ink.beginPath();
      ink.arc(0, 0, r, 0, Math.PI * 2);
      ink.fill();
      ink.stroke();
      ink.fillStyle = '#152523';
      ink.font = padFont;
      ink.textAlign = 'center';
      ink.textBaseline = 'middle';
      ink.fillText('H', 0, 1);
    }
    ink.restore();
    if (cx < 0 || cx > SIZE || cy < HEADER || cy > SIZE - FOOTER) return;
    this.label(label, cx > SIZE - 214 ? cx - 210 : cx + 14, cy > SIZE - FOOTER - 34 ? cy - 22 : cy + 22,
      smallFont, point.friendly ? '#a4ffc8' : '#ff9b91');
  }

  private unit(x: number, z: number, kind: string, alive: boolean, locked: boolean, optional: boolean) {
    const ink = this.ink;
    const cx = this.sx(x, z), cy = this.sy(x, z);
    if (cx < -10 || cy < -10 || cx > SIZE + 10 || cy > SIZE + 10) return;
    if (!alive) {
      ink.strokeStyle = '#8f9592';
      ink.lineWidth = 2.5;
      ink.beginPath();
      ink.moveTo(cx - 4, cy - 4);
      ink.lineTo(cx + 4, cy + 4);
      ink.moveTo(cx + 4, cy - 4);
      ink.lineTo(cx - 4, cy + 4);
      ink.stroke();
      return;
    }
    ink.fillStyle = kind === 'air' ? '#ffa64d' : '#ff4f43';
    ink.strokeStyle = halo;
    ink.lineWidth = 2;
    ink.beginPath();
    if (kind === 'air') {
      ink.moveTo(cx, cy - 7);
      ink.lineTo(cx + 6, cy + 5);
      ink.lineTo(cx - 6, cy + 5);
      ink.closePath();
    } else if (kind === 'bunker' || kind === 'vehicle') ink.rect(cx - 5, cy - 5, 10, 10);
    else if (kind === 'armored') {
      ink.moveTo(cx, cy - 7);
      ink.lineTo(cx + 7, cy);
      ink.lineTo(cx, cy + 7);
      ink.lineTo(cx - 7, cy);
      ink.closePath();
    } else ink.arc(cx, cy, 5.5, 0, Math.PI * 2);
    if (optional) {
      ink.lineWidth = 4.5;
      ink.stroke();
      ink.strokeStyle = kind === 'air' ? '#ffc07d' : '#ff9a82';
      ink.lineWidth = 2.5;
      ink.stroke();
    } else {
      ink.stroke();
      ink.fill();
    }
    if (locked) {
      ink.strokeStyle = '#71ffff';
      ink.lineWidth = 2.5;
      ink.beginPath();
      ink.arc(cx, cy, 11, 0, Math.PI * 2);
      ink.stroke();
    }
  }

  /** An aircraft symbol pointing along `angle`, clockwise from screen up. */
  private aircraft(x: number, y: number, angle: number, size: number, color: string) {
    const ink = this.ink;
    ink.save();
    ink.translate(x, y);
    ink.rotate(angle);
    ink.beginPath();
    ink.moveTo(0, -size);
    ink.lineTo(size * 0.18, -size * 0.35);
    ink.lineTo(size, size * 0.1);
    ink.lineTo(size, size * 0.32);
    ink.lineTo(size * 0.16, size * 0.12);
    ink.lineTo(size * 0.12, size * 0.62);
    ink.lineTo(size * 0.42, size * 0.85);
    ink.lineTo(size * 0.42, size);
    ink.lineTo(-size * 0.42, size);
    ink.lineTo(-size * 0.42, size * 0.85);
    ink.lineTo(-size * 0.12, size * 0.62);
    ink.lineTo(-size * 0.16, size * 0.12);
    ink.lineTo(-size, size * 0.32);
    ink.lineTo(-size, size * 0.1);
    ink.lineTo(-size * 0.18, -size * 0.35);
    ink.closePath();
    ink.lineWidth = 4;
    ink.strokeStyle = halo;
    ink.stroke();
    ink.fillStyle = color;
    ink.fill();
    ink.restore();
  }

  /** A pointer at the map's edge toward a waypoint off the screen. */
  private edgeArrow(x: number, y: number) {
    const left = 18, right = SIZE - 18, top = HEADER + 18, bottom = SIZE - FOOTER - 18;
    if (x >= left && x <= right && y >= top && y <= bottom) return;
    const dx = x - this.originX, dy = y - this.originY;
    let t = 1;
    if (dx) t = Math.min(t, ((dx > 0 ? right : left) - this.originX) / dx);
    if (dy) t = Math.min(t, ((dy > 0 ? bottom : top) - this.originY) / dy);
    const ink = this.ink;
    ink.save();
    ink.translate(this.originX + dx * t, this.originY + dy * t);
    ink.rotate(Math.atan2(dx, -dy));
    ink.beginPath();
    ink.moveTo(0, -14);
    ink.lineTo(12, 10);
    ink.lineTo(-12, 10);
    ink.closePath();
    ink.lineWidth = 4;
    ink.strokeStyle = halo;
    ink.stroke();
    ink.fillStyle = waypointInk;
    ink.fill();
    ink.restore();
  }

  /** In track-up, which way north lies. */
  private northArrow(x: number, y: number, rotation: number) {
    const ink = this.ink;
    ink.save();
    ink.translate(x, y);
    ink.beginPath();
    ink.arc(0, 0, 22, 0, Math.PI * 2);
    ink.fillStyle = 'rgba(8, 18, 24, 0.75)';
    ink.fill();
    ink.rotate(-rotation);
    ink.beginPath();
    ink.moveTo(0, -19);
    ink.lineTo(7, -6);
    ink.lineTo(-7, -6);
    ink.closePath();
    ink.fillStyle = '#ff7a6a';
    ink.fill();
    ink.fillStyle = '#ffffff';
    ink.font = `800 17px ${font}`;
    ink.textAlign = 'center';
    ink.textBaseline = 'middle';
    ink.fillText('N', 0, 6);
    ink.restore();
  }
}

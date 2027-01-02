import { badge } from '../look/liveries.ts';
import { placardPlaces, placardSheet, placardSheetSize, type Placard } from '../scene-assets/placards.ts';
import { font } from './panel-surface.ts';

// Draws the signs on the gunner's fittings, once, on the sheet they share ([ADR 85](../../docs/adr/85-gunner-stations.md)).

type Ink = CanvasRenderingContext2D;
type Draw = (ink: Ink, width: number, height: number) => void;
const cream = '#fff6df', dark = '#2a160f', brass = '#d8ab5e', soft = '#d9d2bd', black = '#0f1719', needle = '#ff7a4a', amber = '#ffab4a';
const quarter = Math.PI / 2, degree = Math.PI / 180;

function write(ink: Ink, value: string, x: number, y: number, size: number, color: string, weight = 700, width = Infinity) {
  ink.font = `${weight} ${size}px ${font}`;
  const wide = ink.measureText(value).width;
  if (wide > width) ink.font = `${weight} ${size * width / wide}px ${font}`;
  ink.textAlign = 'center';
  ink.textBaseline = 'middle';
  ink.fillStyle = color;
  ink.fillText(value, x, y);
}
const disc = (ink: Ink, x: number, y: number, radius: number, color: string) => {
  ink.fillStyle = color;
  ink.beginPath();
  ink.arc(x, y, radius, 0, Math.PI * 2);
  ink.fill();
};
/** One engraved line in a border. */
const engraved = (words: string, paper = brass, ink = dark): Draw => (pen, w, h) => {
  pen.fillStyle = paper;
  pen.fillRect(0, 0, w, h);
  pen.strokeStyle = ink;
  pen.lineWidth = h * 0.05;
  pen.strokeRect(h * 0.09, h * 0.09, w - h * 0.18, h * 0.82);
  write(pen, words, w / 2, h * 0.54, h * 0.62, ink, 700, w - h * 0.5);
};
/** A word on a plate that says whether it is on. */
const state = (word: string, on: boolean): Draw => (pen, w, h) => {
  pen.fillStyle = on ? '#7dff8a' : '#38403a';
  pen.fillRect(0, 0, w, h);
  write(pen, word, w / 2, h * 0.54, h * 0.80, on ? '#0d1a10' : '#8d978c', 700, w - h * 0.5);
};
/** The lit face of a FIRE button. */
const face = (word: string): Draw => (pen, w, h) => {
  const glow = pen.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w * 0.6);
  glow.addColorStop(0, '#ff6a45');
  glow.addColorStop(1, '#e5381f');
  pen.fillStyle = glow;
  pen.fillRect(0, 0, w, h);
  write(pen, word, w / 2, h * 0.53, h * 0.56, cream, 800, w * 0.88);
};
/** Letters as tall as the top of a trigger, which look right from a low angle, as the words on a road do. White, for the trigger to colour. */
const tall = (word: string): Draw => (pen, w, h) => {
  pen.font = `800 ${h * 0.4}px ${font}`;
  pen.textAlign = 'center';
  pen.textBaseline = 'alphabetic';
  pen.fillStyle = '#ffffff';
  const { width, actualBoundingBoxAscent: rise } = pen.measureText(word), high = h * (word.length > 5 ? 0.42 : 0.49);
  pen.translate(w / 2, (h + high) / 2);
  pen.scale(w * 0.93 / width, high / rise);
  pen.fillText(word, 0, 0);
};
/** Writes a word round the top of a circle about the origin, no longer than `most` along it. */
function around(ink: Ink, word: string, radius: number, size: number, most: number) {
  const gap = size * 0.09, long = () => [...word].reduce((sum, letter) => sum + ink.measureText(letter).width + gap, 0);
  ink.font = `700 ${size}px ${font}`;
  const wide = long(), fit = Math.min(1, most / wide);
  ink.font = `700 ${size * fit}px ${font}`;
  ink.textAlign = 'center';
  ink.textBaseline = 'middle';
  ink.fillStyle = '#1d1a14';
  let along = -wide * fit / 2;
  for (const letter of word) {
    const width = (ink.measureText(letter).width + gap * fit);
    ink.save();
    ink.rotate((along + width / 2) / radius);
    ink.fillText(letter, 0, -radius);
    ink.restore();
    along += width;
  }
}
/** Marks round a dial. Every `every`th is longer, with a label from `name`. */
function marks(pen: Ink, w: number, count: number, from: number, sweep: number, every: number, name: (index: number) => string) {
  const c = w / 2;
  pen.strokeStyle = cream;
  for (let i = 0; i <= count; i++) {
    const angle = from + sweep * i / count, long = i % every === 0, x = Math.cos(angle) * c, y = Math.sin(angle) * c, inner = long ? 0.78 : 0.85;
    pen.lineWidth = w * (long ? 0.020 : 0.009);
    pen.beginPath();
    pen.moveTo(c + x * 0.94, c + y * 0.94);
    pen.lineTo(c + x * inner, c + y * inner);
    pen.stroke();
    if (long) write(pen, name(i), c + x * 0.60, c + y * 0.60, w * 0.115, soft);
  }
}

const drawings: Record<Placard, Draw> = {
  hazard(pen, w, h) {
    pen.fillStyle = '#e2a52b';
    pen.fillRect(0, 0, w, h);
    pen.fillStyle = '#14191a';
    for (let x = -h; x < w + h; x += 88) {
      pen.beginPath();
      pen.moveTo(x, h);
      pen.lineTo(x + 44, h);
      pen.lineTo(x + 44 + h, 0);
      pen.lineTo(x + h, 0);
      pen.fill();
    }
  },
  fire: face('FIRE'),
  away: face('AWAY'),
  'drop-lock'(pen, w, h) {
    pen.fillStyle = amber;
    pen.fillRect(0, 0, w, h);
    pen.strokeStyle = '#14191a';
    pen.lineWidth = h * 0.11;
    pen.lineCap = 'round';
    pen.beginPath();
    for (const slope of [-1, 1]) {
      pen.moveTo(h * 0.38, h * (0.5 - slope * 0.20));
      pen.lineTo(h * 0.78, h * (0.5 + slope * 0.20));
    }
    pen.stroke();
    write(pen, 'DROP LOCK', w / 2 + h * 0.36, h * 0.54, h * 0.70, '#14191a', 800, w - h * 1.3);
  },
  seeker: engraved('SEEKER'),
  'seeker-cap'(pen, w) {
    disc(pen, w / 2, w / 2, w * 0.49, brass);
    pen.strokeStyle = dark;
    pen.lineWidth = w * 0.02;
    pen.beginPath();
    pen.arc(w / 2, w / 2, w * 0.45, 0, Math.PI * 2);
    pen.stroke();
    write(pen, 'SEEKER', w / 2, w * 0.51, w * 0.215, dark, 800);
  },
  'trigger-guns': tall('GUNS'),
  'trigger-cannon': tall('CANNON'),
  'trigger-bomb': tall('BOMB'),
  'trigger-fire': tall('FIRE'),
  blank(pen, w, h) {
    pen.fillStyle = '#ffffff';
    pen.fillRect(0, 0, w, h);
  },
  // Flat letters on dark, because the plate is not a key.
  laser(pen, w, h) {
    pen.fillStyle = '#24261f';
    pen.fillRect(0, 0, w, h);
    write(pen, 'LASER', w / 2, h * 0.54, h * 0.92, '#ff7a5c', 700, w * 0.92);
  },
  recenter(pen, w) {
    const c = w / 2;
    pen.translate(c, c);
    around(pen, 'RECENTER', w * 0.397, w * 0.162, w * 0.90);
    disc(pen, 0, 0, w * 0.306, '#15211f');
    pen.strokeStyle = '#6f827b';
    pen.lineWidth = w * 0.011;
    pen.beginPath();
    pen.arc(0, 0, w * 0.2625, 0, Math.PI * 2);
    pen.stroke();
    // The aircraft from above, nose up.
    const m = w * 0.306;
    pen.fillStyle = '#d6dccd';
    pen.beginPath();
    pen.ellipse(0, 0, m * 0.085, m * 0.42, 0, 0, Math.PI * 2);
    pen.fill();
    pen.fillRect(-0.50 * m, -0.13 * m, m, 0.16 * m);
    pen.fillRect(-0.20 * m, 0.27 * m, 0.40 * m, 0.11 * m);
  },
  guns: state('GUNS', true),
  'guns-off': state('GUNS', false),
  cannon: state('CANNON', true),
  'cannon-off': state('CANNON', false),
  'bombs-eye': engraved("BOMB'S EYE", '#ffc873'),
  'glide-bomb': engraved('GLIDE BOMB'),
  'glide-bomb-name'(pen, w, h) { write(pen, 'GLIDE BOMB', w / 2, h * 0.55, h * 0.84, '#f7e9ca', 700, w * 0.98); },
  badge(pen, w) {
    pen.scale(w / 512, w / 512);
    badge(pen);
  },
  seat(pen, w, h) {
    pen.fillStyle = '#2b2f2b';
    pen.fillRect(0, 0, w, h);
    pen.fillStyle = '#ffe2a6';
    pen.beginPath();
    pen.moveTo(w * 0.16, h * 0.24);
    pen.lineTo(w * 0.16 + h * 0.32, h * 0.76);
    pen.lineTo(w * 0.16 - h * 0.32, h * 0.76);
    pen.fill();
    write(pen, 'SEAT', w * 0.58, h * 0.55, h * 0.78, '#ffe2a6');
  },
  maker(pen, w, h) {
    pen.fillStyle = '#c99e55';
    pen.fillRect(0, 0, w, h);
    pen.strokeStyle = dark;
    pen.lineWidth = h * 0.03;
    pen.strokeRect(h * 0.06, h * 0.06, w - h * 0.12, h * 0.88);
    write(pen, 'GLIDE BOMB  MK 2', w / 2, h * 0.30, h * 0.20, dark, 800, w * 0.88);
    write(pen, 'HOLLOW COAST AIR PATROL', w / 2, h * 0.54, h * 0.13, dark, 700, w * 0.88);
    write(pen, 'SERIAL 0417   1 FLIGHT', w / 2, h * 0.76, h * 0.13, dark, 700, w * 0.88);
  },
  height(pen, w) {
    disc(pen, w / 2, w / 2, w / 2, black);
    marks(pen, w, 20, -225 * degree, 270 * degree, 5, (i) => `${i / 5}`);
    write(pen, 'HEIGHT', w / 2, w * 0.34, w * 0.080, soft);
  },
  heading(pen, w) {
    disc(pen, w / 2, w / 2, w / 2, black);
    marks(pen, w, 36, -quarter, Math.PI * 2, 9, (i) => ['N', 'E', 'S', 'W', ''][i / 9]);
  },
  'heading-mark'(pen, w) {
    pen.fillStyle = needle;
    pen.beginPath();
    pen.moveTo(w / 2, w * 0.16);
    pen.lineTo(w * 0.45, w * 0.03);
    pen.lineTo(w * 0.55, w * 0.03);
    pen.fill();
  },
  horizon(pen, w) {
    const c = w / 2;
    pen.strokeStyle = amber;
    pen.lineWidth = w * 0.028;
    pen.beginPath();
    for (const side of [-1, 1]) {
      pen.moveTo(c + side * w * 0.34, c);
      pen.lineTo(c + side * w * 0.14, c);
      pen.lineTo(c + side * w * 0.08, c + w * 0.05);
    }
    pen.stroke();
    disc(pen, c, c, w * 0.025, amber);
  },
  // The words on the wings of the bomb's panel, laid out as the parts are: 144 by 183 mm.
  bombs(pen, w, h) {
    const at = (x: number, y: number) => [w * (0.5 + x / 0.144), h * (0.5 - y / 0.183)] as const, size = h / 0.183 * 0.0092;
    write(pen, 'BOMBS', ...at(0, 0.077), size * 1.2, soft);
    for (const [i, name] of ['LINK', 'FUZE', 'POWER'].entries()) write(pen, name, ...at(-0.040 + i * 0.040, 0.0005), size, soft);
    for (const [i, name] of ['ARM', 'LINK', 'LAMPS'].entries()) write(pen, name, ...at(-0.040 + i * 0.040, -0.065), size, soft);
  },
  fuses(pen, w, h) {
    const at = (x: number, y: number) => [w * (0.5 + x / 0.144), h * (0.5 - y / 0.183)] as const, size = h / 0.183 * 0.0066;
    for (const [i, name] of ['NAV', 'TV', 'FIN', 'FIN', 'PWR'].entries()) write(pen, name, ...at(-0.042 + i * 0.021, -0.047), size, soft);
    write(pen, 'FUSES', ...at(0, -0.061), size * 1.15, soft);
  },
};

let drawn = false;
/** Draws every sign. The game calls it once, before the first cockpit is built. */
export function drawPlacards() {
  if (drawn) return;
  drawn = true;
  const canvas = document.createElement('canvas');
  canvas.width = placardSheetSize.width;
  canvas.height = placardSheetSize.height;
  const pen = canvas.getContext('2d')!;
  for (const [name, { x, y, width, height }] of Object.entries(placardPlaces)) {
    pen.save();
    pen.translate(x, y);
    pen.beginPath();
    pen.rect(0, 0, width, height);
    pen.clip();
    drawings[name as Placard](pen, width, height);
    pen.restore();
  }
  placardSheet.image = canvas;
  placardSheet.needsUpdate = true;
}

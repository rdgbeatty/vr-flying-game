import { CanvasTexture, NoColorSpace, type Texture } from '@iwsdk/core';

// Hollow Coast Air Patrol: one squadron with a shared cream, gull badge and lettering. Each aircraft has its own lead
// colour, number and age.

export type AirframeType = 'trainer' | 'bulwark' | 'swift' | 'gunship' | 'bomber' | 'kestrel';

export interface Livery {
  type: AirframeType;
  title: string;
  number: string;
  top: number;
  belly: number;
  band: number;
  tip: number;
  /** Lettering: dark on light paint, cream on dark. */
  ink: 'dark' | 'cream';
  /** From 0, fresh from the paint shop, to 1, years of work. */
  wear: number;
  /** Where the name sits on the hull's sides: height, distance aft, and size, in metres. */
  name: readonly [y: number, z: number, size: number];
  /** The gull roundel on both wings (span, distance aft, size) and the badge on the fin (distance aft, height, size). */
  wingMark: readonly [x: number, z: number, size: number];
  finMark: readonly [z: number, y: number, size: number];
}

const cream = 0xf0e2c2, teal = 0x1f5263;
export const liveries = {
  trainer: {
    type: 'trainer', title: 'TRAINER', number: '03', top: 0xe9ab2c, belly: cream, band: teal, tip: teal, ink: 'dark', wear: 0.95,
    name: [0.12, 1.28, 1.75], wingMark: [3.35, 0.10, 1.0], finMark: [3.02, 0.80, 0.60],
  },
  trainerTwo: {
    type: 'trainer', title: 'TRAINER', number: '05', top: 0xe9ab2c, belly: cream, band: 0xd4532a, tip: 0xd4532a, ink: 'dark', wear: 0.95,
    name: [0.12, 1.28, 1.75], wingMark: [3.35, 0.10, 1.0], finMark: [3.02, 0.80, 0.60],
  },
  bulwark: {
    type: 'bulwark', title: 'BULWARK', number: '07', top: 0x1a5568, belly: 0xf0e0be, band: 0xd4472a, tip: 0xf0e0be, ink: 'cream', wear: 0.32,
    name: [0.25, 0.88, 1.42], wingMark: [3.86, -0.12, 0.92], finMark: [3.27, 0.72, 0.60],
  },
  swift: {
    type: 'swift', title: 'SWIFT', number: '11', top: 0x453a66, belly: 0xf0e2c4, band: 0xe8633c, tip: 0xe8633c, ink: 'cream', wear: 0.06,
    name: [0.13, 1.52, 1.55], wingMark: [2.62, 0.62, 0.92], finMark: [3.06, 0.86, 0.60],
  },
  gunship: {
    type: 'gunship', title: 'PORTSIDE', number: '14', top: 0x3d5c4c, belly: cream, band: 0xe0a52e, tip: 0xe0a52e, ink: 'cream', wear: 0.5,
    name: [-0.28, -1.0, 2.3], wingMark: [7.3, 0.15, 1.5], finMark: [6.35, 1.95, 1.0],
  },
  bomber: {
    type: 'bomber', title: 'LANTERN', number: '21', top: 0x6f2f35, belly: cream, band: 0xe0a52e, tip: 0xe0a52e, ink: 'cream', wear: 0.45,
    name: [0.30, 1.6, 2.6], wingMark: [9.2, 0.0, 1.7], finMark: [5.75, 1.35, 1.0],
  },
  kestrel: {
    type: 'kestrel', title: 'KESTREL', number: '09', top: 0xcf5a2c, belly: cream, band: teal, tip: teal, ink: 'dark', wear: 0.4,
    name: [0.02, 0.62, 1.25], wingMark: [99, 0, 1], finMark: [4.86, 0.72, 0.55],
  },
} as const satisfies Record<string, Livery>;
export type LiveryId = keyof typeof liveries;
const ids = Object.keys(liveries) as LiveryId[];

/** The sheet is 4 by 4 squares: the badge, the wing roundel, then one name plate for each livery. */
export const sheetCells = 4;
export const badgeCell = [0, 0] as const, roundelCell = [1, 0] as const;
export const nameCell = (id: LiveryId) => [(2 + ids.indexOf(id)) % sheetCells, Math.floor((2 + ids.indexOf(id)) / sheetCells)] as const;

const face = '"Ubuntu Sans", Roboto, "Segoe UI", system-ui, sans-serif';
const inks = { cream: '#f7e9ca', dark: '#173f4c' };

function gull(ink: CanvasRenderingContext2D, x: number, y: number, scale: number) {
  ink.save();
  ink.translate(x, y);
  ink.scale(scale, scale);
  ink.beginPath();
  ink.moveTo(-100, -18);
  ink.bezierCurveTo(-70, -62, -28, -48, 0, 4);
  ink.bezierCurveTo(28, -48, 70, -62, 100, -18);
  ink.bezierCurveTo(66, -34, 34, -18, 8, 40);
  ink.lineTo(0, 52);
  ink.lineTo(-8, 40);
  ink.bezierCurveTo(-34, -18, -66, -34, -100, -18);
  ink.fill();
  ink.restore();
}

function disc(ink: CanvasRenderingContext2D, x: number, y: number, radius: number, color: string) {
  ink.fillStyle = color;
  ink.beginPath();
  ink.arc(x, y, radius, 0, Math.PI * 2);
  ink.fill();
}

/** The squadron's badge in a 512-pixel square. */
export function badge(ink: CanvasRenderingContext2D) {
  disc(ink, 256, 256, 246, inks.cream);
  disc(ink, 256, 256, 206, '#1d5263');
  ink.save();
  ink.beginPath();
  ink.arc(256, 256, 206, 0, Math.PI * 2);
  ink.clip();
  disc(ink, 256, 330, 92, '#df5a38');
  ink.fillStyle = inks.cream;
  for (let wave = 0; wave < 3; wave++) {
    const y = 338 + wave * 44, at = (i: number) => Math.sin(i * 1.05 + wave) * 9;
    ink.beginPath();
    for (let i = 0; i <= 12; i++) ink.lineTo(20 + i * 40, y + at(i));
    for (let i = 12; i >= 0; i--) ink.lineTo(20 + i * 40, y + 17 + at(i));
    ink.fill();
  }
  ink.restore();
  gull(ink, 256, 196, 1.45);
}

let sheet: Texture | undefined;
/** Every badge and name, drawn once when an aircraft is first shown. */
export function markingSheet() {
  if (sheet) return sheet;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 2048;
  const ink = canvas.getContext('2d')!;
  const cell = ([column, row]: readonly [number, number], draw: () => void) => {
    ink.save();
    ink.translate(column * 512, row * 512);
    draw();
    ink.restore();
  };
  cell(badgeCell, () => badge(ink));
  cell(roundelCell, () => {
    disc(ink, 256, 256, 236, '#df5a38');
    ink.fillStyle = inks.cream;
    gull(ink, 256, 246, 2.05);
  });
  ink.textAlign = 'center';
  ink.textBaseline = 'middle';
  for (const id of ids) cell(nameCell(id), () => {
    const { title, number, ink: color } = liveries[id];
    ink.fillStyle = inks[color];
    ink.font = `800 104px ${face}`;
    ink.fillText(`${title} ${number}`, 256, 226, 492);
    ink.font = `600 41px ${face}`;
    ink.fillText('HOLLOW COAST AIR PATROL', 256, 306, 492);
  });
  sheet = new CanvasTexture(canvas);
  sheet.name = 'Aircraft markings';
  sheet.colorSpace = NoColorSpace;
  sheet.flipY = false;
  sheet.anisotropy = 4;
  return sheet;
}

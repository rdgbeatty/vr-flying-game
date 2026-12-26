import { coastRegion } from './coast-region.ts';

export interface CoastTree {
  x: number;
  /** The ground at its foot. */
  y: number;
  z: number;
  height: number;
  width: number;
  /** A round broadleaf crown rather than a pine. */
  round: boolean;
}

// `public/coast/trees.bin`, written by `npm run bake:coast`. Trees are grouped in square cells, so the game can draw each
// cell at its own detail. Header: a Uint32 count of trees, then a Uint32 count for each cell in rows from the north west.
// Then 8 bytes a tree: Uint16 x and z in quarter metres from the region's corner, Uint16 height of its foot in 2 cm
// steps, Uint8 height in tenths of a metre, and a last byte with its width in tenths and the top bit set for a round crown.

/** The side of a cell of trees, in metres. */
export const treeCell = 512;
const columns = coastRegion.width / treeCell, rows = coastRegion.length / treeCell;
const header = 4 * (1 + columns * rows), bytes = 8;

const cellOf = (x: number, z: number) =>
  Math.floor((z - coastRegion.north) / treeCell) * columns + Math.floor((x - coastRegion.west) / treeCell);

export function packTrees(trees: readonly CoastTree[]) {
  const cells = Array.from({ length: columns * rows }, () => [] as CoastTree[]);
  for (const tree of trees) cells[cellOf(tree.x, tree.z)].push(tree);
  const data = new Uint8Array(header + trees.length * bytes), view = new DataView(data.buffer);
  view.setUint32(0, trees.length, true);
  let at = header;
  cells.forEach((cell, i) => {
    view.setUint32(4 + i * 4, cell.length, true);
    for (const tree of cell) {
      view.setUint16(at, Math.round((tree.x - coastRegion.west) * 4), true);
      view.setUint16(at + 2, Math.round((tree.z - coastRegion.north) * 4), true);
      view.setUint16(at + 4, Math.round(tree.y * 50), true);
      data[at + 6] = Math.round(tree.height * 10);
      data[at + 7] = Math.min(127, Math.round(tree.width * 10)) | (tree.round ? 128 : 0);
      at += bytes;
    }
  });
  return data;
}

export interface TreeCell { x: number; z: number; trees: CoastTree[] }

/** Reads the planted cells back, each with its centre. */
export function unpackTrees(data: Uint8Array): TreeCell[] {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength), cells: TreeCell[] = [];
  if (data.length !== header + view.getUint32(0, true) * bytes) throw new Error('Hollow Coast trees file is damaged');
  let at = header;
  for (let i = 0; i < columns * rows; i++) {
    const count = view.getUint32(4 + i * 4, true);
    if (!count) continue;
    const trees = Array.from({ length: count }, (): CoastTree => {
      const tree = {
        x: coastRegion.west + view.getUint16(at, true) / 4, z: coastRegion.north + view.getUint16(at + 2, true) / 4,
        y: view.getUint16(at + 4, true) / 50, height: data[at + 6] / 10, width: (data[at + 7] & 127) / 10, round: data[at + 7] > 127,
      };
      at += bytes;
      return tree;
    });
    cells.push({
      x: coastRegion.west + (i % columns + 0.5) * treeCell, z: coastRegion.north + (Math.floor(i / columns) + 0.5) * treeCell, trees,
    });
  }
  return cells;
}

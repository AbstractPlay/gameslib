import type { playerid } from "./types.js";
import { bandLetter, maxChebyshev } from "./types.js";
import { boardGeom, chebyshevFromCenter, coords2algebraic, inBounds, outerBandDistance } from "./geometry.js";
import type { BoardGeom } from "./geometry.js";

type FrameCells = [string, string, string, string];

function frameKey(cells: readonly string[]): string {
  return [...cells].sort().join(",");
}

/** Cells on Chebyshev band `k`, clockwise from the north-west corner of that band. */
function ringWalk(k: number, geom: BoardGeom): string[] {
  const c = geom.center;
  const cells: string[] = [];
  for (let x = c - k; x <= c + k; x++) {
    cells.push(coords2algebraic(x, c - k, geom.size));
  }
  for (let y = c - k + 1; y <= c + k; y++) {
    cells.push(coords2algebraic(c + k, y, geom.size));
  }
  for (let x = c + k - 1; x >= c - k; x--) {
    cells.push(coords2algebraic(x, c + k, geom.size));
  }
  for (let y = c + k - 1; y >= c - k + 1; y--) {
    cells.push(coords2algebraic(c - k, y, geom.size));
  }
  return cells;
}

/** Orthogonal frame on band k (Fig 11 slot 1): corners (cx±k, cy±k). */
function orthogonalFrame(k: number, geom: BoardGeom): FrameCells | undefined {
  const c = geom.center;
  const pts: [number, number][] = [
    [c - k, c - k],
    [c + k, c - k],
    [c + k, c + k],
    [c - k, c + k],
  ];
  for (const [x, y] of pts) {
    if (!inBounds(x, y, geom.size)) {
      return undefined;
    }
  }
  return pts.map(([x, y]) => coords2algebraic(x, y, geom.size)) as FrameCells;
}

/** All valid frames on band k: 4-stone squares centred on the throne with every vertex on band k. */
function framesOnBand(k: number, geom: BoardGeom): FrameCells[] {
  const c = geom.center;
  const seen = new Set<string>();
  const frames: FrameCells[] = [];
  const limit = k + 2;
  for (let dx = -limit; dx <= limit; dx++) {
    for (let dy = -limit; dy <= limit; dy++) {
      if (dx === 0 && dy === 0) {
        continue;
      }
      const rots: [number, number][] = [
        [dx, dy],
        [-dy, dx],
        [-dx, -dy],
        [dy, -dx],
      ];
      const cells: string[] = [];
      let ok = true;
      for (const [ox, oy] of rots) {
        const x = c + ox;
        const y = c + oy;
        if (!inBounds(x, y, geom.size) || chebyshevFromCenter(x, y, geom) !== k) {
          ok = false;
          break;
        }
        cells.push(coords2algebraic(x, y, geom.size));
      }
      if (!ok) {
        continue;
      }
      const key = frameKey(cells);
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      frames.push(cells as FrameCells);
    }
  }
  return frames;
}

function frameOrderOnBand(k: number, geom: BoardGeom): FrameCells[] {
  const frames = framesOnBand(k, geom);
  const orth = orthogonalFrame(k, geom);
  if (orth === undefined) {
    return frames;
  }
  const orthKey = frameKey(orth);
  const walk = ringWalk(k, geom);
  const indexOf = (cell: string) => {
    const i = walk.indexOf(cell);
    return i < 0 ? 999 : i;
  };
  const rest = frames.filter((f) => frameKey(f) !== orthKey);
  rest.sort((a, b) => {
    const minA = Math.min(...a.map(indexOf));
    const minB = Math.min(...b.map(indexOf));
    return minA - minB || frameKey(a).localeCompare(frameKey(b));
  });
  return [orth, ...rest];
}

/** Fig 11 catalogue: frame id → four member cells (red outer band has no frames). */
function frameCatalog(size: number): Map<string, FrameCells> {
  const geom = boardGeom(size);
  const outer = outerBandDistance(geom);
  const idToCells = new Map<string, FrameCells>();
  for (let k = 1; k < outer; k++) {
    const ordered = frameOrderOnBand(k, geom);
    for (let slot = 0; slot < ordered.length; slot++) {
      const id = `${bandLetter(k)}${slot + 1}`;
      idToCells.set(id, ordered[slot]!);
    }
  }
  return idToCells;
}

export function cellsFromFrameId(id: string, size: number): FrameCells | undefined {
  return frameCatalog(size).get(id);
}

/** @deprecated Name kept for call sites; returns all four frame cells, not only orthogonal corners. */
export function cornersFromFrameId(id: string, size: number): FrameCells | undefined {
  return cellsFromFrameId(id, size);
}

export function completedFrameIds(
  board: Map<string, playerid>,
  player: playerid,
  size: number,
): string[] {
  const ids: string[] = [];
  for (const [id, cells] of frameCatalog(size).entries()) {
    if (cells.every((c) => board.get(c) === player)) {
      ids.push(id);
    }
  }
  return ids.sort((a, b) => a.localeCompare(b));
}

/** True if move newly completed this frame (was not complete before). */
export function newlyCompletedFrameIds(
  before: Map<string, playerid>,
  after: Map<string, playerid>,
  player: playerid,
  size: number,
): string[] {
  const afterIds = new Set(completedFrameIds(after, player, size));
  const beforeIds = new Set(completedFrameIds(before, player, size));
  return [...afterIds].filter((id) => !beforeIds.has(id)).sort((a, b) => a.localeCompare(b));
}

/** @internal Exported for tests — count of frames per band matches Fig 11. */
export function frameCountOnBand(k: number, size: number): number {
  if (k <= 0 || k >= maxChebyshev(size)) {
    return 0;
  }
  return framesOnBand(k, boardGeom(size)).length;
}
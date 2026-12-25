import { Direction, RectGrid } from "../../common/index.js";
import { GameBase } from "../_base.js";
import { maxChebyshev } from "./types.js";

export const ORTH_DIAG: Direction[] = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

export interface BoardGeom {
  size: number;
  center: number;
  throne: string;
}

export function boardGeom(size: number): BoardGeom {
  const center = (size - 1) / 2;
  return {
    size,
    center,
    throne: GameBase.coords2algebraic(center, center, size),
  };
}

export function coords2algebraic(x: number, y: number, size: number): string {
  return GameBase.coords2algebraic(x, y, size);
}

export function algebraic2coords(cell: string, size: number): [number, number] {
  return GameBase.algebraic2coords(cell, size);
}

export function inBounds(x: number, y: number, size: number): boolean {
  return x >= 0 && y >= 0 && x < size && y < size;
}

export function chebyshevFromCenter(x: number, y: number, geom: BoardGeom): number {
  return Math.max(Math.abs(x - geom.center), Math.abs(y - geom.center));
}

export function isThroneCell(cell: string, geom: BoardGeom): boolean {
  return cell === geom.throne;
}

export function oppositeCell(cell: string, geom: BoardGeom): string {
  const [x, y] = algebraic2coords(cell, geom.size);
  const nx = geom.size - 1 - x;
  const ny = geom.size - 1 - y;
  return coords2algebraic(nx, ny, geom.size);
}

/** Outermost playable setup ring (Chebyshev distance). */
export function outerBandDistance(geom: BoardGeom): number {
  return maxChebyshev(geom.size);
}

export function outerRingCells(geom: BoardGeom): string[] {
  const d = outerBandDistance(geom);
  const cells: string[] = [];
  for (let y = 0; y < geom.size; y++) {
    for (let x = 0; x < geom.size; x++) {
      if (chebyshevFromCenter(x, y, geom) === d) {
        cells.push(coords2algebraic(x, y, geom.size));
      }
    }
  }
  return cells.sort((a, b) => a.localeCompare(b));
}

export function adjacent(cell: string, dir: Direction, geom: BoardGeom): string | undefined {
  const [x, y] = algebraic2coords(cell, geom.size);
  const [nx, ny] = RectGrid.move(x, y, dir, 1);
  if (!inBounds(nx, ny, geom.size)) {
    return undefined;
  }
  return coords2algebraic(nx, ny, geom.size);
}

/** Queen ray cells strictly between from and to (exclusive), empty path required by caller. */
export function cellsBetween(from: string, to: string, geom: BoardGeom): string[] {
  const [x1, y1] = algebraic2coords(from, geom.size);
  const [x2, y2] = algebraic2coords(to, geom.size);
  const bearing = RectGrid.bearing(x1, y1, x2, y2);
  if (bearing === undefined) {
    return [];
  }
  return RectGrid.between(x1, y1, x2, y2).map(([x, y]) => coords2algebraic(x, y, geom.size));
}

export function sameQueenLine(from: string, to: string, geom: BoardGeom): boolean {
  if (from === to) {
    return false;
  }
  const [x1, y1] = algebraic2coords(from, geom.size);
  const [x2, y2] = algebraic2coords(to, geom.size);
  const dx = x2 - x1;
  const dy = y2 - y1;
  return dx === 0 || dy === 0 || Math.abs(dx) === Math.abs(dy);
}

export function frameCorners(s: number, geom: BoardGeom): [string, string, string, string] | undefined {
  const c = geom.center;
  const pts: [number, number][] = [
    [c - s, c - s],
    [c + s, c - s],
    [c + s, c + s],
    [c - s, c + s],
  ];
  for (const [x, y] of pts) {
    if (!inBounds(x, y, geom.size)) {
      return undefined;
    }
  }
  return pts.map(([x, y]) => coords2algebraic(x, y, geom.size)) as [string, string, string, string];
}
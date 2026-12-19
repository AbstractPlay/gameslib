import type { playerid } from "./types.js";
import {
  adjacent,
  boardGeom,
  chebyshevFromCenter,
  algebraic2coords,
  ORTH_DIAG,
  outerBandDistance,
} from "./geometry.js";

export function custodialVictims(
  landing: string,
  mover: playerid,
  board: Map<string, playerid>,
  size: number,
): string[] {
  const geom = boardGeom(size);
  const victims: string[] = [];
  const outer = outerBandDistance(geom);
  for (const dir of ORTH_DIAG) {
    const e = adjacent(landing, dir, geom);
    if (e === undefined) {
      continue;
    }
    const owner = board.get(e);
    if (owner === undefined || owner === mover) {
      continue;
    }
    const [ex, ey] = algebraic2coords(e, geom.size);
    if (chebyshevFromCenter(ex, ey, geom) >= outer) {
      continue;
    }
    const f = adjacent(e, dir, geom);
    if (f === undefined) {
      continue;
    }
    if (board.get(f) !== mover) {
      continue;
    }
    victims.push(e);
  }
  return victims.sort((a, b) => a.localeCompare(b));
}

export function applyDefections(
  board: Map<string, playerid>,
  victims: string[],
  mover: playerid,
): void {
  for (const cell of victims) {
    board.set(cell, mover);
  }
}
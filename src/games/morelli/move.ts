import type { playerid } from "./types.js";
import {
  boardGeom,
  cellsBetween,
  chebyshevFromCenter,
  coords2algebraic,
  algebraic2coords,
  isThroneCell,
  sameQueenLine,
} from "./geometry.js";

export function isLegalSlide(
  from: string,
  to: string,
  board: Map<string, playerid>,
  mover: playerid,
  throne: playerid | undefined,
  size: number,
): boolean {
  const geom = boardGeom(size);
  if (board.get(from) !== mover || board.has(to)) {
    return false;
  }
  if (isThroneCell(to, geom)) {
    return false;
  }
  if (!sameQueenLine(from, to, geom)) {
    return false;
  }
  const [fx, fy] = algebraic2coords(from, size);
  const [tx, ty] = algebraic2coords(to, size);
  if (chebyshevFromCenter(tx, ty, geom) >= chebyshevFromCenter(fx, fy, geom)) {
    return false;
  }
  for (const mid of cellsBetween(from, to, geom)) {
    if (board.has(mid)) {
      return false;
    }
    if (isThroneCell(mid, geom) && throne !== undefined) {
      return false;
    }
  }
  return true;
}

export function legalDestinationsFrom(
  from: string,
  board: Map<string, playerid>,
  mover: playerid,
  throne: playerid | undefined,
  size: number,
): string[] {
  const dests: string[] = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const to = coords2algebraic(x, y, size);
      if (to === from) {
        continue;
      }
      if (isLegalSlide(from, to, board, mover, throne, size)) {
        dests.push(to);
      }
    }
  }
  return dests.sort((a, b) => a.localeCompare(b));
}

export function allLegalMoves(
  board: Map<string, playerid>,
  mover: playerid,
  throne: playerid | undefined,
  size: number,
): Array<{ from: string; to: string }> {
  const moves: Array<{ from: string; to: string }> = [];
  for (const [from, owner] of board.entries()) {
    if (owner !== mover) {
      continue;
    }
    if (isThroneCell(from, boardGeom(size))) {
      continue;
    }
    for (const to of legalDestinationsFrom(from, board, mover, throne, size)) {
      moves.push({ from, to });
    }
  }
  return moves.sort((a, b) => `${a.from}-${a.to}`.localeCompare(`${b.from}-${b.to}`));
}

export function hasAnyLegalMove(
  board: Map<string, playerid>,
  mover: playerid,
  throne: playerid | undefined,
  size: number,
): boolean {
  return allLegalMoves(board, mover, throne, size).length > 0;
}
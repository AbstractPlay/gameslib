import type { GameRng } from "../../common/rng.js";
import { GameBase } from "../_base.js";
import type { playerid } from "./types.js";
import { boardGeom, oppositeCell, outerRingCells } from "./geometry.js";
import { piecesPerPlayer } from "./types.js";

/** Pairs of diametrically opposite cells on the outer band. */
export function outerPairs(geom: ReturnType<typeof boardGeom>): [string, string][] {
  const seen = new Set<string>();
  const pairs: [string, string][] = [];
  for (const cell of outerRingCells(geom)) {
    if (seen.has(cell)) {
      continue;
    }
    const opp = oppositeCell(cell, geom);
    seen.add(cell);
    seen.add(opp);
    pairs.push([cell, opp].sort((a, b) => a.localeCompare(b)) as [string, string]);
  }
  return pairs.sort((a, b) => a[0].localeCompare(b[0]));
}

export function buildRandomBoard(size: number, rng?: GameRng): Map<string, playerid> {
  const geom = boardGeom(size);
  const pairs = outerPairs(geom);
  const perPlayer = piecesPerPlayer(size);
  if (pairs.length !== perPlayer) {
    throw new Error(`Expected ${perPlayer} outer pairs, got ${pairs.length}.`);
  }
  const board = new Map<string, playerid>();
  for (const [a, b] of pairs) {
    const blackOnA = rng === undefined ? Math.random() < 0.5 : rng.random() < 0.5;
    if (blackOnA) {
      board.set(a, 1);
      board.set(b, 2);
    } else {
      board.set(a, 2);
      board.set(b, 1);
    }
  }
  return board;
}

/** Serial encode: p1 cells then p2 cells as comma lists (sorted). */
export function serializeStartingPosition(board: Map<string, playerid>): string {
  const p1: string[] = [];
  const p2: string[] = [];
  for (const [cell, owner] of board.entries()) {
    if (owner === 1) {
      p1.push(cell);
    } else {
      p2.push(cell);
    }
  }
  p1.sort((a, b) => a.localeCompare(b));
  p2.sort((a, b) => a.localeCompare(b));
  return `${p1.join(",")};${p2.join(",")}`;
}

export function boardFromStartingPosition(encoded: string, size: number): Map<string, playerid> {
  const [s1, s2] = encoded.split(";");
  const board = new Map<string, playerid>();
  if (s1 !== undefined && s1.length > 0) {
    for (const c of s1.split(",")) {
      board.set(c.toLowerCase(), 1);
    }
  }
  if (s2 !== undefined && s2.length > 0) {
    for (const c of s2.split(",")) {
      board.set(c.toLowerCase(), 2);
    }
  }
  const geom = boardGeom(size);
  const expected = piecesPerPlayer(size) * 2;
  if (board.size !== expected) {
    throw new Error(`Starting position has ${board.size} stones, expected ${expected}.`);
  }
  for (const cell of board.keys()) {
    GameBase.algebraic2coords(cell, size);
  }
  const pairs = outerPairs(geom);
  for (const [a, b] of pairs) {
    const oa = board.get(a);
    const ob = board.get(b);
    if (oa === undefined || ob === undefined || oa === ob) {
      throw new Error(`Invalid diametric pair ${a}/${b}.`);
    }
  }
  return board;
}
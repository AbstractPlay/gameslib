import type { HexTriGraph } from "../../common/graphs/hextri.js";
import { type Board, groupContaining } from "./groups.js";
import { type playerid, isInteriorCell } from "./layout.js";

export type PlacementRejectReason = "occupied" | "edge" | "singleton_touches_enemy";

function singletonTouchesEnemy(
    board: Board,
    graph: HexTriGraph,
    player: playerid,
    cell: string,
): boolean {
    const trial = new Map(board);
    trial.set(cell, player);
    const group = groupContaining(trial, graph, player, cell);
    if (group.length !== 1) {
        return false;
    }
    const opp = (3 - player) as playerid;
    for (const n of graph.neighbours(cell)) {
        if (trial.get(n) === opp) {
            return true;
        }
    }
    return false;
}

export function placementRejectReason(
    board: Board,
    graph: HexTriGraph,
    player: playerid,
    cell: string,
): PlacementRejectReason | undefined {
    if (board.has(cell)) {
        return "occupied";
    }
    if (!isInteriorCell(graph, cell)) {
        return "edge";
    }
    if (singletonTouchesEnemy(board, graph, player, cell)) {
        return "singleton_touches_enemy";
    }
    return undefined;
}

export function isLegalPlacement(board: Board, graph: HexTriGraph, player: playerid, cell: string): boolean {
    return placementRejectReason(board, graph, player, cell) === undefined;
}

export function legalPlacements(board: Board, graph: HexTriGraph, player: playerid): string[] {
    const opp = (3 - player) as playerid;
    let hasOpp = false;
    for (const o of board.values()) {
        if (o === opp) {
            hasOpp = true;
            break;
        }
    }
    if (!hasOpp) {
        const out: string[] = [];
        for (const cell of graph.listCells() as string[]) {
            if (!board.has(cell) && isInteriorCell(graph, cell)) {
                out.push(cell);
            }
        }
        out.sort((a, b) => a.localeCompare(b));
        return out;
    }

    const out: string[] = [];
    for (const cell of graph.listCells() as string[]) {
        if (isLegalPlacement(board, graph, player, cell)) {
            out.push(cell);
        }
    }
    out.sort((a, b) => a.localeCompare(b));
    return out;
}
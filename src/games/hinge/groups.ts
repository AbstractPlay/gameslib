import { connectedComponents } from "graphology-components";
import type { HexTriGraph } from "../../common/graphs/hextri.js";
import type { playerid } from "./layout.js";

export type Board = Map<string, playerid>;

/** BFS groups for one player — one pass, no graphology copy. */
export function buildPlayerGroupByCell(board: Board, graph: HexTriGraph, player: playerid): Map<string, string[]> {
    const byCell = new Map<string, string[]>();
    const visited = new Set<string>();
    for (const [cell, owner] of board) {
        if (owner !== player || visited.has(cell)) {
            continue;
        }
        const group: string[] = [];
        const stack: string[] = [cell];
        while (stack.length > 0) {
            const c = stack.pop()!;
            if (visited.has(c) || board.get(c) !== player) {
                continue;
            }
            visited.add(c);
            group.push(c);
            for (const n of graph.neighbours(c)) {
                if (!visited.has(n)) {
                    stack.push(n);
                }
            }
        }
        group.sort((a, b) => a.localeCompare(b));
        for (const c of group) {
            byCell.set(c, group);
        }
    }
    return byCell;
}

export function bfsPlayerCells(
    board: Board,
    graph: HexTriGraph,
    player: playerid,
    seeds: string[],
): Set<string> {
    const out = new Set<string>();
    const stack = [...seeds];
    while (stack.length > 0) {
        const c = stack.pop()!;
        if (out.has(c) || board.get(c) !== player) {
            continue;
        }
        out.add(c);
        for (const n of graph.neighbours(c)) {
            if (!out.has(n)) {
                stack.push(n);
            }
        }
    }
    return out;
}

/** Whether `cells` (all same player) form one connected component on `board`. */
export function isConnectedCellSet(
    board: Board,
    graph: HexTriGraph,
    player: playerid,
    cells: string[],
): boolean {
    if (cells.length <= 1) {
        return true;
    }
    const allow = new Set(cells);
    const reached = bfsPlayerCells(board, graph, player, [cells[0]!]);
    for (const c of allow) {
        if (!reached.has(c)) {
            return false;
        }
    }
    return true;
}

export function groupRep(cells: Iterable<string>): string {
    let min = "";
    for (const c of cells) {
        if (min === "" || c < min) {
            min = c;
        }
    }
    return min;
}

export function stoneGroups(board: Board, graph: HexTriGraph, player: playerid): string[][] {
    const owned = new Set([...board.entries()].filter(([, o]) => o === player).map(([c]) => c));
    const g = graph.graph.copy();
    for (const node of [...g.nodes()]) {
        if (!owned.has(node)) {
            g.dropNode(node);
        }
    }
    return connectedComponents(g);
}

export function groupContaining(board: Board, graph: HexTriGraph, player: playerid, cell: string): string[] {
    if (board.get(cell) !== player) {
        return [];
    }
    for (const g of stoneGroups(board, graph, player)) {
        if (g.includes(cell)) {
            return g;
        }
    }
    return [];
}

export function isConnected(cells: string[], graph: HexTriGraph): boolean {
    if (cells.length <= 1) {
        return true;
    }
    const allow = new Set(cells);
    const reached = new Set<string>();
    const stack = [cells[0]!];
    while (stack.length > 0) {
        const c = stack.pop()!;
        if (reached.has(c) || !allow.has(c)) {
            continue;
        }
        reached.add(c);
        for (const n of graph.neighbours(c)) {
            if (allow.has(n)) {
                stack.push(n);
            }
        }
    }
    return reached.size === allow.size;
}

/** Enemy groups with a stone adjacent to `cell`. */
export function enemyGroupsTouching(
    board: Board,
    graph: HexTriGraph,
    cell: string,
    player: playerid,
): string[][] {
    const opp = (3 - player) as playerid;
    const touched = new Set<string>();
    for (const n of graph.neighbours(cell)) {
        if (board.get(n) === opp) {
            touched.add(n);
        }
    }
    const groups = stoneGroups(board, graph, opp);
    return groups.filter((g) => g.some((c) => touched.has(c)));
}

/** Flip targets at `cell` using a prebuilt opponent group index (board unchanged for opponent). */
export function enemyFlipRepsAt(
    board: Board,
    graph: HexTriGraph,
    cell: string,
    player: playerid,
    opponentGroupByCell: Map<string, string[]>,
): string[] {
    const opp = (3 - player) as playerid;
    const seen = new Set<string>();
    const reps: string[] = [];
    for (const n of graph.neighbours(cell)) {
        if (board.get(n) !== opp) {
            continue;
        }
        const grp = opponentGroupByCell.get(n);
        if (grp === undefined) {
            continue;
        }
        const rep = groupRep(grp);
        if (seen.has(rep)) {
            continue;
        }
        seen.add(rep);
        reps.push(rep);
    }
    reps.sort((a, b) => a.localeCompare(b));
    return reps;
}

export function flipGroupCells(
    board: Board,
    group: string[],
    player: playerid,
): void {
    for (const c of group) {
        board.set(c, player);
    }
}

export function enemyGroupForTag(
    board: Board,
    graph: HexTriGraph,
    player: playerid,
    xCell: string,
): string[] | undefined {
    const opp = (3 - player) as playerid;
    if (board.get(xCell) !== opp) {
        return undefined;
    }
    return groupContaining(board, graph, opp, xCell);
}
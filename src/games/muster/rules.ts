import type { Direction } from "../../common/index.js";
import { SquareGraph } from "../../common/graphs/square.js";
import type { RowCol } from "@abstractplay/renderer/build/schemas/schema";

export type playerid = 1 | 2;

export const MUSTER_RESERVE_PER_PLAYER = 30;

/** Renderer row/col for blocked cells — 7×7 small board */
export const MUSTER_BLOCKED_7: readonly RowCol[] = [
    { row: 0, col: 0 }, { row: 0, col: 1 }, { row: 0, col: 4 }, { row: 0, col: 5 }, { row: 0, col: 6 },
    { row: 1, col: 0 }, { row: 1, col: 6 },
    { row: 2, col: 0 },
    { row: 4, col: 6 },
    { row: 5, col: 6 }, { row: 5, col: 0 },
    { row: 6, col: 6 }, { row: 6, col: 5 }, { row: 6, col: 2 }, { row: 6, col: 1 }, { row: 6, col: 0 },
] as const;

/** Renderer row/col for blocked cells — 10×10 default board */
export const MUSTER_BLOCKED_10: readonly RowCol[] = [
    { row: 0, col: 0 }, { row: 0, col: 1 }, { row: 0, col: 2 }, { row: 0, col: 5 }, { row: 0, col: 6 },
    { row: 0, col: 7 }, { row: 0, col: 8 }, { row: 0, col: 9 },
    { row: 1, col: 0 }, { row: 1, col: 1 }, { row: 1, col: 7 }, { row: 1, col: 8 }, { row: 1, col: 9 },
    { row: 2, col: 0 }, { row: 2, col: 1 }, { row: 2, col: 9 },
    { row: 3, col: 0 },
    { row: 4, col: 0 },
    { row: 5, col: 9 },
    { row: 6, col: 9 },
    { row: 7, col: 0 }, { row: 7, col: 8 }, { row: 7, col: 9 },
    { row: 8, col: 0 }, { row: 8, col: 1 }, { row: 8, col: 2 }, { row: 8, col: 8 }, { row: 8, col: 9 },
    { row: 9, col: 0 }, { row: 9, col: 1 }, { row: 9, col: 2 }, { row: 9, col: 3 }, { row: 9, col: 4 },
    { row: 9, col: 7 }, { row: 9, col: 8 }, { row: 9, col: 9 },
] as const;

export interface MusterBoardConfig {
    width: number;
    height: number;
    blocked: readonly RowCol[];
}

export function musterBoardConfig(variants: string[]): MusterBoardConfig {
    if (variants.includes("size-7")) {
        return { width: 7, height: 7, blocked: MUSTER_BLOCKED_7 };
    }
    return { width: 10, height: 10, blocked: MUSTER_BLOCKED_10 };
}

function blockedSet(config: MusterBoardConfig): Set<string> {
    return new Set(config.blocked.map(({ row, col }) => `${row},${col}`));
}

export function musterGraph(config: MusterBoardConfig): SquareGraph {
    return new SquareGraph(config.width, config.height);
}

export function musterIsBlocked(config: MusterBoardConfig, row: number, col: number): boolean {
    return blockedSet(config).has(`${row},${col}`);
}

export function musterIsPlayable(config: MusterBoardConfig, graph: SquareGraph, cell: string): boolean {
    try {
        const [col, row] = graph.algebraic2coords(cell);
        return !musterIsBlocked(config, row, col);
    } catch {
        return false;
    }
}

export function musterPlayableCells(config: MusterBoardConfig, graph: SquareGraph): string[] {
    const bs = blockedSet(config);
    const out: string[] = [];
    for (let row = 0; row < config.height; row++) {
        for (let col = 0; col < config.width; col++) {
            if (!bs.has(`${row},${col}`)) {
                out.push(graph.coords2algebraic(col, row));
            }
        }
    }
    return out;
}

const DIRS: Direction[] = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

function neighbours8(graph: SquareGraph, config: MusterBoardConfig, cell: string): string[] {
    return graph.neighbours(cell).filter(c => musterIsPlayable(config, graph, c));
}

/** Muster Up sparse checker setup (formulas from rules diagram). */
export function musterUpInitialBoard(
    config: MusterBoardConfig,
    graph: SquareGraph,
): Map<string, playerid> {
    const board = new Map<string, playerid>();
    const bs = blockedSet(config);
    const small = config.width === 7;

    for (let row = 0; row < config.height; row++) {
        for (let col = 0; col < config.width; col++) {
            if (bs.has(`${row},${col}`)) {
                continue;
            }
            let owner: playerid | undefined;
            if (small) {
                if ((row + col) % 2 !== 0) {
                    continue;
                }
                owner = row % 2 === 0 ? 1 : 2;
            } else {
                if ((row + col) % 2 !== 0) {
                    continue;
                }
                owner = col % 2 === 1 ? 1 : 2;
            }
            board.set(graph.coords2algebraic(col, row), owner);
        }
    }
    return board;
}

export function musterUpInitialReserve(config: MusterBoardConfig, board: Map<string, playerid>): [number, number] {
    let p1 = 0;
    let p2 = 0;
    for (const owner of board.values()) {
        if (owner === 1) {
            p1++;
        } else {
            p2++;
        }
    }
    return [MUSTER_RESERVE_PER_PLAYER - p1, MUSTER_RESERVE_PER_PLAYER - p2];
}

export function musterFriendlyNeighbours(
    board: Map<string, playerid>,
    config: MusterBoardConfig,
    graph: SquareGraph,
    cell: string,
    player: playerid,
): string[] {
    return neighbours8(graph, config, cell).filter(n => board.get(n) === player);
}

export function musterCanPlaceAt(
    board: Map<string, playerid>,
    config: MusterBoardConfig,
    graph: SquareGraph,
    cell: string,
    player: playerid,
): boolean {
    if (!musterIsPlayable(config, graph, cell) || board.has(cell)) {
        return false;
    }
    for (const n of neighbours8(graph, config, cell)) {
        if (board.get(n) === player) {
            return false;
        }
    }
    return true;
}

export function musterPlacementCells(
    board: Map<string, playerid>,
    config: MusterBoardConfig,
    graph: SquareGraph,
    player: playerid,
): string[] {
    return musterPlayableCells(config, graph)
        .filter(c => musterCanPlaceAt(board, config, graph, c, player))
        .sort((a, b) => a.localeCompare(b));
}

export function musterHasLegalPlacement(
    board: Map<string, playerid>,
    reserve: [number, number],
    config: MusterBoardConfig,
    graph: SquareGraph,
    player: playerid,
): boolean {
    if (reserve[player - 1] <= 0) {
        return false;
    }
    return musterPlacementCells(board, config, graph, player).length > 0;
}

export function musterPieceGroups(
    board: Map<string, playerid>,
    config: MusterBoardConfig,
    graph: SquareGraph,
    player: playerid,
): string[][] {
    const cells = [...board.entries()].filter(([, o]) => o === player).map(([c]) => c);
    const seen = new Set<string>();
    const groups: string[][] = [];
    for (const start of cells) {
        if (seen.has(start)) {
            continue;
        }
        const group: string[] = [];
        const todo = [start];
        while (todo.length > 0) {
            const cur = todo.pop()!;
            if (seen.has(cur)) {
                continue;
            }
            seen.add(cur);
            group.push(cur);
            for (const n of neighbours8(graph, config, cur)) {
                if (board.get(n) === player && !seen.has(n)) {
                    todo.push(n);
                }
            }
        }
        groups.push(group.sort((a, b) => a.localeCompare(b)));
    }
    return groups;
}

/** Empty-cell 8-adjacency from cells adjacent to group A reaches a cell adjacent to group B. */
function groupsLinkedByEmpty(
    board: Map<string, playerid>,
    config: MusterBoardConfig,
    graph: SquareGraph,
    groupA: string[],
    groupB: string[],
): boolean {
    const adjTo = (pieces: string[]): Set<string> => {
        const s = new Set<string>();
        for (const p of pieces) {
            for (const n of neighbours8(graph, config, p)) {
                if (!board.has(n)) {
                    s.add(n);
                }
            }
        }
        return s;
    };
    const target = adjTo(groupB);
    if (target.size === 0) {
        return false;
    }
    const seeds = adjTo(groupA);
    const seen = new Set<string>();
    const queue = [...seeds];
    for (const c of queue) {
        seen.add(c);
    }
    while (queue.length > 0) {
        const cur = queue.shift()!;
        if (target.has(cur)) {
            return true;
        }
        for (const n of neighbours8(graph, config, cur)) {
            if (!board.has(n) && !seen.has(n)) {
                seen.add(n);
                queue.push(n);
            }
        }
    }
    return false;
}

/** True if opponent has multiple on-board groups not all pairwise connectable via empty paths. */
export function musterOpponentTrapped(
    board: Map<string, playerid>,
    config: MusterBoardConfig,
    graph: SquareGraph,
    opponent: playerid,
): boolean {
    const groups = musterPieceGroups(board, config, graph, opponent);
    if (groups.length <= 1) {
        return false;
    }
    const parent = groups.map((_, i) => i);
    const find = (i: number): number => {
        while (parent[i] !== i) {
            parent[i] = parent[parent[i]!]!;
            i = parent[i]!;
        }
        return i;
    };
    const unite = (a: number, b: number): void => {
        const ra = find(a);
        const rb = find(b);
        if (ra !== rb) {
            parent[rb] = ra;
        }
    };
    for (let i = 0; i < groups.length; i++) {
        for (let j = i + 1; j < groups.length; j++) {
            if (groupsLinkedByEmpty(board, config, graph, groups[i]!, groups[j]!)) {
                unite(i, j);
            }
        }
    }
    const roots = new Set(groups.map((_, i) => find(i)));
    return roots.size > 1;
}

export function musterPlayerUnified(
    board: Map<string, playerid>,
    config: MusterBoardConfig,
    graph: SquareGraph,
    player: playerid,
): boolean {
    return musterPieceGroups(board, config, graph, player).length <= 1;
}

export function musterUnifyWin(
    board: Map<string, playerid>,
    reserve: [number, number],
    config: MusterBoardConfig,
    graph: SquareGraph,
    player: playerid,
): boolean {
    const onBoard = [...board.values()].filter(o => o === player).length;
    if (onBoard === 0) {
        return false;
    }
    if (!musterPlayerUnified(board, config, graph, player)) {
        return false;
    }
    return !musterHasLegalPlacement(board, reserve, config, graph, player);
}

export function musterStepDestinations(
    board: Map<string, playerid>,
    config: MusterBoardConfig,
    graph: SquareGraph,
    from: string,
): string[] {
    if (!board.has(from)) {
        return [];
    }
    return neighbours8(graph, config, from).filter(c => !board.has(c)).sort((a, b) => a.localeCompare(b));
}

export function musterJumpDestinations(
    board: Map<string, playerid>,
    config: MusterBoardConfig,
    graph: SquareGraph,
    from: string,
): string[] {
    const [x0, y0] = graph.algebraic2coords(from);
    const dests: string[] = [];
    for (const dir of DIRS) {
        let occupied = 0;
        let x = x0;
        let y = y0;
        for (;;) {
            const next = graph.move(x, y, dir);
            if (next === undefined) {
                break;
            }
            [x, y] = next;
            const cell = graph.coords2algebraic(x, y);
            if (!musterIsPlayable(config, graph, cell)) {
                break;
            }
            if (board.has(cell)) {
                occupied++;
                continue;
            }
            if (occupied >= 1) {
                dests.push(cell);
            }
            break;
        }
    }
    dests.sort((a, b) => a.localeCompare(b));
    return [...new Set(dests)];
}

export function musterMoveDestinations(
    board: Map<string, playerid>,
    config: MusterBoardConfig,
    graph: SquareGraph,
    from: string,
    musterUp: boolean,
): string[] {
    const steps = musterStepDestinations(board, config, graph, from);
    if (!musterUp) {
        return steps;
    }
    const jumps = musterJumpDestinations(board, config, graph, from);
    const merged = new Set([...steps, ...jumps]);
    return [...merged].sort((a, b) => a.localeCompare(b));
}
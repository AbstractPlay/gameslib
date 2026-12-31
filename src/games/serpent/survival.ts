import type { HexTriGraph } from "../../common/graphs/hextri.js";
import { enumerateGroups, isValidSerpentCells } from "./groups.js";
import type { playerid } from "./layout.js";
import type { Board, SerpentGroup } from "./types.js";

function mergedValidIfFilled(
    board: Board,
    graph: HexTriGraph,
    player: playerid,
    pathEmpties: string[],
): boolean {
    const trial = new Map(board);
    for (const c of pathEmpties) {
        if (trial.has(c)) {
            return false;
        }
        trial.set(c, player);
    }
    const seen = new Set<string>();
    for (const [cell, owner] of trial.entries()) {
        if (owner !== player || seen.has(cell)) {
            continue;
        }
        const comp = new Set<string>();
        const q = [cell];
        while (q.length > 0) {
            const x = q.pop()!;
            if (seen.has(x) || trial.get(x) !== player) {
                continue;
            }
            seen.add(x);
            comp.add(x);
            for (const n of graph.neighbours(x)) {
                if (trial.get(n) === player) {
                    q.push(n);
                }
            }
        }
        if (comp.size > 1 || pathEmpties.some(e => comp.has(e))) {
            if (!isValidSerpentCells(graph, comp)) {
                return false;
            }
        }
    }
    return true;
}

/** Empty-cell paths connecting `fromEnd` to a cell adjacent to `toEnd` (inclusive endpoints in returned chain for UI). */
export function survivalPathsBetweenEnds(
    board: Board,
    graph: HexTriGraph,
    player: playerid,
    fromEnd: string,
    toEnd: string,
    maxPaths = 32,
): string[][] {
    if (fromEnd === toEnd) {
        return [];
    }
    const results: string[][] = [];
    const startKey = (p: string[]) => p.join(",");
    const seenPaths = new Set<string>();

    type Node = { cell: string; path: string[] };
    const queue: Node[] = [{ cell: fromEnd, path: [fromEnd] }];
    const visited = new Map<string, number>();
    visited.set(fromEnd, 0);
    let minLen: number | undefined;

    while (queue.length > 0 && results.length < maxPaths) {
        const { cell, path } = queue.shift()!;
        const depth = path.length - 1;
        if (minLen !== undefined && depth > minLen) {
            continue;
        }
        if (cell !== fromEnd && graph.neighbours(cell).includes(toEnd)) {
            const empties = path.slice(1);
            if (mergedValidIfFilled(board, graph, player, empties)) {
                const full = [...path, toEnd];
                const key = startKey(full);
                if (!seenPaths.has(key)) {
                    seenPaths.add(key);
                    if (minLen === undefined || empties.length === minLen) {
                        minLen = empties.length;
                        results.push(full);
                    } else if (empties.length < minLen) {
                        results.length = 0;
                        minLen = empties.length;
                        results.push(full);
                    }
                }
            }
        }
        for (const n of graph.neighbours(cell)) {
            if (board.has(n)) {
                continue;
            }
            if (path.includes(n)) {
                continue;
            }
            const nextPath = [...path, n];
            const d = nextPath.length - 1;
            if (minLen !== undefined && d > minLen) {
                continue;
            }
            const prev = visited.get(n);
            if (prev !== undefined && prev < d) {
                continue;
            }
            visited.set(n, d);
            queue.push({ cell: n, path: nextPath });
        }
    }

    if (minLen === undefined) {
        return [];
    }
    return results.filter(p => p.length - 2 === minLen);
}

export function shortestHeadPathLength(
    board: Board,
    graph: HexTriGraph,
    player: playerid,
    splitSeat: boolean,
    groupCells: Set<string>,
    head: string,
    playerGroups?: ReturnType<typeof enumerateGroups>,
): number {
    if (!splitSeat) {
        return 0;
    }
    const groups = playerGroups ?? enumerateGroups(board, graph, player);
    const mine = groups.find(g => g.cells.size === groupCells.size && [...g.cells].every(c => groupCells.has(c)));
    if (mine === undefined) {
        return Infinity;
    }
    const others = groups.filter(
        other =>
            !(
                other.cells.size === mine.cells.size &&
                [...other.cells].every(c => mine.cells.has(c))
            ),
    );
    if (others.length === 0) {
        return 0;
    }
    let best = Infinity;
    for (const other of others) {
        for (const end of [other.head, other.tail]) {
            const paths = survivalPathsBetweenEnds(board, graph, player, head, end, 1);
            if (paths.length > 0) {
                const len = paths[0]!.length - 2;
                best = Math.min(best, len);
            }
        }
    }
    return best;
}

function survivalPathExists(
    board: Board,
    graph: HexTriGraph,
    player: playerid,
    from: string,
    to: string,
    cache: Map<string, boolean>,
): boolean {
    const key = `${from}\0${to}`;
    const hit = cache.get(key);
    if (hit !== undefined) {
        return hit;
    }
    const ok = survivalPathsBetweenEnds(board, graph, player, from, to, 1).length > 0;
    cache.set(key, ok);
    return ok;
}

export function groupIsAlive(
    board: Board,
    graph: HexTriGraph,
    player: playerid,
    splitSeat: boolean,
    group: { cells: Set<string>; head: string; tail: string; id?: string },
    playerGroups?: ReturnType<typeof enumerateGroups>,
    pathCache?: Map<string, boolean>,
): boolean {
    if (!splitSeat) {
        return true;
    }
    const cache = pathCache ?? new Map<string, boolean>();
    const groups = playerGroups ?? enumerateGroups(board, graph, player);
    for (const other of groups) {
        if (group.id !== undefined && other.id === group.id) {
            continue;
        }
        if ([...group.cells].every(c => other.cells.has(c)) && other.cells.size === group.cells.size) {
            continue;
        }
        for (const from of [group.head, group.tail]) {
            for (const end of [other.head, other.tail]) {
                if (survivalPathExists(board, graph, player, from, end, cache)) {
                    return true;
                }
            }
        }
    }
    return false;
}

export function survivalPathMarkersForGroup(
    board: Board,
    graph: HexTriGraph,
    player: playerid,
    sourceHead: string,
    groupCells: Set<string>,
    playerGroups?: SerpentGroup[],
): string[][] {
    if (!groupCells.has(sourceHead)) {
        return [];
    }
    const groups = playerGroups ?? enumerateGroups(board, graph, player);
    const source = groups.find(
        g => g.cells.size === groupCells.size && [...groupCells].every(c => g.cells.has(c)),
    );
    if (source === undefined) {
        return [];
    }
    let minEmpty: number | undefined;
    const candidates: string[][] = [];
    const seen = new Set<string>();
    for (const other of groups) {
        if (other.id === source.id) {
            continue;
        }
        for (const end of [other.head, other.tail]) {
            const paths = survivalPathsBetweenEnds(board, graph, player, sourceHead, end, 32);
            for (const p of paths) {
                const empty = p.length - 2;
                if (minEmpty === undefined || empty < minEmpty) {
                    minEmpty = empty;
                    candidates.length = 0;
                    seen.clear();
                }
                if (minEmpty !== undefined && empty === minEmpty) {
                    const key = p.join(",");
                    if (!seen.has(key)) {
                        seen.add(key);
                        candidates.push(p);
                    }
                }
            }
        }
    }
    return candidates;
}

export function eggStepDestinations(
    board: Board,
    graph: HexTriGraph,
    player: playerid,
    eggCell: string,
): string[] {
    const groups = enumerateGroups(board, graph, player);
    const g = groups.find(x => x.cells.has(eggCell));
    if (g === undefined || g.length !== 1) {
        return [];
    }
    const dests = new Set<string>();
    for (const other of groups) {
        if (other.id === g.id) {
            continue;
        }
        for (const end of [other.head, other.tail]) {
            for (const path of survivalPathsBetweenEnds(board, graph, player, eggCell, end, 8)) {
                if (path.length >= 2) {
                    const step = path[1]!;
                    if (!board.has(step)) {
                        dests.add(step);
                    }
                }
            }
        }
    }
    return [...dests].sort((a, b) => a.localeCompare(b));
}
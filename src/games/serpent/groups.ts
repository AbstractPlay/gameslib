import type { HexTriGraph } from "../../common/graphs/hextri.js";
import type { playerid } from "./layout.js";
import type { Board, SerpentGroup } from "./types.js";

/** Serpent topology on `cells` (single player, connected). */
export function isValidSerpentCells(graph: HexTriGraph, cells: Set<string>): boolean {
    if (cells.size === 0) {
        return false;
    }
    for (const cell of cells) {
        const neigh = [...cells].filter(c => graph.neighbours(cell).includes(c));
        if (neigh.length > 2) {
            return false;
        }
        if (neigh.length === 2) {
            const [a, b] = neigh;
            if (graph.neighbours(a).includes(b!)) {
                return false;
            }
        }
    }
    return true;
}

function walkTailToHead(graph: HexTriGraph, cells: Set<string>, tail: string, head: string): string[] {
    const path: string[] = [tail];
    let cur = tail;
    const target = head;
    while (cur !== target) {
        const next = [...cells].filter(c => c !== cur && graph.neighbours(cur).includes(c) && !path.includes(c));
        if (next.length !== 1) {
            break;
        }
        cur = next[0]!;
        path.push(cur);
    }
    if (path[path.length - 1] !== target) {
        return [...cells].sort((a, b) => a.localeCompare(b));
    }
    return path;
}

function groupEnds(graph: HexTriGraph, cells: Set<string>): string[] {
    if (cells.size === 1) {
        return [...cells];
    }
    const ends: string[] = [];
    for (const cell of cells) {
        const deg = [...cells].filter(c => c !== cell && graph.neighbours(cell).includes(c)).length;
        if (deg <= 1) {
            ends.push(cell);
        }
    }
    return ends.length > 0 ? ends : [...cells];
}

let groupIdSeq = 0;

export function enumerateGroups(
    board: Board,
    graph: HexTriGraph,
    player?: playerid,
    headPreference?: (ends: string[], cells: Set<string>, owner: playerid) => string,
): SerpentGroup[] {
    const seen = new Set<string>();
    const groups: SerpentGroup[] = [];
    for (const [cell, owner] of board.entries()) {
        if (player !== undefined && owner !== player) {
            continue;
        }
        if (seen.has(cell)) {
            continue;
        }
        const cells = new Set<string>();
        const queue = [cell];
        while (queue.length > 0) {
            const c = queue.pop()!;
            if (seen.has(c)) {
                continue;
            }
            if (board.get(c) !== owner) {
                continue;
            }
            seen.add(c);
            cells.add(c);
            for (const n of graph.neighbours(c)) {
                if (board.get(n) === owner) {
                    queue.push(n);
                }
            }
        }
        if (!isValidSerpentCells(graph, cells)) {
            continue;
        }
        const ends = groupEnds(graph, cells);
        let head: string;
        let tail: string;
        if (ends.length === 1) {
            head = ends[0]!;
            tail = head;
        } else if (headPreference !== undefined && ends.length >= 2) {
            head = headPreference(ends, cells, owner);
            tail = ends.find(e => e !== head) ?? ends[0]!;
        } else {
            head = ends[0]!;
            tail = ends[1] ?? ends[0]!;
        }
        const ordered = cells.size <= 1 ? [head] : walkTailToHead(graph, cells, tail, head);
        if (ordered[0] !== tail) {
            tail = ordered[0]!;
            head = ordered[ordered.length - 1]!;
        }
        groupIdSeq += 1;
        groups.push({
            id: `g${groupIdSeq}`,
            player: owner,
            cells,
            ordered,
            tail,
            head,
            length: cells.size,
        });
    }
    return groups;
}

export function groupContaining(groups: SerpentGroup[], cell: string): SerpentGroup | undefined {
    return groups.find(g => g.cells.has(cell));
}

export function canonicalTail(groups: SerpentGroup[], cell: string): string | undefined {
    const g = groupContaining(groups, cell);
    return g?.tail;
}
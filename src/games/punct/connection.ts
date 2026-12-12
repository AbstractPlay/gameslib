import type { PunctGraph } from "./graph.js";
import { PUNCT_SIDE_PAIRS } from "./graph.js";
import type { StackModel } from "./stacks.js";
import type { playerid } from "./types.js";

function neighboursOfColour(
    graph: PunctGraph,
    visible: Map<string, { owner: playerid }>,
    owner: playerid,
): Map<string, Set<string>> {
    const adj = new Map<string, Set<string>>();
    for (const cell of visible.keys()) {
        const dot = visible.get(cell);
        if (dot === undefined || dot.owner !== owner) {
            continue;
        }
        const nbs = new Set<string>();
        for (const nb of graph.neighbours(cell)) {
            const top = visible.get(nb);
            if (top !== undefined && top.owner === owner) {
                nbs.add(nb);
            }
        }
        adj.set(cell, nbs);
    }
    return adj;
}

function reachesSide(
    graph: PunctGraph,
    start: string,
    adj: Map<string, Set<string>>,
    side: Set<string>,
): boolean {
    const seen = new Set<string>();
    const queue = [start];
    while (queue.length > 0) {
        const c = queue.shift()!;
        if (side.has(c)) {
            return true;
        }
        if (seen.has(c)) {
            continue;
        }
        seen.add(c);
        for (const nb of adj.get(c) ?? []) {
            if (!seen.has(nb)) {
                queue.push(nb);
            }
        }
    }
    return false;
}

/** Returns winning player if either has connected opposing sides. */
export function connectionWinner(
    graph: PunctGraph,
    stacks: StackModel,
): playerid[] {
    const visibleRaw = stacks.visibleDots();
    const visible = new Map<string, { owner: playerid }>();
    for (const [cell, dot] of visibleRaw) {
        visible.set(cell, { owner: dot.owner });
    }
    const winners: playerid[] = [];
    for (const player of [1, 2] as const) {
        const adj = neighboursOfColour(graph, visible, player);
        if (adj.size === 0) {
            continue;
        }
        for (const [sideA, sideB] of PUNCT_SIDE_PAIRS) {
            const setA = graph.sideCells(sideA);
            const setB = graph.sideCells(sideB);
            const starts = [...adj.keys()].filter((c) => setA.has(c));
            for (const start of starts) {
                if (reachesSide(graph, start, adj, setB)) {
                    winners.push(player);
                    break;
                }
            }
            if (winners.includes(player)) {
                break;
            }
        }
    }
    return winners;
}
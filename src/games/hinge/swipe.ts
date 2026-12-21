import type { HexDir } from "../../common/graphs/hextri.js";
import type { HexTriGraph } from "../../common/graphs/hextri.js";
import {
    type Board,
    buildPlayerGroupByCell,
    bfsPlayerCells,
    enemyFlipRepsAt,
    isConnected,
    isConnectedCellSet,
} from "./groups.js";
import { type playerid, isInteriorCell } from "./layout.js";

export type RingDir = "cw" | "ccw";

const RING_ORDER: HexDir[] = ["NW", "NE", "E", "SE", "SW", "W"];

export function ringNeighbors(graph: HexTriGraph, pivot: string): string[] {
    const [x, y] = graph.algebraic2coords(pivot);
    const out: string[] = [];
    for (const dir of RING_ORDER) {
        const next = graph.move(x, y, dir);
        if (next !== undefined) {
            out.push(graph.coords2algebraic(...next));
        }
    }
    return out;
}

export function ringStep(
    graph: HexTriGraph,
    pivot: string,
    fromCell: string,
    dir: RingDir,
): string | undefined {
    const ring = cachedRing(graph, pivot);
    const i = ring.indexOf(fromCell);
    if (i < 0) {
        return undefined;
    }
    const j = dir === "cw" ? (i + 1) % ring.length : (i - 1 + ring.length) % ring.length;
    return ring[j];
}

function adjacentToStartGroup(
    board: Board,
    graph: HexTriGraph,
    player: playerid,
    to: string,
    startWithoutFrom: string[],
): boolean {
    const roots = startWithoutFrom.filter((c) => board.get(c) === player);
    if (roots.length === 0) {
        return graph.neighbours(to).some((n) => board.get(n) === player);
    }
    const comp = bfsPlayerCells(board, graph, player, roots);
    return graph.neighbours(to).some((n) => comp.has(n));
}

type GroupIndex = Map<string, string[]>;

function isValidFinal(
    board: Board,
    graph: HexTriGraph,
    player: playerid,
    to: string,
    startWithoutFrom: string[],
    opponentGroupByCell: GroupIndex,
): boolean {
    const occupant = board.get(to);
    if (occupant !== undefined && occupant !== player) {
        return false;
    }
    if (!isInteriorCell(graph, to)) {
        return false;
    }
    if (enemyFlipRepsAt(board, graph, to, player, opponentGroupByCell).length === 0) {
        return false;
    }
    return adjacentToStartGroup(board, graph, player, to, startWithoutFrom);
}

function liftingWouldSplit(board: Board, graph: HexTriGraph, player: playerid, pos: string): boolean {
    if (board.get(pos) !== player) {
        return false;
    }
    const comp = bfsPlayerCells(board, graph, player, [pos]);
    if (comp.size <= 1) {
        return false;
    }
    board.delete(pos);
    const rest = [...comp].filter((c) => c !== pos);
    const connected = isConnectedCellSet(board, graph, player, rest);
    board.set(pos, player);
    return !connected;
}

function applyStepInPlace(
    board: Board,
    pos: string,
    moverOnBoard: boolean,
    next: string,
    player: playerid,
): { pos: string; moverOnBoard: boolean } | "enemy" {
    const opp = (3 - player) as playerid;
    if (board.get(next) === opp) {
        return "enemy";
    }
    let onBoard = moverOnBoard;
    if (onBoard && pos !== next) {
        if (board.get(pos) === player) {
            board.delete(pos);
        }
        onBoard = false;
    }
    if (!board.has(next)) {
        board.set(next, player);
        onBoard = true;
    }
    return { pos: next, moverOnBoard: onBoard };
}

export type SwipeOutcome = {
    from: string;
    to: string;
    flipReps: string[];
    /** Cells along the orbit, starting at `from` and ending at `to`. */
    path: string[];
};

function trySwipe(
    board: Board,
    graph: HexTriGraph,
    player: playerid,
    from: string,
    pivot: string,
    dir1: RingDir,
    dir2: RingDir | undefined,
    friendlyGroupByCell: GroupIndex,
    opponentGroupByCell: GroupIndex,
): SwipeOutcome | undefined {
    if (board.get(from) !== player || board.get(pivot) !== player) {
        return undefined;
    }
    if (!graph.neighbours(from).includes(pivot)) {
        return undefined;
    }

    const startGroup = friendlyGroupByCell.get(from);
    if (startGroup === undefined) {
        return undefined;
    }
    const startWithoutFrom = startGroup.filter((c) => c !== from);

    const work = new Map(board);
    work.delete(from);

    const step1Cell = ringStep(graph, pivot, from, dir1);
    if (step1Cell === undefined) {
        return undefined;
    }

    let step = applyStepInPlace(work, from, false, step1Cell, player);
    if (step === "enemy") {
        return undefined;
    }

    if (isValidFinal(work, graph, player, step1Cell, startWithoutFrom, opponentGroupByCell)) {
        const reps = enemyFlipRepsAt(work, graph, step1Cell, player, opponentGroupByCell);
        return {
            from,
            to: step1Cell,
            flipReps: [...new Set(reps)].sort((a, b) => a.localeCompare(b)),
            path: [from, step1Cell],
        };
    }

    if (dir2 === undefined) {
        return undefined;
    }

    if (step.moverOnBoard && liftingWouldSplit(work, graph, player, step.pos)) {
        return undefined;
    }

    const step2Cell = ringStep(graph, pivot, step.pos, dir2);
    if (step2Cell === undefined) {
        return undefined;
    }

    if (work.get(step2Cell) === ((3 - player) as playerid)) {
        return undefined;
    }

    step = applyStepInPlace(work, step.pos, step.moverOnBoard, step2Cell, player);
    if (step === "enemy") {
        return undefined;
    }

    if (step.moverOnBoard && liftingWouldSplit(work, graph, player, step.pos)) {
        return undefined;
    }

    if (!isValidFinal(work, graph, player, step2Cell, startWithoutFrom, opponentGroupByCell)) {
        return undefined;
    }

    const reps = enemyFlipRepsAt(work, graph, step2Cell, player, opponentGroupByCell);
    return {
        from,
        to: step2Cell,
        flipReps: [...new Set(reps)].sort((a, b) => a.localeCompare(b)),
        path: [from, step1Cell, step2Cell],
    };
}

const DIR_PAIRS: Array<[RingDir, RingDir | undefined]> = [
    ["cw", undefined],
    ["ccw", undefined],
    ["cw", "cw"],
    ["ccw", "ccw"],
    ["cw", "ccw"],
    ["ccw", "cw"],
];

const ringCache = new WeakMap<HexTriGraph, Map<string, string[]>>();

function cachedRing(graph: HexTriGraph, pivot: string): string[] {
    let byPivot = ringCache.get(graph);
    if (byPivot === undefined) {
        byPivot = new Map();
        ringCache.set(graph, byPivot);
    }
    let ring = byPivot.get(pivot);
    if (ring === undefined) {
        ring = ringNeighbors(graph, pivot);
        byPivot.set(pivot, ring);
    }
    return ring;
}

function collectSwipes(
    board: Board,
    graph: HexTriGraph,
    player: playerid,
    fromFilter: string | undefined,
    friendlyGroupByCell: GroupIndex,
    opponentGroupByCell: GroupIndex,
): SwipeOutcome[] {
    const outcomes: SwipeOutcome[] = [];
    const seen = new Set<string>();

    const canLiftFrom = new Map<string, boolean>();

    for (const [from, owner] of board) {
        if (owner !== player) {
            continue;
        }
        if (fromFilter !== undefined && from !== fromFilter) {
            continue;
        }
        let liftOk = canLiftFrom.get(from);
        if (liftOk === undefined) {
            const group = friendlyGroupByCell.get(from);
            const withoutFrom = group === undefined ? [] : group.filter((c) => c !== from);
            liftOk = withoutFrom.length === 0 || isConnected(withoutFrom, graph);
            canLiftFrom.set(from, liftOk);
        }
        if (!liftOk) {
            continue;
        }
        for (const pivot of graph.neighbours(from)) {
            if (board.get(pivot) !== player) {
                continue;
            }
            void cachedRing(graph, pivot);
            for (const [dir1, dir2] of DIR_PAIRS) {
                const o = trySwipe(
                    board,
                    graph,
                    player,
                    from,
                    pivot,
                    dir1,
                    dir2,
                    friendlyGroupByCell,
                    opponentGroupByCell,
                );
                if (o === undefined) {
                    continue;
                }
                for (const rep of o.flipReps) {
                    const key = `${o.from}-${o.to}(x${rep})`;
                    if (!seen.has(key)) {
                        seen.add(key);
                        outcomes.push({
                            from: o.from,
                            to: o.to,
                            flipReps: [rep],
                            path: o.path,
                        });
                    }
                }
            }
        }
    }

    outcomes.sort((a, b) => {
        const ka = `${a.from}-${a.to}(x${a.flipReps[0]})`;
        const kb = `${b.from}-${b.to}(x${b.flipReps[0]})`;
        return ka.localeCompare(kb);
    });
    return outcomes;
}

export function enumerateSwipes(board: Board, graph: HexTriGraph, player: playerid): SwipeOutcome[] {
    const friendlyGroupByCell = buildPlayerGroupByCell(board, graph, player);
    const opponentGroupByCell = buildPlayerGroupByCell(board, graph, (3 - player) as playerid);
    return collectSwipes(board, graph, player, undefined, friendlyGroupByCell, opponentGroupByCell);
}

function enumerateSwipesFrom(
    board: Board,
    graph: HexTriGraph,
    player: playerid,
    from: string,
): SwipeOutcome[] {
    const friendlyGroupByCell = buildPlayerGroupByCell(board, graph, player);
    const opponentGroupByCell = buildPlayerGroupByCell(board, graph, (3 - player) as playerid);
    return collectSwipes(board, graph, player, from, friendlyGroupByCell, opponentGroupByCell);
}

export function swipeOutcomesFor(
    board: Board,
    graph: HexTriGraph,
    player: playerid,
    from: string,
    to: string,
): string[] {
    const reps = new Set<string>();
    for (const o of enumerateSwipesFrom(board, graph, player, from)) {
        if (o.to === to) {
            reps.add(o.flipReps[0]!);
        }
    }
    return [...reps].sort((a, b) => a.localeCompare(b));
}

export function swipeDisplayPath(
    board: Board,
    graph: HexTriGraph,
    player: playerid,
    from: string,
    to: string,
    flipRep: string,
): string[] | undefined {
    for (const o of enumerateSwipesFrom(board, graph, player, from)) {
        if (o.to === to && o.flipReps.includes(flipRep)) {
            return o.path;
        }
    }
    return undefined;
}

export function legalSwipeDestinations(
    board: Board,
    graph: HexTriGraph,
    player: playerid,
    from: string,
): string[] {
    const dests = new Set<string>();
    for (const o of enumerateSwipesFrom(board, graph, player, from)) {
        dests.add(o.to);
    }
    return [...dests].sort((a, b) => a.localeCompare(b));
}
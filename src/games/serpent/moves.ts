import type { HexTriGraph } from "../../common/graphs/hextri.js";
import { canonicalTail, enumerateGroups, groupContaining, isValidSerpentCells } from "./groups.js";
import type { playerid } from "./layout.js";
import { resolveRemovals } from "./resolve.js";
import { eggStepDestinations, shortestHeadPathLength } from "./survival.js";
import type { Board, SerpentGroup } from "./types.js";

function adjacentOwn(board: Board, graph: HexTriGraph, cell: string, player: playerid): boolean {
    return graph.neighbours(cell).some(n => board.get(n) === player);
}

export function applyTailDrag(board: Board, group: SerpentGroup, newHead: string, player: playerid): Board {
    const next = new Map(board);
    const { ordered } = group;
    if (ordered.length === 1) {
        next.delete(ordered[0]!);
        next.set(newHead, player);
        return next;
    }
    const newOrdered = [...ordered.slice(1), newHead];
    for (const c of ordered) {
        next.delete(c);
    }
    for (const c of newOrdered) {
        next.set(c, player);
    }
    return next;
}

function isLegalSlideDest(
    board: Board,
    graph: HexTriGraph,
    group: SerpentGroup,
    newHead: string,
): boolean {
    if (board.has(newHead)) {
        return false;
    }
    const { tail, head, ordered } = group;
    if (ordered.length === 1) {
        return eggStepDestinations(board, graph, group.player, tail).includes(newHead);
    }
    if (!graph.neighbours(head).includes(newHead)) {
        return false;
    }
    if (graph.neighbours(tail).includes(newHead)) {
        return false;
    }
    const trial = applyTailDrag(board, group, newHead, group.player);
    const newCells = new Set<string>();
    for (const [c, o] of trial.entries()) {
        if (o === group.player) {
            newCells.add(c);
        }
    }
    return isValidSerpentCells(graph, newCells);
}

export function legalNewHeadsForGroup(
    board: Board,
    graph: HexTriGraph,
    g: SerpentGroup,
): string[] {
    if (g.length === 1) {
        const dests = eggStepDestinations(board, graph, g.player, g.head);
        return dests.sort((a, b) => a.localeCompare(b));
    }
    const dests: string[] = [];
    for (const n of graph.neighbours(g.head)) {
        if (isLegalSlideDest(board, graph, g, n)) {
            dests.push(n);
        }
    }
    return dests.sort((a, b) => a.localeCompare(b));
}

export function legalNewHeads(
    board: Board,
    graph: HexTriGraph,
    player: playerid,
    tail: string,
    splitSeat?: [boolean, boolean],
): string[] {
    const groups =
        splitSeat !== undefined
            ? groupsWithHeadPreference(board, graph, player, splitSeat)
            : enumerateGroups(board, graph, player);
    const g = groups.find(x => x.tail === tail);
    if (g === undefined || g.player !== player) {
        return [];
    }
    return legalNewHeadsForGroup(board, graph, g);
}

export function headPathDecreases(
    board: Board,
    graph: HexTriGraph,
    player: playerid,
    splitSeat: [boolean, boolean],
    group: SerpentGroup,
    newHead: string,
    slideCtx?: { beforeLen?: number; playerGroups?: SerpentGroup[] },
): boolean {
    const playerSplit = splitSeat[player - 1] ?? false;
    if (!playerSplit) {
        return true;
    }
    const before =
        slideCtx?.beforeLen ??
        shortestHeadPathLength(
            board,
            graph,
            player,
            playerSplit,
            group.cells,
            group.head,
            slideCtx?.playerGroups,
        );
    const afterBoard = applyTailDrag(board, group, newHead, player);
    const afterGroups = groupsWithHeadPreference(afterBoard, graph, player, splitSeat);
    const merged = afterGroups.find(ag => ag.cells.has(newHead));
    if (merged === undefined) {
        return false;
    }
    if (merged.cells.size > group.cells.size) {
        return true;
    }
    const after = shortestHeadPathLength(
        afterBoard,
        graph,
        player,
        playerSplit,
        merged.cells,
        newHead,
        afterGroups,
    );
    return after < before;
}

export function isLegalPlacement(board: Board, graph: HexTriGraph, player: playerid, cell: string): boolean {
    try {
        graph.algebraic2coords(cell);
    } catch {
        return false;
    }
    if (board.has(cell)) {
        return false;
    }
    if (adjacentOwn(board, graph, cell, player)) {
        return false;
    }
    const trial = new Map(board);
    trial.set(cell, player);
    const comp = new Set<string>([cell]);
    for (const n of graph.neighbours(cell)) {
        if (trial.get(n) === player) {
            return false;
        }
    }
    return isValidSerpentCells(graph, comp);
}

export function boardSuperkoKey(board: Board): string {
    if (board.size === 0) {
        return "";
    }
    const parts = new Array<string>(board.size);
    let i = 0;
    for (const [c, p] of board) {
        parts[i++] = `${c}:${p}`;
    }
    parts.sort();
    return parts.join(",");
}

function boardKey(board: Board): string {
    return boardSuperkoKey(board);
}

export type SerpentStackSnap = ReadonlyArray<{
    readonly board: Board;
    readonly currplayer: playerid;
    readonly _superkoKey?: string;
}>;

export function opponentBoardKeysAfterTheirTurn(
    currplayer: playerid,
    stackBoards: SerpentStackSnap,
): Set<string> {
    const opponent: playerid = currplayer === 1 ? 2 : 1;
    const keys = new Set<string>();
    for (const s of stackBoards) {
        if (s.currplayer === opponent) {
            keys.add(s._superkoKey ?? boardKey(s.board));
        }
    }
    return keys;
}

export function violatesSuperko(
    boardAfter: Board,
    currplayer: playerid,
    stackBoards: SerpentStackSnap,
): boolean {
    return opponentBoardKeysAfterTheirTurn(currplayer, stackBoards).has(boardKey(boardAfter));
}

function tryLegalPlacementWire(
    board: Board,
    graph: HexTriGraph,
    player: playerid,
    splitSeat: [boolean, boolean],
    forbidden: Set<string>,
    cell: string,
): string | undefined {
    if (!isLegalPlacement(board, graph, player, cell)) {
        return undefined;
    }
    const sim = simulatePlace(board, graph, player, cell, splitSeat);
    if (onlyPlacedStoneRemoved(board, sim.board, cell)) {
        return undefined;
    }
    if (forbidden.has(boardKey(sim.board))) {
        return undefined;
    }
    return cell;
}

function tryLegalSlideWire(
    board: Board,
    graph: HexTriGraph,
    player: playerid,
    splitSeat: [boolean, boolean],
    forbidden: Set<string>,
    g: SerpentGroup,
    newHead: string,
    slideCtx?: { beforeLen?: number; playerGroups?: SerpentGroup[] },
): string | undefined {
    if (!isLegalSlideDest(board, graph, g, newHead)) {
        return undefined;
    }
    if (
        splitSeat[player - 1] &&
        !headPathDecreases(board, graph, player, splitSeat, g, newHead, slideCtx)
    ) {
        return undefined;
    }
    const trial = applyTailDrag(board, g, newHead, player);
    const { board: after } = resolveRemovals(trial, graph, player, splitSeat);
    if (forbidden.has(boardKey(after))) {
        return undefined;
    }
    return `${g.tail}-${newHead}`;
}

export type ForEachLegalMoveOptions = {
    forbidden?: Set<string>;
};

export function committedPlacementAt(
    board: Board,
    graph: HexTriGraph,
    player: playerid,
    canPlace: [boolean, boolean],
    splitSeat: [boolean, boolean],
    stackBoards: SerpentStackSnap,
    cell: string,
    options: ForEachLegalMoveOptions = {},
): string | undefined {
    if (!canPlace[player - 1]) {
        return undefined;
    }
    const forbidden = options.forbidden ?? opponentBoardKeysAfterTheirTurn(player, stackBoards);
    return tryLegalPlacementWire(board, graph, player, splitSeat, forbidden, cell);
}

export function committedSlideWire(
    board: Board,
    graph: HexTriGraph,
    player: playerid,
    splitSeat: [boolean, boolean],
    stackBoards: SerpentStackSnap,
    tail: string,
    newHead: string,
    options: ForEachLegalMoveOptions = {},
): string | undefined {
    const forbidden = options.forbidden ?? opponentBoardKeysAfterTheirTurn(player, stackBoards);
    const groups = groupsWithHeadPreference(board, graph, player, splitSeat);
    const g = groups.find(x => x.tail === tail);
    if (g === undefined) {
        return undefined;
    }
    const playerSplit = splitSeat[player - 1] ?? false;
    const slideCtx = playerSplit
        ? {
              playerGroups: groups,
              beforeLen: shortestHeadPathLength(board, graph, player, true, g.cells, g.head, groups),
          }
        : undefined;
    return tryLegalSlideWire(board, graph, player, splitSeat, forbidden, g, newHead, slideCtx);
}

export function forEachLegalMove(
    board: Board,
    graph: HexTriGraph,
    player: playerid,
    canPlace: [boolean, boolean],
    splitSeat: [boolean, boolean],
    stackBoards: SerpentStackSnap,
    sink: (move: string) => void,
    options: ForEachLegalMoveOptions = {},
): void {
    const forbidden = options.forbidden ?? opponentBoardKeysAfterTheirTurn(player, stackBoards);
    if (canPlace[player - 1]) {
        for (const cell of graph.listCells() as string[]) {
            if (board.has(cell) || adjacentOwn(board, graph, cell, player)) {
                continue;
            }
            const wire = tryLegalPlacementWire(board, graph, player, splitSeat, forbidden, cell);
            if (wire !== undefined) {
                sink(wire);
            }
        }
    }
    const groups = groupsWithHeadPreference(board, graph, player, splitSeat);
    const playerSplit = splitSeat[player - 1] ?? false;
    const slideCtxBase = playerSplit ? { playerGroups: groups } : undefined;
    const beforeLenByTail = new Map<string, number>();
    if (playerSplit) {
        for (const g of groups) {
            beforeLenByTail.set(
                g.tail,
                shortestHeadPathLength(board, graph, player, true, g.cells, g.head, groups),
            );
        }
    }
    for (const g of groups) {
        const slideCtx =
            playerSplit && slideCtxBase !== undefined
                ? { ...slideCtxBase, beforeLen: beforeLenByTail.get(g.tail) }
                : undefined;
        for (const nh of legalNewHeadsForGroup(board, graph, g)) {
            const wire = tryLegalSlideWire(board, graph, player, splitSeat, forbidden, g, nh, slideCtx);
            if (wire !== undefined) {
                sink(wire);
            }
        }
    }
}

export function pickRandomLegalMove(
    board: Board,
    graph: HexTriGraph,
    player: playerid,
    canPlace: [boolean, boolean],
    splitSeat: [boolean, boolean],
    stackBoards: SerpentStackSnap,
): string {
    let chosen: string | undefined;
    let seen = 0;
    forEachLegalMove(board, graph, player, canPlace, splitSeat, stackBoards, move => {
        seen += 1;
        if (Math.random() < 1 / seen) {
            chosen = move;
        }
    });
    if (chosen === undefined) {
        throw new Error("Serpent: no legal moves.");
    }
    return chosen;
}

export function simulatePlace(
    board: Board,
    graph: HexTriGraph,
    player: playerid,
    cell: string,
    splitSeat: [boolean, boolean],
): { board: Board; removedEnemy: string[] } {
    const trial = new Map(board);
    trial.set(cell, player);
    const { board: after, removedEnemy } = resolveRemovals(trial, graph, player, splitSeat);
    return { board: after, removedEnemy };
}

export function simulateSlide(
    board: Board,
    graph: HexTriGraph,
    player: playerid,
    tail: string,
    newHead: string,
    splitSeat: [boolean, boolean],
): { board: Board; removedEnemy: string[] } | undefined {
    const groups = groupsWithHeadPreference(board, graph, player, splitSeat);
    const g = groups.find(x => x.tail === tail);
    if (g === undefined) {
        return undefined;
    }
    if (!isLegalSlideDest(board, graph, g, newHead)) {
        return undefined;
    }
    if (!headPathDecreases(board, graph, player, splitSeat, g, newHead)) {
        return undefined;
    }
    const trial = applyTailDrag(board, g, newHead, player);
    const { board: after, removedEnemy } = resolveRemovals(trial, graph, player, splitSeat);
    return { board: after, removedEnemy };
}

/** Destination heads for `tail` that yield a legal committed slide (path decrease, post-resolve, superko). */
export function legalCommittedNewHeads(
    board: Board,
    graph: HexTriGraph,
    player: playerid,
    tail: string,
    splitSeat: [boolean, boolean],
    stackBoards: SerpentStackSnap,
): string[] {
    const forbidden = opponentBoardKeysAfterTheirTurn(player, stackBoards);
    const groups = groupsWithHeadPreference(board, graph, player, splitSeat);
    const g = groups.find(x => x.tail === tail);
    if (g === undefined) {
        return [];
    }
    const dests: string[] = [];
    for (const nh of legalNewHeadsForGroup(board, graph, g)) {
        if (tryLegalSlideWire(board, graph, player, splitSeat, forbidden, g, nh) !== undefined) {
            dests.push(nh);
        }
    }
    return dests;
}

/** True when `placed` is dead after resolve and no stone from `before` was removed. */
export function onlyPlacedStoneRemoved(before: Board, after: Board, placed: string): boolean {
    if (after.has(placed)) {
        return false;
    }
    for (const [c] of before.entries()) {
        if (!after.has(c)) {
            return false;
        }
    }
    return true;
}

export function allLegalMoves(
    board: Board,
    graph: HexTriGraph,
    player: playerid,
    canPlace: [boolean, boolean],
    splitSeat: [boolean, boolean],
    stackBoards: SerpentStackSnap,
    options: { sorted?: boolean; forbidden?: Set<string> } = {},
): string[] {
    const moves: string[] = [];
    forEachLegalMove(
        board,
        graph,
        player,
        canPlace,
        splitSeat,
        stackBoards,
        m => {
            moves.push(m);
        },
        { forbidden: options.forbidden },
    );
    if (options.sorted === false) {
        return moves;
    }
    return moves.sort((a, b) => a.localeCompare(b));
}

export function pickHeadForGroups(
    board: Board,
    graph: HexTriGraph,
    player: playerid,
    splitSeat: boolean,
    ends: string[],
    cells: Set<string>,
): string {
    if (ends.length <= 1) {
        return ends[0]!;
    }
    let best = ends[0]!;
    let bestLen = shortestHeadPathLength(board, graph, player, splitSeat, cells, best);
    for (const e of ends.slice(1)) {
        const len = shortestHeadPathLength(board, graph, player, splitSeat, cells, e);
        if (len < bestLen || (len === bestLen && e.localeCompare(best) < 0)) {
            bestLen = len;
            best = e;
        }
    }
    return best;
}

export function groupsWithHeadPreference(
    board: Board,
    graph: HexTriGraph,
    player?: playerid,
    splitSeat?: [boolean, boolean],
): SerpentGroup[] {
    const pref = (ends: string[], cells: Set<string>, owner: playerid) =>
        pickHeadForGroups(board, graph, owner, splitSeat?.[owner - 1] ?? false, ends, cells);
    return enumerateGroups(board, graph, player, splitSeat !== undefined ? pref : undefined);
}

export { canonicalTail, groupContaining };
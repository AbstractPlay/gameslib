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
    const dests: string[] = [];
    if (g.length === 1) {
        return eggStepDestinations(board, graph, player, g.head);
    }
    for (const n of graph.neighbours(g.head)) {
        if (isLegalSlideDest(board, graph, g, n)) {
            dests.push(n);
        }
    }
    return dests.sort((a, b) => a.localeCompare(b));
}

export function headPathDecreases(
    board: Board,
    graph: HexTriGraph,
    player: playerid,
    splitSeat: [boolean, boolean],
    group: SerpentGroup,
    newHead: string,
): boolean {
    const playerSplit = splitSeat[player - 1] ?? false;
    if (!playerSplit) {
        return true;
    }
    const before = shortestHeadPathLength(board, graph, player, playerSplit, group.cells, group.head);
    const afterBoard = applyTailDrag(board, group, newHead, player);
    const afterGroups = groupsWithHeadPreference(afterBoard, graph, player, splitSeat);
    const merged = afterGroups.find(ag => ag.cells.has(newHead));
    if (merged === undefined) {
        return false;
    }
    if (merged.cells.size > group.cells.size) {
        return true;
    }
    const after = shortestHeadPathLength(afterBoard, graph, player, playerSplit, merged.cells, newHead);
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

function boardKey(board: Board): string {
    return [...board.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([c, p]) => `${c}:${p}`).join(",");
}

export function opponentBoardKeysAfterTheirTurn(
    currplayer: playerid,
    stackBoards: Array<{ board: Board; currplayer: playerid }>,
): Set<string> {
    const opponent: playerid = currplayer === 1 ? 2 : 1;
    const keys = new Set<string>();
    for (const s of stackBoards) {
        if (s.currplayer === opponent) {
            keys.add(boardKey(s.board));
        }
    }
    return keys;
}

export function violatesSuperko(
    boardAfter: Board,
    currplayer: playerid,
    stackBoards: Array<{ board: Board; currplayer: playerid }>,
): boolean {
    return opponentBoardKeysAfterTheirTurn(currplayer, stackBoards).has(boardKey(boardAfter));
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
    stackBoards: Array<{ board: Board; currplayer: playerid }>,
): string[] {
    const forbidden = opponentBoardKeysAfterTheirTurn(player, stackBoards);
    const dests: string[] = [];
    for (const nh of legalNewHeads(board, graph, player, tail, splitSeat)) {
        const sim = simulateSlide(board, graph, player, tail, nh, splitSeat);
        if (sim === undefined || forbidden.has(boardKey(sim.board))) {
            continue;
        }
        dests.push(nh);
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
    stackBoards: Array<{ board: Board; currplayer: playerid }>,
    options: { sorted?: boolean } = {},
): string[] {
    const forbidden = opponentBoardKeysAfterTheirTurn(player, stackBoards);
    const moves: string[] = [];
    if (canPlace[player - 1]) {
        for (const cell of graph.listCells() as string[]) {
            if (!isLegalPlacement(board, graph, player, cell)) {
                continue;
            }
            const sim = simulatePlace(board, graph, player, cell, splitSeat);
            if (onlyPlacedStoneRemoved(board, sim.board, cell)) {
                continue;
            }
            if (forbidden.has(boardKey(sim.board))) {
                continue;
            }
            moves.push(cell);
        }
    }
    const superkoSlides = (after: Board): boolean => forbidden.has(boardKey(after));
    const groups = groupsWithHeadPreference(board, graph, player, splitSeat);
    for (const g of groups) {
        for (const nh of legalNewHeads(board, graph, player, g.tail, splitSeat)) {
            const sim = simulateSlide(board, graph, player, g.tail, nh, splitSeat);
            if (sim === undefined || superkoSlides(sim.board)) {
                continue;
            }
            moves.push(`${g.tail}-${nh}`);
        }
    }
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
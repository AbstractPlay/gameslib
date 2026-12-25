import { stackController } from "./colours.js";
import type { Board, ClaimState, playerid } from "./types.js";

export function countCaptures(captured: [number, number], player: playerid): number {
    return captured[player - 1];
}

/** Stacks a player controls on the board, grouped by height (top-disc ownership). */
export function stacksByHeightForPlayer(
    board: Board,
    claims: ClaimState,
    player: playerid,
): Map<number, number> {
    const counts = new Map<number, number>();
    for (const stack of board.values()) {
        if (stackController(claims, stack) !== player) {
            continue;
        }
        const h = stack.length;
        counts.set(h, (counts.get(h) ?? 0) + 1);
    }
    return counts;
}

const TIEBREAK_WEIGHT = [1, 10, 100, 1000, 10000] as const;

/** Owned stacks heights 1–5 only (height 6 never credited). */
export function tiebreakScore(board: Board, claims: ClaimState, player: playerid): number {
    const counts = stacksByHeightForPlayer(board, claims, player);
    let total = 0;
    for (let h = 1; h <= 5; h++) {
        total += (counts.get(h) ?? 0) * TIEBREAK_WEIGHT[h - 1]!;
    }
    return total;
}

export function tiebreakCompare(
    board: Board,
    claims: ClaimState,
    p1: playerid,
    p2: playerid,
    heights: readonly number[] = [4, 3, 2, 1],
): playerid[] {
    for (const h of heights) {
        const c1 = stacksByHeightForPlayer(board, claims, p1).get(h) ?? 0;
        const c2 = stacksByHeightForPlayer(board, claims, p2).get(h) ?? 0;
        if (c1 > c2) {
            return [p1];
        }
        if (c2 > c1) {
            return [p2];
        }
    }
    return [1, 2];
}

export function tiebreakCompareStack6(board: Board, claims: ClaimState, p1: playerid, p2: playerid): playerid[] {
    return tiebreakCompare(board, claims, p1, p2, [5, 4, 3, 2, 1]);
}

export function resolveWinnerStack6(board: Board, claims: ClaimState): playerid[] {
    return tiebreakCompareStack6(board, claims, 1, 2);
}

export function resolveWinner(
    board: Board,
    claims: ClaimState,
    captured: [number, number],
): playerid[] {
    const c1 = captured[0];
    const c2 = captured[1];
    if (c1 > c2) {
        return [1];
    }
    if (c2 > c1) {
        return [2];
    }
    return tiebreakCompare(board, claims, 1, 2);
}
import type { BoardAgent } from "../sleepers.js";
import type { PlyState } from "./apply.js";
import { SLEEPERS_GRAPH } from "./graph.js";

export function boardHasEmptyCell(board: Map<string, BoardAgent>): boolean {
    for (const cell of SLEEPERS_GRAPH.listCells() as string[]) {
        if (!board.has(cell)) {
            return true;
        }
    }
    return false;
}

/** Recruiter wake can place from hand when the seat has tiles and an empty hex exists. */
export function hasRecruiterPlacement(state: PlyState): boolean {
    const seatIndex = state.currplayer - 1;
    const hand = state.hands[seatIndex];
    if (hand === undefined || hand.length === 0) {
        return false;
    }
    return boardHasEmptyCell(state.board);
}
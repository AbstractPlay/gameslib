import type { HexTriGraph } from "../../common/graphs/hextri.js";
import type { Board } from "./groups.js";
import { canonicalCommittedSwipe } from "./notation.js";
import { legalPlacements } from "./placement.js";
import type { playerid } from "./layout.js";
import { enumerateSwipes } from "./swipe.js";

export function allLegalMoves(board: Board, graph: HexTriGraph, player: playerid): string[] {
    const moves: string[] = [...legalPlacements(board, graph, player)];
    const seen = new Set(moves);

    for (const o of enumerateSwipes(board, graph, player)) {
        for (const rep of o.flipReps) {
            const wire = canonicalCommittedSwipe(o.from, o.to, rep);
            if (!seen.has(wire)) {
                seen.add(wire);
                moves.push(wire);
            }
        }
    }

    moves.sort((a, b) => a.localeCompare(b));
    return moves;
}
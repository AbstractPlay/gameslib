import type { playerid } from "../../src/games/serpent/layout.js";
import { makeGraph } from "../../src/games/serpent/layout.js";
import type { Board } from "../../src/games/serpent/types.js";

export const SERPENT_GRAPH = makeGraph(5);

export function serpentBoard(entries: [string, playerid][]): Board {
    return new Map(entries);
}

/** Two red eggs with a one-step survival bridge between them on hex-5. */
export const TWO_EGG_BRIDGE: Board = serpentBoard([
    ["d4", 1],
    ["f4", 1],
]);
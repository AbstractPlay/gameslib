import type { HexTriGraph } from "../../common/graphs/hextri.js";
import { enumerateGroups } from "./groups.js";
import { groupIsAlive } from "./survival.js";
import type { playerid } from "./layout.js";
import type { Board } from "./types.js";

export interface ResolveResult {
    board: Board;
    removedEnemy: string[];
    removedFriendly: string[];
}

function removeDeadGroups(
    trial: Board,
    graph: HexTriGraph,
    player: playerid,
    splitSeat: boolean,
    into: string[],
): void {
    const groups = enumerateGroups(trial, graph, player);
    for (const g of groups) {
        const pathCache = new Map<string, boolean>();
        if (!groupIsAlive(trial, graph, player, splitSeat, g, groups, pathCache)) {
            for (const c of g.cells) {
                if (trial.has(c)) {
                    trial.delete(c);
                    into.push(c);
                }
            }
        }
    }
}

/** After a move by `mover`: enemy dead groups removed first, then friendly dead groups. */
export function resolveRemovals(
    board: Board,
    graph: HexTriGraph,
    mover: playerid,
    splitSeat: [boolean, boolean],
): ResolveResult {
    const trial = new Map(board);
    const enemy: playerid = mover === 1 ? 2 : 1;
    const removedEnemy: string[] = [];
    const removedFriendly: string[] = [];

    if (splitSeat[enemy - 1]) {
        removeDeadGroups(trial, graph, enemy, true, removedEnemy);
    }
    if (splitSeat[mover - 1]) {
        removeDeadGroups(trial, graph, mover, true, removedFriendly);
    }

    return { board: trial, removedEnemy, removedFriendly };
}
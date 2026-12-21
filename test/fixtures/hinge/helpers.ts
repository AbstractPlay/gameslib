import { HingeGame } from "../../../src/games/hinge.js";
import type { Board } from "../../../src/games/hinge/groups.js";
import { makeGraph } from "../../../src/games/hinge/layout.js";
import type { playerid } from "../../../src/games/hinge/layout.js";

export const graph7 = makeGraph(7);

export function boardFrom(entries: Array<[string, playerid]>): Board {
    return new Map(entries);
}

export function hingeWithBoard(entries: Array<[string, playerid]>, currplayer: playerid = 1): HingeGame {
    const g = new HingeGame(undefined, ["#board"]);
    g.board = boardFrom(entries);
    g.currplayer = currplayer;
    const tip = g.stack[g.stack.length - 1]!;
    tip.board = boardFrom(entries);
    tip.currplayer = currplayer;
    return g;
}
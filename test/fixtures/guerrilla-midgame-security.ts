import type { playerid } from "../../src/games/guerrilla.js";

/** Dense midgame (match G2): security to move, single piece, ~4.5k capture chains. */
export const midgameDenseSecurityTurn = {
    board: [["a2|b1",1],["b2|c1",1],["d5|e4",1],["c6|d5",1],["e4|f3",1],["f5|g4",1],["e3|f2",1],["e2|f1",1],["c5|d4",1],["b5|c4",1],["f4|g3",1],["g4|h3",1],["b6|c5",1],["d6|e5",1],["e6|f5",1],["g5|h4",1],["g6|h5",1],["c7|d6",1],["d7|e6",1],["d8|e7",1],["c8|d7",1],["c2|d1",1],["d2|e1",1],["c3|d2",1],["c4|d3",1],["b4|c3",1],["b3|c2",1],["d3|e2",1],["d4|e3",1],["f4",2],["f3|g2",1],["f2|g1",1]] as [string, playerid][],
    currplayer: 1 as playerid,
    insurgents: 14,
    rolesSwapped: true,
    g1insurgentScore: 42,
};

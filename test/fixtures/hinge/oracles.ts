import type { playerid } from "../../../src/games/hinge/layout.js";
import { isInteriorCell } from "../../../src/games/hinge/layout.js";
import { graph7 } from "./helpers.js";

export type OracleEntry = [string, playerid];

/** P1 line with enemy; includes two-step same-direction return swipe e4-e4. */
export const s2TwoStep: OracleEntry[] = [
    ["c4", 1],
    ["d4", 1],
    ["e4", 1],
    ["f5", 2],
];

/** c4 is articulation; swiping from c4 would split the friendly line — no c4- swipes. */
export const s5SplitIfLift: OracleEntry[] = [
    ["b4", 1],
    ["c4", 1],
    ["d4", 1],
    ["e4", 1],
    ["f5", 2],
];

/** Two enemy groups can be flipped from the same d4-d4 return. */
export const s7TwoFlipGroups: OracleEntry[] = [
    ["c4", 1],
    ["d4", 1],
    ["e4", 2],
    ["f4", 2],
    ["d5", 2],
];

/** d4-d4 orbits through border cell c3. */
export const s3EdgeIntermediate: OracleEntry[] = [
    ["c4", 1],
    ["d4", 1],
    ["e5", 2],
];

/**
 * Step one merges two friendly groups; step two would split them — c5-e5 not legal.
 * (Orbit through d4 merges {c5,d4} then a continued step would disconnect.)
 */
export const s6MergeThenSplit: OracleEntry[] = [
    ["c5", 1],
    ["d4", 1],
    ["e4", 1],
    ["f5", 2],
];

/** Two-step c4-e5 with friendly d5 occupied on the path. */
export const s4OverFriendly: OracleEntry[] = [
    ["c4", 1],
    ["d4", 1],
    ["e4", 1],
    ["d5", 1],
    ["f5", 2],
];

/** P1 move after which P2 (stones on g7,h7) has no legal moves on a full interior. */
export const e2ImmobilizeP1Move = "f6-f6(xg7)";

export function interiorFilledExcept(p2Cells: string[]): OracleEntry[] {
    const p2 = new Set(p2Cells);
    const out: OracleEntry[] = [];
    for (const cell of graph7.listCells() as string[]) {
        if (!isInteriorCell(graph7, cell)) {
            continue;
        }
        out.push([cell, p2.has(cell) ? 2 : 1]);
    }
    return out;
}
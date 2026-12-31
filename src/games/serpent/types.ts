import type { HexTriGraph } from "../../common/graphs/hextri.js";
import type { playerid } from "./layout.js";

export type Board = Map<string, playerid>;

export interface SerpentGroup {
    id: string;
    player: playerid;
    cells: Set<string>;
    /** tail → head when length ≥ 2; sole cell when egg */
    ordered: string[];
    tail: string;
    head: string;
    length: number;
}

export type GroupGraph = HexTriGraph;
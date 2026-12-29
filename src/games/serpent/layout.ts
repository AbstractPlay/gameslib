import { HexTriGraph } from "../../common/graphs/hextri.js";

export type playerid = 1 | 2;

export function hexSide(variants: string[]): number {
    for (const v of variants) {
        if (v === "hex-4") {
            return 4;
        }
        if (v === "hex-6") {
            return 6;
        }
    }
    return 5;
}

export function makeGraph(side: number): HexTriGraph {
    return new HexTriGraph(side, side * 2 - 1, true);
}
import { HexTriGraph } from "../../common/graphs/hextri.js";

export type playerid = 1 | 2;

export function hexSide(variants: string[]): number {
    for (const v of variants) {
        if (v === "hex-8") {
            return 8;
        }
        if (v === "hex-9") {
            return 9;
        }
        if (v === "hex-10") {
            return 10;
        }
    }
    return 7;
}

export function makeGraph(side: number): HexTriGraph {
    return new HexTriGraph(side, side * 2 - 1);
}

export function isInteriorCell(graph: HexTriGraph, cell: string): boolean {
    return graph.distFromEdge(cell) > 0;
}
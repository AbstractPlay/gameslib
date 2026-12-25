import { HexTriGraph } from "../../common/graphs/hextri.js";
import { GameBase } from "../_base.js";

export type playerid = 1 | 2;

/** Territorial square rules (Eneda catalogue game). */
export type TerritorialRulesMode = "eneda" | "anadil";

export function territorialRulesMode(variants: string[]): TerritorialRulesMode {
    return variants.includes("anadil") ? "anadil" : "eneda";
}

export function isHexVariant(variants: string[]): boolean {
    if (variants.some(v => /^size-\d+$/.test(v))) {
        return false;
    }
    return variants.includes("hex-5") || variants.includes("hex-9") || variants.includes("#board") || variants.length === 0;
}

export function isSquareVariant(variants: string[]): boolean {
    return variants.some(v => /^size-\d+$/.test(v));
}

export function hexSide(variants: string[]): number {
    if (variants.includes("hex-5")) {
        return 5;
    }
    if (variants.includes("hex-9")) {
        return 9;
    }
    return 7;
}

export function squareSize(variants: string[]): number {
    for (const v of variants) {
        const m = /^size-(\d+)$/.exec(v);
        if (m) {
            return parseInt(m[1], 10);
        }
    }
    return 15;
}

export function makeHexGraph(side: number): HexTriGraph {
    return new HexTriGraph(side, side * 2 - 1);
}

export function hexRenderDims(side: number): { minWidth: number; maxWidth: number } {
    return { minWidth: side, maxWidth: side * 2 - 1 };
}

export function squareCoords2algebraic(x: number, y: number, size: number): string {
    return GameBase.coords2algebraic(x, y, size);
}

export function squareAlgebraic2coords(cell: string, size: number): [number, number] {
    return GameBase.algebraic2coords(cell, size);
}

function orthNeighbours(cell: string, size: number): string[] {
    const [x, y] = squareAlgebraic2coords(cell, size);
    const out: string[] = [];
    if (x > 0) {
        out.push(squareCoords2algebraic(x - 1, y, size));
    }
    if (x < size - 1) {
        out.push(squareCoords2algebraic(x + 1, y, size));
    }
    if (y > 0) {
        out.push(squareCoords2algebraic(x, y - 1, size));
    }
    if (y < size - 1) {
        out.push(squareCoords2algebraic(x, y + 1, size));
    }
    return out;
}

/** Shortest-path edge count on orthogonal point adjacency (for Anatla opening gap). */
export function squareOpeningOrthDistance(a: string, b: string, size: number): number {
    if (a === b) {
        return 0;
    }
    const seen = new Set<string>([a]);
    let frontier = [a];
    let dist = 0;
    while (frontier.length > 0) {
        dist++;
        const next: string[] = [];
        for (const c of frontier) {
            for (const n of orthNeighbours(c, size)) {
                if (n === b) {
                    return dist;
                }
                if (!seen.has(n)) {
                    seen.add(n);
                    next.push(n);
                }
            }
        }
        frontier = next;
    }
    return Infinity;
}

/** Cells on the four sides of an N×N vertex board. */
export function squareEdges(size: number): { n: string[]; s: string[]; e: string[]; w: string[] } {
    const n: string[] = [];
    const s: string[] = [];
    const e: string[] = [];
    const w: string[] = [];
    for (let x = 0; x < size; x++) {
        n.push(squareCoords2algebraic(x, 0, size));
        s.push(squareCoords2algebraic(x, size - 1, size));
    }
    for (let y = 0; y < size; y++) {
        w.push(squareCoords2algebraic(0, y, size));
        e.push(squareCoords2algebraic(size - 1, y, size));
    }
    return { n, s, e, w };
}

export function isSquareEdgeCell(cell: string, size: number): boolean {
    const [x, y] = squareAlgebraic2coords(cell, size);
    return x === 0 || y === 0 || x === size - 1 || y === size - 1;
}

export function onOppositeSquareEdges(a: string, b: string, size: number): boolean {
    const { n, s, e, w } = squareEdges(size);
    const inN = n.includes(a);
    const inS = s.includes(a);
    const inE = e.includes(a);
    const inW = w.includes(a);
    const inNb = n.includes(b);
    const inSb = s.includes(b);
    const inEb = e.includes(b);
    const inWb = w.includes(b);
    return (inN && inSb) || (inS && inNb) || (inE && inWb) || (inW && inEb);
}

export function cellCount(variants: string[]): number {
    if (isHexVariant(variants)) {
        const g = makeHexGraph(hexSide(variants));
        return g.graph.order;
    }
    const n = squareSize(variants);
    return n * n;
}
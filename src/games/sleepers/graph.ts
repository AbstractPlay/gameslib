import { HexTriGraph, type Edge, type HexDir } from "../../common/graphs/hextri.js";

export const SLEEPERS_GRAPH = new HexTriGraph(5, 9);

/** Three opposite-side pairs on the hexhex board (success goal). */
export const OPPOSITE_EDGE_PAIRS: readonly [Edge, Edge][] = [
    ["N", "S"],
    ["NE", "SW"],
    ["NW", "SE"],
] as const;

export type OppositeEdgePair = 0 | 1 | 2;

const EDGE_TO_PAIR = new Map<Edge, OppositeEdgePair>([
    ["N", 0],
    ["S", 0],
    ["NE", 1],
    ["SW", 1],
    ["NW", 2],
    ["SE", 2],
]);

export function oppositePairForEdge(edge: Edge): OppositeEdgePair {
    return EDGE_TO_PAIR.get(edge)!;
}

export function isOnBoard(cell: string, g: HexTriGraph = SLEEPERS_GRAPH): boolean {
    return g.graph.hasNode(cell);
}

export function isPerimeterCell(cell: string, g: HexTriGraph = SLEEPERS_GRAPH): boolean {
    return g.distFromEdge(cell) === 0;
}

export function edgesTouchingCell(cell: string, g: HexTriGraph = SLEEPERS_GRAPH): Edge[] {
    const all = g.getEdges();
    const touch: Edge[] = [];
    for (const [edge, cells] of all) {
        if (cells.includes(cell)) {
            touch.push(edge);
        }
    }
    return touch;
}

/** Opposite-side pair indices reachable from a perimeter cell (1 on sides, 2 on corners). */
export function oppositePairsForCell(cell: string, g: HexTriGraph = SLEEPERS_GRAPH): OppositeEdgePair[] {
    const pairs = new Set<OppositeEdgePair>();
    for (const edge of edgesTouchingCell(cell, g)) {
        pairs.add(oppositePairForEdge(edge));
    }
    return [...pairs];
}

export function neighbours(cell: string, g: HexTriGraph = SLEEPERS_GRAPH): string[] {
    return g.neighbours(cell);
}

/** Straight axial line through `cell` in `dir`, including `cell`. */
export function lineThrough(cell: string, dir: HexDir, g: HexTriGraph = SLEEPERS_GRAPH): string[] {
    const [x, y] = g.algebraic2coords(cell);
    const ray = g.ray(x, y, dir, true);
    return ray.map(([cx, cy]) => g.coords2algebraic(cx, cy));
}

/** One step in `dir`, or `undefined` if that hex is off the board. */
export function stepCell(cell: string, dir: HexDir, g: HexTriGraph = SLEEPERS_GRAPH): string | undefined {
    const [x, y] = g.algebraic2coords(cell);
    const moved = g.move(x, y, dir);
    if (moved === undefined) {
        return undefined;
    }
    return g.coords2algebraic(moved[0], moved[1]);
}

export function cellCount(g: HexTriGraph = SLEEPERS_GRAPH): number {
    return g.graph.order;
}
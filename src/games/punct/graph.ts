import type { HexDir } from "../../common/graphs/hextri.js";
import { HexTriGraph } from "../../common/graphs/hextri.js";

export const PUNCT_MIN_WIDTH = 9;
export const PUNCT_MAX_WIDTH = 17;

/** Renderer `blocked` corner cuts (row/col on hex-of-hex grid). */
export const PUNCT_BLOCKED_RENDER: Array<{ row: number; col: number }> = [
    { row: 0, col: 0 },
    { row: 0, col: 8 },
    { row: 8, col: 16 },
    { row: 16, col: 8 },
    { row: 16, col: 0 },
    { row: 8, col: 0 },
];

const OPPOSITE_DIR: Record<HexDir, HexDir> = {
    NE: "SW",
    E: "W",
    SE: "NW",
    SW: "NE",
    W: "E",
    NW: "SE",
};

export type PunctSide = "NW" | "NE" | "N" | "S" | "SW" | "SE";

/** Three opposed side pairs for connection wins. */
export const PUNCT_SIDE_PAIRS: Array<[PunctSide, PunctSide]> = [
    ["NW", "SE"],
    ["N", "S"],
    ["NE", "SW"],
];

/**
 * PÜNCT board: hex-of-hex 9×17 with corner blocks and hexhex-3 center zone.
 */
export class PunctGraph extends HexTriGraph {
    public readonly blocked: Set<string>;
    public readonly playable: Set<string>;
    public readonly centerZone: Set<string>;
    private readonly sides: Map<PunctSide, Set<string>>;

    constructor() {
        super(PUNCT_MIN_WIDTH, PUNCT_MAX_WIDTH, false, false);
        const blocked = new Set<string>();
        const cells = this.listCells(true) as string[][];
        for (const pt of PUNCT_BLOCKED_RENDER) {
            const cell = cells[pt.row]?.[pt.col];
            if (cell !== undefined) {
                blocked.add(cell);
            }
        }
        this.blocked = blocked;
        const playable = new Set<string>();
        for (const node of this.graph.nodes()) {
            if (!blocked.has(node)) {
                playable.add(node);
            }
        }
        this.playable = playable;
        for (const cell of blocked) {
            if (this.graph.hasNode(cell)) {
                this.graph.dropNode(cell);
            }
        }

        const centerCell = this.coords2algebraic(8, this.midrow);
        const centerZone = new Set<string>();
        const queue: Array<{ cell: string; dist: number }> = [{ cell: centerCell, dist: 0 }];
        const seen = new Set<string>([centerCell]);
        while (queue.length > 0) {
            const item = queue.shift()!;
            if (this.playable.has(item.cell)) {
                centerZone.add(item.cell);
            }
            if (item.dist >= 2) {
                continue;
            }
            for (const nb of this.neighbours(item.cell)) {
                if (!seen.has(nb) && this.playable.has(nb)) {
                    seen.add(nb);
                    queue.push({ cell: nb, dist: item.dist + 1 });
                }
            }
        }
        this.centerZone = centerZone;

        this.sides = new Map();
        const edgeMap = this.getEdges();
        this.sides.set("NW", new Set(edgeMap.get("NW") ?? []));
        this.sides.set("NE", new Set(edgeMap.get("NE") ?? []));
        this.sides.set("SW", new Set(edgeMap.get("SW") ?? []));
        this.sides.set("SE", new Set(edgeMap.get("SE") ?? []));
        this.sides.set("N", new Set(edgeMap.get("N") ?? []));
        this.sides.set("S", new Set(edgeMap.get("S") ?? []));
    }

    public isPlayable(cell: string): boolean {
        return this.playable.has(cell);
    }

    public rowCol(cell: string): { row: number; col: number } {
        const [col, row] = this.algebraic2coords(cell);
        return { row, col };
    }

    public sideCells(side: PunctSide): Set<string> {
        return this.sides.get(side) ?? new Set();
    }

    /** Playable cells on a straight line through `from` in direction `dir`, including `from`. */
    public traceLine(from: string, dir: HexDir): string[] {
        if (!this.isPlayable(from)) {
            return [];
        }
        const [x, y] = this.algebraic2coords(from);
        const raw = this.ray(x, y, dir, true);
        const line: string[] = [];
        for (const c of raw) {
            const a = this.coords2algebraic(...c);
            if (!this.isPlayable(a)) {
                break;
            }
            line.push(a);
        }
        return line;
    }

    /** All playable cells reachable from `from` along a straight line in any direction. */
    public punctRayTargets(from: string): string[] {
        const out = new Set<string>();
        for (const dir of HexTriGraph.directions) {
            for (const c of this.traceLine(from, dir)) {
                out.add(c);
            }
        }
        out.delete(from);
        return [...out].sort();
    }

    public lineBetween(from: string, to: string): string[] | undefined {
        const dir = this.bearing(from, to);
        if (dir === undefined) {
            return undefined;
        }
        const line = this.traceLine(from, dir);
        if (!line.includes(to)) {
            return undefined;
        }
        const idxFrom = line.indexOf(from);
        const idxTo = line.indexOf(to);
        if (idxFrom <= idxTo) {
            return line.slice(idxFrom, idxTo + 1);
        }
        const opp = OPPOSITE_DIR[dir];
        const back = this.traceLine(from, opp);
        if (!back.includes(to)) {
            return undefined;
        }
        const i0 = back.indexOf(from);
        const i1 = back.indexOf(to);
        return back.slice(i1, i0 + 1).reverse();
    }
}
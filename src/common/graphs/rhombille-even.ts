import { UndirectedGraph } from "graphology";
import { bidirectional } from "graphology-shortest-path/unweighted.js";
import { columnLabelToIndex, indexToColumnLabel } from "../columnLabels.js";
import { IGraph } from "./IGraph.js";

/** Playfield cell polygon (renderer-compatible quad). */
interface IPoly {
    readonly points: readonly { readonly x: number; readonly y: number }[];
}

interface IPoint {
    x: number;
    y: number;
}

type GridPoints = IPoint[][];

/** Blocked diamonds on the carved Residuel board (renderer row/col). */
export const RESIDUEL_CARVED_BLOCKED: readonly { readonly row: number; readonly col: number }[] = [
    { row: 0, col: 0 },
    { row: 0, col: 1 },
    { row: 0, col: 2 },
    { row: 0, col: 3 },
    { row: 0, col: 4 },
    { row: 0, col: 5 },
    { row: 0, col: 6 },
    { row: 0, col: 7 },
    { row: 0, col: 8 },
    { row: 0, col: 9 },
    { row: 0, col: 10 },
    { row: 0, col: 11 },
    { row: 0, col: 12 },
    { row: 0, col: 13 },
    { row: 0, col: 14 },
    { row: 0, col: 15 },
    { row: 1, col: 0 },
    { row: 1, col: 1 },
    { row: 1, col: 5 },
    { row: 1, col: 6 },
    { row: 1, col: 7 },
    { row: 2, col: 0 },
    { row: 2, col: 1 },
    { row: 2, col: 10 },
    { row: 2, col: 11 },
    { row: 2, col: 12 },
    { row: 2, col: 13 },
    { row: 2, col: 14 },
    { row: 2, col: 15 },
    { row: 3, col: 0 },
    { row: 3, col: 6 },
    { row: 3, col: 7 },
    { row: 4, col: 0 },
    { row: 4, col: 1 },
    { row: 4, col: 14 },
    { row: 4, col: 15 },
    { row: 5, col: 0 },
    { row: 5, col: 7 },
    { row: 6, col: 14 },
    { row: 6, col: 15 },
    { row: 7, col: 7 },
    { row: 8, col: 0 },
    { row: 9, col: 0 },
    { row: 10, col: 15 },
    { row: 11, col: 7 },
    { row: 12, col: 0 },
    { row: 12, col: 15 },
    { row: 13, col: 0 },
    { row: 13, col: 7 },
    { row: 14, col: 0 },
    { row: 14, col: 13 },
    { row: 14, col: 14 },
    { row: 14, col: 15 },
    { row: 15, col: 0 },
    { row: 15, col: 6 },
    { row: 15, col: 7 },
    { row: 16, col: 0 },
    { row: 16, col: 1 },
    { row: 16, col: 2 },
    { row: 16, col: 11 },
    { row: 16, col: 12 },
    { row: 16, col: 13 },
    { row: 16, col: 14 },
    { row: 16, col: 15 },
    { row: 17, col: 0 },
    { row: 17, col: 1 },
    { row: 17, col: 5 },
    { row: 17, col: 6 },
    { row: 17, col: 7 },
] as const;

export const RESIDUEL_HEX_WIDTH = 8;
export const RESIDUEL_HEX_HEIGHT = 9;

const EPS = 1e-4;
const SNAP_EPS = 1e-4;

function hexCornersAtCenter(center: IPoint, cellSize: number): IPoint[] {
    const triWidth = cellSize / 2;
    const halfhex = triWidth / 2;
    const triHeight = (triWidth * Math.sqrt(3)) / 2;
    const anchorX = triHeight;
    const anchorY = triWidth;
    const dx = center.x - anchorX;
    const dy = center.y - anchorY;
    const local: IPoint[] = [
        { x: triHeight, y: 0 },
        { x: triHeight * 2, y: halfhex },
        { x: triHeight * 2, y: halfhex + triWidth },
        { x: triHeight, y: triWidth * 2 },
        { x: 0, y: halfhex + triWidth },
        { x: 0, y: halfhex },
    ];
    return local.map((pt) => ({ x: pt.x + dx, y: pt.y + dy }));
}

function rhombiFromHexCenter(center: IPoint, cellSize: number): { poly: IPoly }[] {
    const c = hexCornersAtCenter(center, cellSize);
    const h = center;
    const out: { poly: IPoly }[] = [];
    for (let k = 0; k < 3; k++) {
        const a = c[2 * k]!;
        const b = c[2 * k + 1]!;
        const d: IPoint = { x: h.x + b.x - a.x, y: h.y + b.y - a.y };
        out.push({ poly: { points: [a, b, d, h] } });
    }
    return out;
}

function centroid(points: readonly IPoint[]): IPoint | undefined {
    if (points.length === 0) {
        return undefined;
    }
    let sx = 0;
    let sy = 0;
    for (const p of points) {
        sx += p.x;
        sy += p.y;
    }
    return { x: sx / points.length, y: sy / points.length };
}

function hexRectEven(gridWidth: number, gridHeight: number, cellSize: number): GridPoints {
    const actualHeight = cellSize * 0.75;
    const horiz = (cellSize * Math.sqrt(3)) / 2;
    const halfCell = horiz / 2;
    const grid: GridPoints = [];
    for (let row = 0; row < gridHeight; row++) {
        const startX = row % 2 === 0 ? 0 : halfCell;
        const node: IPoint[] = [];
        for (let col = 0; col < gridWidth; col++) {
            node.push({ x: startX + horiz * col, y: actualHeight * row });
        }
        grid.push(node);
    }
    let minX = 0;
    for (const row of grid) {
        if (row.length > 0) {
            minX = Math.min(minX, row[0]!.x);
        }
    }
    const shiftX = Math.abs(minX);
    if (shiftX !== 0) {
        return grid.map((row) => row.map((p) => ({ x: p.x + shiftX, y: p.y })));
    }
    return grid;
}

interface RhombilleScratch {
    poly: IPoly;
    cx: number;
    cy: number;
}

function clusterIntoRows(cells: RhombilleScratch[], yTolerance: number): RhombilleScratch[][] {
    const sorted = [...cells].sort((a, b) => (a.cy !== b.cy ? a.cy - b.cy : a.cx - b.cx));
    const rows: RhombilleScratch[][] = [];
    for (const cell of sorted) {
        const last = rows[rows.length - 1];
        if (last !== undefined && Math.abs(cell.cy - last[0]!.cy) <= yTolerance) {
            last.push(cell);
        } else {
            rows.push([cell]);
        }
    }
    for (const row of rows) {
        row.sort((a, b) => a.cx - b.cx);
    }
    return rows;
}

interface RhombilleBuild {
    polys: IPoly[][];
}

function diamondAlgebraic(col: number, row: number, diamondHeight: number): string {
    const letterIdx = diamondHeight - row - 1;
    return indexToColumnLabel(letterIdx) + (col + 1).toString();
}

function buildRhombille(hexGrid: GridPoints, cellSize: number): RhombilleBuild {
    const scratch: RhombilleScratch[] = [];
    for (let hexRow = 0; hexRow < hexGrid.length; hexRow++) {
        const row = hexGrid[hexRow]!;
        for (let hexCol = 0; hexCol < row.length; hexCol++) {
            const center = row[hexCol]!;
            for (const { poly } of rhombiFromHexCenter(center, cellSize)) {
                const c = centroid(poly.points);
                if (c === undefined) {
                    continue;
                }
                scratch.push({ poly, cx: c.x, cy: c.y });
            }
        }
    }
    const triWidth = cellSize / 2;
    const bandHeight = (triWidth * Math.sqrt(3)) / 2;
    const clustered = clusterIntoRows(scratch, bandHeight * 0.45);
    const polys: IPoly[][] = [];
    for (let row = 0; row < clustered.length; row++) {
        const rowPolys: IPoly[] = [];
        for (let col = 0; col < clustered[row]!.length; col++) {
            rowPolys.push(clustered[row]![col]!.poly);
        }
        polys.push(rowPolys);
    }
    return { polys };
}

function eqPt(a: IPoint, b: IPoint): boolean {
    return Math.abs(a.x - b.x) <= EPS && Math.abs(a.y - b.y) <= EPS;
}

function vertexKey(p: IPoint): string {
    const x = Math.round(p.x / SNAP_EPS) * SNAP_EPS;
    const y = Math.round(p.y / SNAP_EPS) * SNAP_EPS;
    return `${x},${y}`;
}

/** Union boundary edge count for playfield quads (6 for a physical hex tile). */
function unionBoundaryEdgeCount(polys: readonly IPoly[]): number {
    const edgeCounts = new Map<string, number>();
    for (const poly of polys) {
        const pts = poly.points;
        for (let i = 0; i < pts.length; i++) {
            const ka = vertexKey(pts[i]!);
            const kb = vertexKey(pts[(i + 1) % pts.length]!);
            const key = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
            edgeCounts.set(key, (edgeCounts.get(key) ?? 0) + 1);
        }
    }
    let n = 0;
    for (const c of edgeCounts.values()) {
        if (c === 1) {
            n++;
        }
    }
    return n;
}

function undirectedEdgeMatches(
    a0: IPoint,
    a1: IPoint,
    b0: IPoint,
    b1: IPoint,
): boolean {
    return (eqPt(a0, b0) && eqPt(a1, b1)) || (eqPt(a0, b1) && eqPt(a1, b0));
}

function polysShareEdge(a: IPoly, b: IPoly): boolean {
    const ap = a.points;
    const bp = b.points;
    for (let i = 0; i < ap.length; i++) {
        const a0 = ap[i]!;
        const a1 = ap[(i + 1) % ap.length]!;
        for (let j = 0; j < bp.length; j++) {
            const b0 = bp[j]!;
            const b1 = bp[(j + 1) % bp.length]!;
            if (undirectedEdgeMatches(a0, a1, b0, b1)) {
                return true;
            }
        }
    }
    return false;
}

export function normalizeHexMove(cells: string[]): string {
    return [...cells].sort((a, b) => a.localeCompare(b)).join(",");
}

/** Rhombille-even diamond graph (default Residuel 8×9 hex slab, carved blockers). */
export class RhombilleEvenGraph implements IGraph {
    public readonly hexWidth: number;
    public readonly hexHeight: number;
    public readonly height: number;
    public graph: UndirectedGraph;
    /** Legal hex placements as normalized comma-separated algebraic triples. */
    public readonly footprints: readonly string[];
    private readonly footprintSet: Set<string>;
    private readonly rowWidths: number[];
    private readonly blockedKeys: ReadonlySet<string>;
    private readonly polys: IPoly[][];

    constructor(
        hexWidth = RESIDUEL_HEX_WIDTH,
        hexHeight = RESIDUEL_HEX_HEIGHT,
        blocked: readonly { readonly row: number; readonly col: number }[] = RESIDUEL_CARVED_BLOCKED,
    ) {
        this.hexWidth = hexWidth;
        this.hexHeight = hexHeight;
        this.blockedKeys = new Set(blocked.map((b) => `${b.row},${b.col}`));
        const cellSize = 50;
        const hexGrid = hexRectEven(hexWidth, hexHeight, cellSize);
        const built = buildRhombille(hexGrid, cellSize);
        this.polys = built.polys;
        this.height = this.polys.length;
        this.rowWidths = this.polys.map((row) => row.length);

        this.graph = this.buildAdjacencyGraph();
        const footprints = this.computeFootprints();
        this.footprints = footprints;
        this.footprintSet = new Set(footprints);
    }

    private polyAt(col: number, row: number): IPoly {
        return this.polys[row]![col]!;
    }

    private polysForCells(cells: string[]): IPoly[] {
        return cells.map((c) => {
            const [col, row] = this.algebraic2coords(c);
            return this.polyAt(col, row);
        });
    }

    private computeFootprints(): string[] {
        const nodes = this.graph.nodes();
        const found = new Set<string>();
        for (let i = 0; i < nodes.length; i++) {
            const a = nodes[i]!;
            for (let j = i + 1; j < nodes.length; j++) {
                const b = nodes[j]!;
                if (!this.graph.hasEdge(a, b)) {
                    continue;
                }
                for (let k = j + 1; k < nodes.length; k++) {
                    const c = nodes[k]!;
                    if (!this.graph.hasEdge(a, c) || !this.graph.hasEdge(b, c)) {
                        continue;
                    }
                    const triple = [a, b, c];
                    if (unionBoundaryEdgeCount(this.polysForCells(triple)) !== 6) {
                        continue;
                    }
                    found.add(normalizeHexMove(triple));
                }
            }
        }
        return [...found].sort((x, y) => x.localeCompare(y));
    }

    public rowWidthAt(row: number): number {
        return this.rowWidths[row] ?? 0;
    }

    public coords2algebraic(col: number, row: number): string {
        return diamondAlgebraic(col, row, this.height);
    }

    public algebraic2coords(cell: string): [number, number] {
        const match = cell.match(/^([a-z]+)(\d+)$/);
        if (match === null) {
            throw new Error(`The algebraic notation is invalid: ${cell}`);
        }
        const num = match[2]!;
        const xNum = Number(num);
        if (isNaN(xNum) || num === "") {
            throw new Error(`The column label is invalid: ${num}`);
        }
        const letterIdx = columnLabelToIndex(match[1]!);
        const row = this.height - letterIdx - 1;
        if (row < 0 || row >= this.height) {
            throw new Error(`The row label is invalid: ${match[1]}`);
        }
        const rowWidth = this.rowWidthAt(row);
        const col = xNum - 1;
        if (col < 0 || col >= rowWidth) {
            throw new Error(`The column label is invalid: ${num}`);
        }
        if (this.blockedKeys.has(`${row},${col}`)) {
            throw new Error(`The cell is not on the board: ${cell}`);
        }
        return [col, row];
    }

    public isBlocked(row: number, col: number): boolean {
        return this.blockedKeys.has(`${row},${col}`);
    }

    public isFootprint(cells: string[]): boolean {
        if (cells.length !== 3) {
            return false;
        }
        return this.footprintSet.has(normalizeHexMove(cells));
    }

    public footprintCells(move: string): string[] {
        return move.split(",");
    }

    private buildAdjacencyGraph(): UndirectedGraph {
        const graph = new UndirectedGraph();
        for (let row = 0; row < this.height; row++) {
            for (let col = 0; col < this.rowWidths[row]!; col++) {
                if (this.isBlocked(row, col)) {
                    continue;
                }
                graph.addNode(this.coords2algebraic(col, row));
            }
        }
        for (let row = 0; row < this.height; row++) {
            for (let col = 0; col < this.rowWidths[row]!; col++) {
                if (this.isBlocked(row, col)) {
                    continue;
                }
                const a = this.coords2algebraic(col, row);
                const polyA = this.polys[row]![col]!;
                for (let row2 = 0; row2 < this.height; row2++) {
                    for (let col2 = 0; col2 < this.rowWidths[row2]!; col2++) {
                        if (this.isBlocked(row2, col2)) {
                            continue;
                        }
                        if (row === row2 && col === col2) {
                            continue;
                        }
                        const b = this.coords2algebraic(col2, row2);
                        if (graph.hasEdge(a, b)) {
                            continue;
                        }
                        if (polysShareEdge(polyA, this.polys[row2]![col2]!)) {
                            graph.addEdge(a, b);
                        }
                    }
                }
            }
        }
        return graph;
    }

    public listCells(ordered = false): string[] | string[][] {
        if (!ordered) {
            return this.graph.nodes();
        }
        const result: string[][] = [];
        for (let row = 0; row < this.height; row++) {
            const line: string[] = [];
            for (let col = 0; col < this.rowWidths[row]!; col++) {
                if (this.isBlocked(row, col)) {
                    continue;
                }
                line.push(this.coords2algebraic(col, row));
            }
            if (line.length > 0) {
                result.push(line);
            }
        }
        return result;
    }

    public neighbours(node: string): string[] {
        return this.graph.neighbors(node);
    }

    /**
     * True when the diamond has at least one edge not shared with any other board cell (playable or blocked).
     * Used to seed exterior-empty flood fills on carved boards (not neighbour-count &lt; 6).
     */
    public hasExposedPlayfieldEdge(node: string): boolean {
        const [col, row] = this.algebraic2coords(node);
        const polyA = this.polys[row]![col]!;
        const ap = polyA.points;
        for (let i = 0; i < ap.length; i++) {
            const a0 = ap[i]!;
            const a1 = ap[(i + 1) % ap.length]!;
            let shared = false;
            for (let row2 = 0; row2 < this.height; row2++) {
                for (let col2 = 0; col2 < this.rowWidths[row2]!; col2++) {
                    if (row === row2 && col === col2) {
                        continue;
                    }
                    const polyB = this.polys[row2]![col2]!;
                    const bp = polyB.points;
                    for (let j = 0; j < bp.length; j++) {
                        const b0 = bp[j]!;
                        const b1 = bp[(j + 1) % bp.length]!;
                        if (undirectedEdgeMatches(a0, a1, b0, b1)) {
                            shared = true;
                            break;
                        }
                    }
                    if (shared) {
                        break;
                    }
                }
                if (shared) {
                    break;
                }
            }
            if (!shared) {
                return true;
            }
        }
        return false;
    }

    public path(from: string, to: string): string[] | null {
        return bidirectional(this.graph, from, to);
    }
}
import type { IsometricPieces, Polymatrix } from "@abstractplay/renderer/build/schemas/schema";
import type { CompassDirection } from "./hexes.js";
import type { HexDir } from "./graphs/hextri.js";
import { cellRoleFromPolymatrix, isEmptyPolymatrixCell } from "./hexPolymatrix.js";

export interface BoardPieceLintelCell {
    cell: string;
    lintel: IsometricPieces;
    punct: boolean;
}

interface BoardLintelGraph {
    neighbours(cell: string): string[];
    bearing(from: string, to: string): HexDir | undefined;
}

const POINTY_HEX_EDGE_ORDER: readonly CompassDirection[] = [
    "NE",
    "E",
    "SE",
    "SW",
    "W",
    "NW",
];

interface IPoint {
    x: number;
    y: number;
}

const pointKey = (p: IPoint): string => `${p.x.toFixed(4)},${p.y.toFixed(4)}`;

const samePoint = (a: IPoint, b: IPoint): boolean => pointKey(a) === pointKey(b);

function polymatrixOccupiedSet(matrix: Polymatrix): Set<string> {
    const set = new Set<string>();
    for (let y = 0; y < matrix.length; y++) {
        const row = matrix[y];
        if (row === undefined) {
            continue;
        }
        for (let x = 0; x < row.length; x++) {
            if (!isEmptyPolymatrixCell(row[x]!)) {
                set.add(`${x},${y}`);
            }
        }
    }
    return set;
}

/** Shared edge index on polygon `a` with polygon `b` (hex-of-hex icon geometry). */
function polyhexSharedEdgeOnA(a: IPoint[], b: IPoint[]): number | undefined {
    for (let i = 0; i < 6; i++) {
        const e1a = a[i]!;
        const e1b = a[(i + 1) % 6]!;
        for (let j = 0; j < 6; j++) {
            const e2a = b[j]!;
            const e2b = b[(j + 1) % 6]!;
            if (samePoint(e1a, e2b) && samePoint(e1b, e2a)) {
                return i;
            }
        }
    }
    return undefined;
}

function hexOfHexCellTemplate(cellSize: number): IPoint[] {
    const triWidth = cellSize / 2;
    const halfhex = triWidth / 2;
    const triHeight = (triWidth * Math.sqrt(3)) / 2;
    return [
        { x: triHeight, y: 0 },
        { x: triHeight * 2, y: halfhex },
        { x: triHeight * 2, y: halfhex + triWidth },
        { x: triHeight, y: triWidth * 2 },
        { x: 0, y: halfhex + triWidth },
        { x: 0, y: halfhex },
    ];
}

/** Center grid for hex-of-hex polymatrix footprints (matches renderer icon layout). */
function polyhexOfHexCenterGrid(matrix: Polymatrix, cellSize: number): IPoint[][] {
    const w = Math.max(matrix[0]?.length ?? 1, 1);
    const h = Math.max(matrix.length, 1);
    const minWidth = w;
    const maxWidth = Math.max(w + h - 1, w);
    const actualHeight = cellSize * 0.75;
    const size = (cellSize * Math.sqrt(3)) / 2;
    const halfCell = size / 2;
    const grid: IPoint[][] = [];
    for (let row = 0; row < maxWidth - minWidth + 1; row++) {
        const startX = halfCell * -1 * row;
        const node: IPoint[] = [];
        for (let col = 0; col < minWidth + row; col++) {
            node.push({ x: startX + size * col, y: actualHeight * row });
        }
        grid.push(node);
    }
    for (let row = maxWidth - minWidth - 1; row >= 0; row--) {
        const node: IPoint[] = [];
        const curr = grid[row]!;
        const dist = (maxWidth - minWidth - row) * 2;
        for (const p of curr) {
            node.push({ x: p.x, y: p.y + actualHeight * dist });
        }
        grid.push(node);
    }
    return grid;
}

function polyhexOfHexCellPolygon(
    grid: IPoint[][],
    col: number,
    row: number,
    cellSize: number,
): IPoint[] | undefined {
    const center = grid[row]?.[col];
    if (center === undefined) {
        return undefined;
    }
    const triWidth = cellSize / 2;
    const triHeight = (triWidth * Math.sqrt(3)) / 2;
    const anchorY = cellSize / 2;
    const template = hexOfHexCellTemplate(cellSize);
    return template.map((pt) => ({
        x: pt.x + center.x - triHeight,
        y: pt.y + center.y - anchorY,
    }));
}

function internalHexLintelEdgesForCell(
    matrix: Polymatrix,
    col: number,
    row: number,
    cellSize = 50,
): CompassDirection[] {
    const grid = polyhexOfHexCenterGrid(matrix, cellSize);
    const self = polyhexOfHexCellPolygon(grid, col, row, cellSize);
    if (self === undefined) {
        return [];
    }
    const omitted: CompassDirection[] = [];
    for (const key of polymatrixOccupiedSet(matrix)) {
        const [xs, ys] = key.split(",");
        const oc = Number(xs);
        const orow = Number(ys);
        if (oc === col && orow === row) {
            continue;
        }
        const other = polyhexOfHexCellPolygon(grid, oc, orow, cellSize);
        if (other === undefined) {
            continue;
        }
        const edgeIdx = polyhexSharedEdgeOnA(self, other);
        if (edgeIdx === undefined) {
            continue;
        }
        const label = POINTY_HEX_EDGE_ORDER[edgeIdx]!;
        if (!omitted.includes(label)) {
            omitted.push(label);
        }
    }
    return omitted;
}

/** Schema `lintelp_*` name for pointy hex; edges listed are omitted (shared/internal). */
/** Isometric lintels for on-board trihex cells; internal edges come from hex adjacency, not polymatrix layout. */
export function boardPieceDotsToHexLintels(
    graph: BoardLintelGraph,
    dots: Array<{ cell: string; role: "punct" | "minor" }>,
): BoardPieceLintelCell[] {
    const pieceCells = new Set(dots.map((d) => d.cell));
    return dots.map((dot) => {
        const omitted: CompassDirection[] = [];
        for (const nb of graph.neighbours(dot.cell)) {
            if (!pieceCells.has(nb)) {
                continue;
            }
            const dir = graph.bearing(dot.cell, nb);
            if (dir !== undefined && !omitted.includes(dir)) {
                omitted.push(dir);
            }
        }
        return {
            cell: dot.cell,
            lintel: pointyHexLintelPiece(omitted),
            punct: dot.role === "punct",
        };
    });
}

export function pointyHexLintelPiece(omitted: CompassDirection[]): IsometricPieces {
    if (omitted.length >= 6) {
        return "spaceHex";
    }
    if (omitted.length === 0) {
        return "hexp";
    }
    const sorted = [...omitted].sort(
        (a, b) => POINTY_HEX_EDGE_ORDER.indexOf(a) - POINTY_HEX_EDGE_ORDER.indexOf(b),
    );
    return `lintelp_${sorted.join("_")}` as IsometricPieces;
}

export interface PolyformLintelCell {
    matrixX: number;
    matrixY: number;
    lintel: IsometricPieces;
}

/** Whether two occupied cells in a footprint share a polyhex edge (lintel internal side). */
export function polymatrixFootprintCellsShareEdge(
    matrix: Polymatrix,
    ax: number,
    ay: number,
    bx: number,
    by: number,
    cellSize = 50,
): boolean {
    const grid = polyhexOfHexCenterGrid(matrix, cellSize);
    const self = polyhexOfHexCellPolygon(grid, ax, ay, cellSize);
    const other = polyhexOfHexCellPolygon(grid, bx, by, cellSize);
    if (self === undefined || other === undefined) {
        return false;
    }
    return polyhexSharedEdgeOnA(self, other) !== undefined;
}

/** Expand a board-offset polymatrix footprint into isometric lintel piece ids. */
export function polyformBoardFootprintToHexLintels(matrix: Polymatrix): PolyformLintelCell[] {
    const out: PolyformLintelCell[] = [];
    for (let y = 0; y < matrix.length; y++) {
        const row = matrix[y];
        if (row === undefined) {
            continue;
        }
        for (let x = 0; x < row.length; x++) {
            const fill = row[x];
            if (isEmptyPolymatrixCell(fill)) {
                continue;
            }
            const omitted = internalHexLintelEdgesForCell(matrix, x, y);
            out.push({
                matrixX: x,
                matrixY: y,
                lintel: pointyHexLintelPiece(omitted),
            });
        }
    }
    return out;
}

export function isPunctFootprintCell(matrix: Polymatrix, mx: number, my: number): boolean {
    const row = matrix[my];
    if (row === undefined) {
        return false;
    }
    return cellRoleFromPolymatrix(row[mx]) === "punct";
}
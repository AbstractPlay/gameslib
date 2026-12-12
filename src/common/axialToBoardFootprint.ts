import type { HexDir } from "./graphs/hextri.js";
import type { PolymatrixHex } from "./polymatrixHexTypes.js";
import { hexCellRole, punctAxialCoord } from "./hexPolymatrix.js";

/** Pointy axial step → PÜNCT / HexTriGraph direction. */
const AXIAL_STEP_TO_DIR: Array<{ dq: number; dr: number; dir: HexDir }> = [
    { dq: 1, dr: -1, dir: "NE" },
    { dq: 1, dr: 0, dir: "E" },
    { dq: 0, dr: 1, dir: "SE" },
    { dq: -1, dr: 1, dir: "SW" },
    { dq: -1, dr: 0, dir: "W" },
    { dq: 0, dr: -1, dir: "NW" },
];

export interface BoardDot {
    cell: string;
    role: "punct" | "minor";
    matrixX: number;
    matrixY: number;
}

interface GraphWalker {
    algebraic2coords(cell: string): [number, number];
    coords2algebraic(col: number, row: number): string;
    move(x: number, y: number, dir: HexDir): [number, number] | undefined;
    isPlayable(cell: string): boolean;
}

function coordsAtAxialOffset(
    graph: GraphWalker,
    punctCell: string,
    dq: number,
    dr: number,
): [number, number] | undefined {
    const [pc, pr] = graph.algebraic2coords(punctCell);
    type Node = { aq: number; ar: number; col: number; row: number };
    const key = (aq: number, ar: number) => `${aq},${ar}`;
    const start: Node = { aq: 0, ar: 0, col: pc, row: pr };
    const queue: Node[] = [start];
    const seen = new Set<string>([key(0, 0)]);

    while (queue.length > 0) {
        const cur = queue.shift()!;
        if (cur.aq === dq && cur.ar === dr) {
            return [cur.col, cur.row];
        }
        for (const step of AXIAL_STEP_TO_DIR) {
            const naq = cur.aq + step.dq;
            const nar = cur.ar + step.dr;
            const sk = key(naq, nar);
            if (seen.has(sk)) {
                continue;
            }
            const moved = graph.move(cur.col, cur.row, step.dir);
            if (moved === undefined) {
                continue;
            }
            seen.add(sk);
            queue.push({ aq: naq, ar: nar, col: moved[0], row: moved[1] });
        }
    }
    return undefined;
}

/** Board cells and matrix footprint for a rotated axial template with PÜNCT on `punctCell`. */
export function axialTemplateToBoardDots(
    graph: GraphWalker,
    cells: PolymatrixHex,
    punctCell: string,
): BoardDot[] {
    const [pq, pr] = punctAxialCoord(cells);
    const [pCol, pRow] = graph.algebraic2coords(punctCell);
    const dots: BoardDot[] = [];

    for (const [q, r, desc] of cells) {
        const role = hexCellRole(desc);
        if (role === undefined) {
            continue;
        }
        const board = coordsAtAxialOffset(graph, punctCell, q - pq, r - pr);
        if (board === undefined) {
            continue;
        }
        const [col, row] = board;
        let cell: string;
        try {
            cell = graph.coords2algebraic(col, row);
        } catch {
            continue;
        }
        if (!graph.isPlayable(cell)) {
            continue;
        }
        dots.push({
            cell,
            role,
            matrixX: col - pCol,
            matrixY: row - pRow,
        });
    }
    if (dots.length !== 3) {
        return [];
    }
    return dots;
}
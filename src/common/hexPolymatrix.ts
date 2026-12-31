import type { Polymatrix, PolymatrixHexCell } from "@abstractplay/renderer/build/schemas/schema";
import type { PolymatrixHex } from "./polymatrixHexTypes.js";

export type HexPolymatrixRole = "punct" | "minor";

export function isPolymatrixHexCellEmpty(
    desc: PolymatrixHex[number][2],
): boolean {
    return desc === 0 || desc === null || desc === undefined;
}

export function hexCellRole(desc: PolymatrixHex[number][2]): HexPolymatrixRole | undefined {
    if (isPolymatrixHexCellEmpty(desc)) {
        return undefined;
    }
    if (desc === 1) {
        return "minor";
    }
    if (typeof desc === "object" && "glyph" in desc && desc.glyph !== undefined) {
        return "punct";
    }
    if (typeof desc === "object" && "fill" in desc) {
        return "minor";
    }
    return "minor";
}

export function punctAxialCoord(cells: PolymatrixHex): [number, number] {
    for (const [q, r, desc] of cells) {
        if (hexCellRole(desc) === "punct") {
            return [q, r];
        }
    }
    throw new Error("PolymatrixHex has no PÜNCT cell.");
}

/** +1 step = clockwise 60° (same convention as former renderer matrixHexRotate60). */
export function rotateAxial60(q: number, r: number, steps: number): { q: number; r: number } {
    let cq = q;
    let cr = r;
    const n = ((steps % 6) + 6) % 6;
    for (let i = 0; i < n; i++) {
        const nq = -cr;
        const nr = cq + cr;
        cq = nq;
        cr = nr;
    }
    return { q: cq, r: cr };
}

export function rotatePolymatrixHex60(
    cells: PolymatrixHex,
    steps: number,
    pivotQ: number,
    pivotR: number,
): PolymatrixHex {
    const n = ((steps % 6) + 6) % 6;
    if (n === 0) {
        return clonePolymatrixHex(cells);
    }
    const out: PolymatrixHex[number][] = [];
    for (const [q, r, desc] of cells) {
        const tq = q - pivotQ;
        const tr = r - pivotR;
        const rotated = rotateAxial60(tq, tr, n);
        out.push([rotated.q + pivotQ, rotated.r + pivotR, desc]);
    }
    return out as PolymatrixHex;
}

function roleCode(desc: PolymatrixHex[number][2]): number {
    const role = hexCellRole(desc);
    if (role === "punct") {
        return 2;
    }
    if (role === "minor") {
        return 1;
    }
    return 0;
}

/** Translate to min (q,r), sort, encode roles for orientation equality. */
export function normalizeAxialShapeKey(cells: PolymatrixHex): string {
    let minQ = Infinity;
    let minR = Infinity;
    for (const [q, r] of cells) {
        minQ = Math.min(minQ, q);
        minR = Math.min(minR, r);
    }
    const normed = cells
        .map(([q, r, desc]) => [q - minQ, r - minR, roleCode(desc)] as const)
        .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    return JSON.stringify(normed);
}

export function countPolymatrixHexCells(cells: PolymatrixHex): number {
    return cells.length;
}

const AXIAL_NEIGHBORS: Array<[number, number]> = [
    [1, -1],
    [1, 0],
    [0, 1],
    [-1, 1],
    [-1, 0],
    [0, -1],
];

/** True when every occupied axial cell shares an edge with another in the list. */
export function isAxialPolymatrixHexConnected(cells: PolymatrixHex): boolean {
    if (cells.length <= 1) {
        return true;
    }
    const occ = new Set(cells.map(([q, r]) => `${q},${r}`));
    for (const [q, r] of cells) {
        let adjacent = false;
        for (const [dq, dr] of AXIAL_NEIGHBORS) {
            if (occ.has(`${q + dq},${r + dr}`)) {
                adjacent = true;
                break;
            }
        }
        if (!adjacent) {
            return false;
        }
    }
    return true;
}

/** Occupied axial origin — minimum `q`, then minimum `r` (matches renderer polyomino hex playfield). */
export function polymatrixHexOriginCell(cells: PolymatrixHex): { q: number; r: number } {
    let minQ = Infinity;
    let minR = Infinity;
    for (const [q, r] of cells) {
        if (q < minQ || (q === minQ && r < minR)) {
            minQ = q;
            minR = r;
        }
    }
    if (!Number.isFinite(minQ)) {
        return { q: 0, r: 0 };
    }
    return { q: minQ, r: minR };
}

/** Shift so min `(q,r)` is `(0,0)` — legend/staging icons match niche-polyhex style. */
export function translatePolymatrixHexToOrigin(cells: PolymatrixHex): PolymatrixHex {
    let minQ = Infinity;
    let minR = Infinity;
    for (const [q, r] of cells) {
        minQ = Math.min(minQ, q);
        minR = Math.min(minR, r);
    }
    if (minQ === 0 && minR === 0) {
        return clonePolymatrixHex(cells);
    }
    const out = cells.map(([q, r, desc]) => [q - minQ, r - minR, desc] as PolymatrixHex[number]);
    return out as PolymatrixHex;
}

export function clonePolymatrixHex(cells: PolymatrixHex): PolymatrixHex {
    const out = cells.map(([q, r, desc]) => {
        if (typeof desc === "object" && desc !== null && "fill" in desc) {
            return [q, r, { ...desc }] as PolymatrixHex[number];
        }
        return [q, r, desc] as PolymatrixHex[number];
    });
    return out as PolymatrixHex;
}

export function withAxialRolePalette(
    cells: PolymatrixHex,
    punctGlyph: string,
    playerPalette: 1 | 2,
): PolymatrixHex {
    const out = cells.map(([q, r, desc]) => {
        const role = hexCellRole(desc);
        if (role === "punct") {
            return [q, r, { fill: playerPalette, glyph: punctGlyph }] as PolymatrixHex[number];
        }
        if (role === "minor") {
            return [q, r, { fill: playerPalette }] as PolymatrixHex[number];
        }
        return [q, r, desc];
    });
    return out as PolymatrixHex;
}

export function isEmptyPolymatrixCell(v: Polymatrix[number][number] | undefined): boolean {
    return v === undefined || v === null || v === 0;
}

export function cellRoleFromPolymatrix(
    v: Polymatrix[number][number] | undefined,
): HexPolymatrixRole | undefined {
    if (v === undefined || isEmptyPolymatrixCell(v)) {
        return undefined;
    }
    if (v === 1) {
        return "minor";
    }
    if (typeof v === "object" && v !== null && "glyph" in v && v.glyph !== undefined) {
        return "punct";
    }
    if (typeof v === "object" && v !== null && "fill" in v) {
        return "minor";
    }
    return undefined;
}

export function footprintFromDots(
    dots: Array<{ matrixX: number; matrixY: number; role: HexPolymatrixRole }>,
    punctCell: () => PolymatrixHexCell,
): Polymatrix {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const d of dots) {
        minX = Math.min(minX, d.matrixX);
        minY = Math.min(minY, d.matrixY);
        maxX = Math.max(maxX, d.matrixX);
        maxY = Math.max(maxY, d.matrixY);
    }
    const width = maxX - minX + 1;
    const height = maxY - minY + 1;
    const matrix: Polymatrix = [];
    for (let y = 0; y < height; y++) {
        matrix.push(Array.from({ length: width }, () => 0 as Polymatrix[number][number]));
    }
    for (const d of dots) {
        const row = matrix[d.matrixY - minY];
        if (row !== undefined) {
            row[d.matrixX - minX] = d.role === "punct" ? punctCell() : 1;
        }
    }
    return matrix;
}

export function withPolymatrixPlayerPalette(
    raw: Polymatrix,
    punctGlyph: string,
    playerPalette: 1 | 2,
): Polymatrix {
    return raw.map((row) =>
        row.map((cell): Polymatrix[number][number] => {
            if (isEmptyPolymatrixCell(cell)) {
                return 0;
            }
            const role = cellRoleFromPolymatrix(cell);
            if (role === "punct") {
                return { fill: playerPalette, glyph: punctGlyph };
            }
            return { fill: playerPalette };
        }),
    );
}
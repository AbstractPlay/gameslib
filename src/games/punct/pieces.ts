import type { Glyph, Polymatrix, PolymatrixHexCell } from "@abstractplay/renderer/build/schemas/schema";
import type { PolymatrixHex } from "../../common/polymatrixHexTypes.js";
import { axialTemplateToBoardDots } from "../../common/axialToBoardFootprint.js";
import {
    cellRoleFromPolymatrix,
    clonePolymatrixHex,
    footprintFromDots,
    isAxialPolymatrixHexConnected,
    normalizeAxialShapeKey,
    punctAxialCoord,
    rotatePolymatrixHex60,
    translatePolymatrixHexToOrigin,
    withAxialRolePalette,
    withPolymatrixPlayerPalette,
} from "../../common/hexPolymatrix.js";
import { isPunctFootprintCell } from "../../common/hexPolyToLintels.js";
import type { PunctGraph } from "./graph.js";
import type { DotRole, PieceCode, PieceTemplate } from "./types.js";

/** Canonical punct cell glyph id in templates (render uses per-player legend keys). */
export const PUNCT_DOT_GLYPH = "PUNCT_DOT";

/** Polymatrix legend key — `bestContrast` uses player palette as `bg`. */
export function punctDotLegendKey(player: 1 | 2): string {
    return `${PUNCT_DOT_GLYPH}_${player}`;
}

const punctDesc = (): PolymatrixHexCell => ({ fill: 1, glyph: PUNCT_DOT_GLYPH });

const minor = 1 as const;

/** Canonical pointy-axial templates at orient 0 (punct role on the PÜNCT dot). */
export const PIECE_TEMPLATES: Record<PieceCode, PieceTemplate> = {
    T: {
        code: "T",
        canBridge: false,
        matrix: [
            [0, 0, punctDesc()],
            [-1, 1, minor],
            [0, 1, minor],
        ],
    },
    SC: {
        code: "SC",
        canBridge: true,
        matrix: [
            [0, 0, minor],
            [1, 0, punctDesc()],
            [2, 0, minor],
        ],
    },
    SE: {
        code: "SE",
        canBridge: true,
        matrix: [
            [0, 0, minor],
            [1, 0, minor],
            [2, 0, punctDesc()],
        ],
    },
    AM: {
        code: "AM",
        canBridge: true,
        matrix: [
            [-1, 0, minor],
            [0, 0, punctDesc()],
            [1, -1, minor],
        ],
    },
    AL: {
        code: "AL",
        canBridge: true,
        matrix: [
            [-1, 0, punctDesc()],
            [0, 0, minor],
            [1, -1, minor],
        ],
    },
    AR: {
        code: "AR",
        canBridge: true,
        matrix: [
            [-1, 0, minor],
            [0, 0, minor],
            [1, -1, punctDesc()],
        ],
    },
};

export function initialStash(): PieceCode[] {
    const s: PieceCode[] = [];
    for (let i = 0; i < 6; i++) {
        s.push("T");
    }
    for (let i = 0; i < 2; i++) {
        s.push("SC");
    }
    for (let i = 0; i < 4; i++) {
        s.push("SE");
    }
    for (let i = 0; i < 2; i++) {
        s.push("AM");
    }
    for (let i = 0; i < 2; i++) {
        s.push("AR");
    }
    for (let i = 0; i < 2; i++) {
        s.push("AL");
    }
    return s;
}

function punctPolymatrixCell(): PolymatrixHexCell {
    return punctDesc();
}

export function rotatedAxialTemplate(code: PieceCode, orient: number): PolymatrixHex {
    const base = clonePolymatrixHex(PIECE_TEMPLATES[code].matrix);
    const steps = ((orient % 6) + 6) % 6;
    if (steps === 0) {
        return base;
    }
    const [pq, pr] = punctAxialCoord(base);
    return rotatePolymatrixHex60(base, steps, pq, pr);
}

const distinctOrientsCache = new Map<PieceCode, number[]>();

/**
 * Distinct staging indices: rotate the template 0…5 steps around its punct cell;
 * keep entries whose normalized `(q,r, role)` triples are unique (punct vs minor matters).
 */
export function discoverAxialDistinctOrients(code: PieceCode): readonly number[] {
    const seen = new Map<string, number>();
    for (let step = 0; step < 6; step++) {
        const m = rotatedAxialTemplate(code, step);
        if (m.length !== 3 || !isAxialPolymatrixHexConnected(m)) {
            continue;
        }
        const key = normalizeAxialShapeKey(m);
        if (!seen.has(key)) {
            seen.set(key, step);
        }
    }
    return [...seen.values()].sort((a, b) => a - b);
}

export function distinctOrients(code: PieceCode): readonly number[] {
    let list = distinctOrientsCache.get(code);
    if (list === undefined) {
        list = [...discoverAxialDistinctOrients(code)];
        distinctOrientsCache.set(code, list);
    }
    return list;
}

/** @deprecated Use `discoverAxialDistinctOrients` */
export const discoverStagingDisplayOrients = discoverAxialDistinctOrients;

export function normalizeOrient(code: PieceCode, orient: number): number {
    const o = ((orient % 6) + 6) % 6;
    const want = normalizeAxialShapeKey(rotatedAxialTemplate(code, o));
    for (const d of distinctOrients(code)) {
        if (normalizeAxialShapeKey(rotatedAxialTemplate(code, d)) === want) {
            return d;
        }
    }
    const list = distinctOrients(code);
    return list[o % list.length] ?? list[0] ?? 0;
}

export function stepOrient(code: PieceCode, orient: number, delta: 1 | -1): number {
    const list = distinctOrients(code);
    const canon = normalizeOrient(code, orient);
    const idx = list.indexOf(canon);
    const next = list[(idx + delta + list.length) % list.length]!;
    return next;
}

/** Next distinct orient in `delta` direction that appears in `legal` (skips illegal holds). */
export function stepOrientAmongLegal(
    code: PieceCode,
    orient: number,
    delta: 1 | -1,
    legal: readonly number[],
): number {
    if (legal.length === 0) {
        return normalizeOrient(code, orient);
    }
    if (legal.length === 1) {
        return legal[0]!;
    }
    const list = distinctOrients(code);
    const legalSet = new Set(legal.map((o) => normalizeOrient(code, o)));
    let idx = list.indexOf(normalizeOrient(code, orient));
    if (idx < 0) {
        idx = 0;
    }
    for (let i = 0; i < list.length; i++) {
        idx = (idx + delta + list.length) % list.length;
        const candidate = list[idx]!;
        if (legalSet.has(candidate)) {
            return candidate;
        }
    }
    return legal[0]!;
}

export interface PieceDot {
    cell: string;
    role: DotRole;
    matrixX: number;
    matrixY: number;
}

function footprintMatrixForPlacement(
    graph: PunctGraph,
    code: PieceCode,
    orient: number,
    punctCell: string,
): Polymatrix | undefined {
    const dots = pieceDots(graph, code, orient, punctCell);
    if (dots.length !== 3) {
        return undefined;
    }
    return footprintFromDots(
        dots.map((d) => ({ matrixX: d.matrixX, matrixY: d.matrixY, role: d.role })),
        punctPolymatrixCell,
    );
}

/** Board cells occupied by a piece with PÜNCT at `punctCell`. */
export function pieceDots(
    graph: PunctGraph,
    code: PieceCode,
    orient: number,
    punctCell: string,
): PieceDot[] {
    const cells = rotatedAxialTemplate(code, orient);
    return axialTemplateToBoardDots(graph, cells, punctCell);
}

export function pieceCellsSorted(dots: PieceDot[]): [string, string, string] | undefined {
    if (dots.length !== 3) {
        return undefined;
    }
    const punct = dots.find((d) => d.role === "punct")?.cell;
    const minors = dots.filter((d) => d.role === "minor").map((d) => d.cell).sort();
    if (punct === undefined || minors.length !== 2) {
        return undefined;
    }
    return [punct, minors[0]!, minors[1]!];
}

export function canBridge(code: PieceCode): boolean {
    return PIECE_TEMPLATES[code].canBridge;
}

export function classifyBridgeDots(
    graph: PunctGraph,
    dots: PieceDot[],
): { ends: [PieceDot, PieceDot]; middle: PieceDot } | undefined {
    if (dots.length !== 3) {
        return undefined;
    }
    let bestDist = -1;
    let ends: [PieceDot, PieceDot] | undefined;
    for (let i = 0; i < 3; i++) {
        for (let j = i + 1; j < 3; j++) {
            const a = dots[i]!;
            const b = dots[j]!;
            const path = graph.path(a.cell, b.cell);
            const dist = path === null ? 0 : path.length - 1;
            if (dist > bestDist) {
                bestDist = dist;
                ends = [a, b];
            }
        }
    }
    if (ends === undefined) {
        return undefined;
    }
    const middle = dots.find((d) => d.cell !== ends[0].cell && d.cell !== ends[1].cell);
    if (middle === undefined) {
        return undefined;
    }
    return { ends, middle };
}

export const PUNCT_DOT_GLYPH_SCALE = 0.5;

export function punctDotGlyph(playerPalette: 1 | 2): Glyph {
    return {
        name: "piece-borderless",
        colour: { func: "bestContrast", bg: playerPalette, fg: ["#000000", "#ffffff"] },
        scale: PUNCT_DOT_GLYPH_SCALE,
    };
}

export function stashLegendKey(player: 1 | 2, code: PieceCode): string {
    return `M${player}${code}`;
}

export function parseStashLegendKey(key: string): { player: 1 | 2; code: PieceCode } | undefined {
    const m = /^M([12])(T|SC|SE|AM|AR|AL)$/.exec(key);
    if (m === null) {
        return undefined;
    }
    return { player: Number(m[1]) as 1 | 2, code: m[2] as PieceCode };
}

export function matrixForStashLegend(code: PieceCode, playerPalette: 1 | 2): PolymatrixHex {
    return translatePolymatrixHexToOrigin(
        withAxialRolePalette(
            rotatedAxialTemplate(code, 0),
            punctDotLegendKey(playerPalette),
            playerPalette,
        ),
    );
}

export function matrixForRender(
    code: PieceCode,
    orient: number,
    playerPalette: 1 | 2,
): PolymatrixHex {
    return translatePolymatrixHexToOrigin(
        withAxialRolePalette(
            rotatedAxialTemplate(code, orient),
            punctDotLegendKey(playerPalette),
            playerPalette,
        ),
    );
}

export function matrixBoardOrigin(
    graph: PunctGraph,
    code: PieceCode,
    orient: number,
    punctCell: string,
): { anchorCol: number; anchorRow: number } {
    const dots = pieceDots(graph, code, orient, punctCell);
    const punct = dots.find((d) => d.role === "punct");
    if (punct === undefined) {
        const [pCol, pRow] = graph.algebraic2coords(punctCell);
        return { anchorCol: pCol, anchorRow: pRow };
    }
    let minMx = punct.matrixX;
    let minMy = punct.matrixY;
    for (const d of dots) {
        minMx = Math.min(minMx, d.matrixX);
        minMy = Math.min(minMy, d.matrixY);
    }
    const [pCol, pRow] = graph.algebraic2coords(punctCell);
    return {
        anchorCol: pCol - (punct.matrixX - minMx),
        anchorRow: pRow - (punct.matrixY - minMy),
    };
}

export function isPunctMatrixCell(matrix: Polymatrix, mx: number, my: number): boolean {
    return isPunctFootprintCell(matrix, mx, my);
}

export function flatCellPoly(
    code: PieceCode,
    orient: number,
    matrixX: number,
    matrixY: number,
    playerPalette: 1 | 2,
    graph: PunctGraph,
    punctCell: string,
): Polymatrix {
    const raw = footprintMatrixForPlacement(graph, code, orient, punctCell);
    const row = raw?.[matrixY];
    const cell = row?.[matrixX] ?? 0;
    const val: PolymatrixHexCell | 0 =
        cellRoleFromPolymatrix(cell) === "punct"
            ? { fill: playerPalette, glyph: punctDotLegendKey(playerPalette) }
            : cellRoleFromPolymatrix(cell) === "minor"
              ? { fill: playerPalette }
              : 0;
    return [[val]];
}

/** Footprint for lintel expansion at a known placement (board render). */
export function placementFootprint(
    graph: PunctGraph,
    code: PieceCode,
    orient: number,
    punctCell: string,
    playerPalette: 1 | 2,
): Polymatrix | undefined {
    const raw = footprintMatrixForPlacement(graph, code, orient, punctCell);
    if (raw === undefined) {
        return undefined;
    }
    return withPolymatrixPlayerPalette(raw, punctDotLegendKey(playerPalette), playerPalette);
}
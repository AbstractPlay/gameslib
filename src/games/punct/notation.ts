import type { PunctGraph } from "./graph.js";
import { pieceCellsSorted, pieceDots } from "./pieces.js";
import type { PieceCode, PlacedPiece } from "./types.js";

const CODE_RE = /^(T|SC|SE|AM|AR|AL)$/;

export interface ParsedPlace {
    kind: "place";
    code: PieceCode;
    punct: string;
    minorA: string;
    minorB: string;
}

export interface ParsedMove {
    kind: "move";
    code: PieceCode;
    fromPunct: string;
    toPunct: string;
    minorA: string;
    minorB: string;
}

export type ParsedPunctMove = ParsedPlace | ParsedMove;

function normCell(c: string): string {
    return c.trim().toLowerCase();
}

export function parsePunctMove(m: string): ParsedPunctMove | undefined {
    const s = m.replace(/\s+/g, "");
    if (s.length === 0) {
        return undefined;
    }
    const at = s.indexOf("@");
    if (at < 1) {
        return undefined;
    }
    const code = s.slice(0, at);
    if (!CODE_RE.test(code)) {
        return undefined;
    }
    const rest = s.slice(at + 1);
    const parts = rest.split("/").map(normCell);
    if (parts.length !== 3) {
        return undefined;
    }
    const gt = parts[0]!.indexOf(">");
    if (gt < 0) {
        return {
            kind: "place",
            code: code as PieceCode,
            punct: parts[0]!,
            minorA: parts[1]!,
            minorB: parts[2]!,
        };
    }
    const fromPunct = parts[0]!.slice(0, gt);
    const toPunct = parts[0]!.slice(gt + 1);
    if (fromPunct.length === 0 || toPunct.length === 0) {
        return undefined;
    }
    return {
        kind: "move",
        code: code as PieceCode,
        fromPunct,
        toPunct,
        minorA: parts[1]!,
        minorB: parts[2]!,
    };
}

const STAGE_RE = /^(T|SC|SE|AM|AR|AL)\/([0-5])$/;
const MOVE_SELECT_LEGACY_DASH_RE = /^(p\d+)-$/;
const MOVE_SELECT_LEGACY_ORIENT_RE = /^(p\d+)\/([0-5])$/;
const MOVE_SELECT_PENDING_RE = /^(T|SC|SE|AM|AR|AL)@([a-z]+\d+)>$/;
const MOVE_SELECT_ORIENT_RE = /^(T|SC|SE|AM|AR|AL)@([a-z]+\d+)\/([0-5])$/;

/** Partial move while rotating a stash piece (`T/2`). */
export function formatStagingMove(code: PieceCode, orient: number): string {
    return `${code}/${orient}`;
}

/** Partial move after picking a board piece (`AL@h14>` — destination not chosen yet). */
export function formatMoveSelectPending(piece: PlacedPiece): string {
    return `${piece.code}@${piece.punct}>`;
}

/** Partial move while reorienting a selected board piece (`AL@h14/2`). */
export function formatMoveSelectPartial(piece: PlacedPiece, orient: number): string {
    return `${piece.code}@${piece.punct}/${orient}`;
}

export function parseMoveSelectPartial(
    m: string,
    onBoard?: PlacedPiece[],
): { id: string; orient?: number } | undefined {
    const s = m.replace(/\s+/g, "");
    const legacyDash = MOVE_SELECT_LEGACY_DASH_RE.exec(s);
    if (legacyDash !== null) {
        return { id: legacyDash[1]! };
    }
    const legacyOrient = MOVE_SELECT_LEGACY_ORIENT_RE.exec(s);
    if (legacyOrient !== null) {
        return { id: legacyOrient[1]!, orient: Number(legacyOrient[2]) };
    }
    const pending = MOVE_SELECT_PENDING_RE.exec(s);
    if (pending !== null) {
        const code = pending[1] as PieceCode;
        const fromPunct = normCell(pending[2]!);
        const piece = onBoard?.find((p) => p.code === code && p.punct === fromPunct);
        if (piece === undefined) {
            return undefined;
        }
        return { id: piece.id };
    }
    const orientHit = MOVE_SELECT_ORIENT_RE.exec(s);
    if (orientHit !== null) {
        const code = orientHit[1] as PieceCode;
        const fromPunct = normCell(orientHit[2]!);
        const piece = onBoard?.find((p) => p.code === code && p.punct === fromPunct);
        if (piece === undefined) {
            return undefined;
        }
        return { id: piece.id, orient: Number(orientHit[3]) };
    }
    return undefined;
}

/** Board glyph keys from punct render (`Ip3_i12`, `Is…`, flat `Fp3_i12`). */
export function parseBoardPieceGlyph(
    glyph: string,
): { pieceId: string; cell: string } | undefined {
    const hit = /^(I|Is|F)(p\d+)_(.+)$/i.exec(glyph);
    if (hit === null) {
        return undefined;
    }
    return { pieceId: hit[2]!, cell: normCell(hit[3]!) };
}

export function parseStagingMove(m: string): { code: PieceCode; orient: number } | undefined {
    const hit = STAGE_RE.exec(m.replace(/\s+/g, ""));
    if (hit === null) {
        return undefined;
    }
    return { code: hit[1] as PieceCode, orient: Number(hit[2]) };
}

export function formatFromPiece(
    graph: PunctGraph,
    code: PieceCode,
    orient: number,
    punct: string,
    movePrefix?: { fromPunct: string },
): string | undefined {
    const dots = pieceDots(graph, code, orient, punct);
    if (dots.length !== 3) {
        return undefined;
    }
    const sorted = pieceCellsSorted(dots);
    if (sorted === undefined) {
        return undefined;
    }
    const [p, a, b] = sorted;
    const trip = movePrefix ? `${movePrefix.fromPunct}>${p}` : p;
    return `${code}@${trip}/${a}/${b}`;
}
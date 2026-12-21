import type { PolymatrixHex } from "../../common/polymatrixHexTypes.js";

export type playerid = 1 | 2;

export type PieceCode = "T" | "SC" | "SE" | "AM" | "AR" | "AL";

export const PIECE_CODES: readonly PieceCode[] = ["T", "SC", "SE", "AM", "AR", "AL"];

/** Template / notation only — not stored on the board column dots. */
export type DotRole = "punct" | "minor";

export interface PlacedPiece {
    id: string;
    code: PieceCode;
    owner: playerid;
    /** Algebraic cell of the PÜNCT dot. */
    punct: string;
    /** Rotations from canonical template (0–5, steps of 60°). */
    orient: number;
}

export interface StackDot {
    pieceId: string;
    owner: playerid;
    /**
     * 0-based lintel slot on this hex (display stack height − 1 once this dot is placed).
     * Shared across all three hexes of one placement.
     */
    level: number;
    /** Present only on the PÜNCT hex of the piece; omitted on minors. */
    punct?: true;
    /** Bridge middle hex with no support below (render adds spacers to match end height). */
    bridgeGap?: boolean;
}

export type RulesVariant = "basic" | "standard";

export interface PieceTemplate {
    code: PieceCode;
    matrix: PolymatrixHex;
    /** Whether this type may form a bridge (middle unsupported). */
    canBridge: boolean;
}
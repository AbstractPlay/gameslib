import type { PolymatrixHex } from "../../common/polymatrixHexTypes.js";

export type playerid = 1 | 2;

export type PieceCode = "T" | "SC" | "SE" | "AM" | "AR" | "AL";

export const PIECE_CODES: readonly PieceCode[] = ["T", "SC", "SE", "AM", "AR", "AL"];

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
    role: DotRole;
    level: number;
    /** Bridge middle hex with no dot directly beneath at level−1 (render spacers). */
    bridgeGap?: boolean;
}

export type RulesVariant = "basic" | "standard";

export interface PieceTemplate {
    code: PieceCode;
    matrix: PolymatrixHex;
    /** Whether this type may form a bridge (middle unsupported). */
    canBridge: boolean;
}
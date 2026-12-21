import type { StackDot } from "./types.js";

/** Normalizes saved dots (legacy `role: "minor"|"punct"`) into compact form. */
export function normalizeStackDot(raw: StackDot | (StackDot & { role?: string })): StackDot {
    const legacy = raw as StackDot & { role?: "punct" | "minor" };
    const punct = raw.punct === true || legacy.role === "punct";
    const out: StackDot = {
        pieceId: raw.pieceId,
        owner: raw.owner,
        level: raw.level,
    };
    if (punct) {
        out.punct = true;
    }
    if (raw.bridgeGap === true) {
        out.bridgeGap = true;
    }
    return out;
}

/** Compact wire form: omit default-minor; only `punct` and `bridgeGap` when set. */
export function compactStackDot(dot: StackDot): StackDot {
    const out: StackDot = { pieceId: dot.pieceId, owner: dot.owner, level: dot.level };
    if (dot.punct === true) {
        out.punct = true;
    }
    if (dot.bridgeGap === true) {
        out.bridgeGap = true;
    }
    return out;
}

export function isPunctDot(dot: StackDot): boolean {
    return dot.punct === true;
}
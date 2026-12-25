import type { StackDot } from "./types.js";

/**
 * Per-hex **height**: slots in the isometric stack for one board cell —
 * invisible bridge spacers plus piece lintels (matches `buildPunctRender`).
 *
 * Per dot: `StackDot.level + 1` equals this dot’s slot index top-inclusive height.
 * `StackModel.columnDotCount` counts stored dots only (no spacers).
 */
export function columnDisplayHeight(col: readonly StackDot[]): number {
    let h = 0;
    for (let stackIdx = 0; stackIdx < col.length; stackIdx++) {
        h += spacersBeforeDot(col, stackIdx, h, stackIdx >= col.length - 1);
        h++;
    }
    return h;
}

/** Invisible slots inserted before drawing `col[stackIdx]` at current display height `h`. */
export function spacersBeforeDot(
    col: readonly StackDot[],
    stackIdx: number,
    h: number,
    isTopOfColumn = stackIdx >= col.length - 1,
): number {
    const dot = col[stackIdx]!;
    // Bridge middle with a same-level dot above: no leading spacer (one placement plane).
    // If something stacks higher (e.g. level + 1), keep spacers so the bridge leg stays at `dot.level`.
    if (dot.bridgeGap === true && !isTopOfColumn) {
        const above = col[stackIdx + 1];
        if (above !== undefined && above.level === dot.level) {
            return 0;
        }
    }
    return Math.max(0, dot.level - h);
}
import type { PunctGraph } from "./graph.js";
import {
    canBridge,
    classifyBridgeDots,
    distinctOrients,
    pieceDots,
    type PieceDot,
} from "./pieces.js";
import type { StackModel } from "./stacks.js";
import type { PieceCode, PlacedPiece, StackDot, playerid } from "./types.js";

/** Triangles and other non-bridge pieces: same lintel on all three hexes or reject. */
function planUniformFootprintPlacement(
    stacks: StackModel,
    dots: PieceDot[],
    punctVacated: boolean,
    topAtPunct: StackDot | undefined,
    vacated: ReadonlySet<string> | undefined,
): StackPlacementPlan | undefined {
    const baseDisplay = (cell: string): number => stacks.displayHeight(cell);
    const anchor = Math.max(...dots.map((d) => baseDisplay(d.cell)));
    const footprintDisplay = dots.map((d) => {
        if (vacated?.has(d.cell) === true) {
            return Math.max(baseDisplay(d.cell), anchor);
        }
        return baseDisplay(d.cell);
    });
    const uniformDisplay = footprintDisplay.every((h) => h === footprintDisplay[0]);

    const stacked =
        topAtPunct !== undefined ||
        punctVacated ||
        footprintDisplay.some((h) => h > 0) ||
        !stacks.surfaceFree(dots.map((d) => d.cell));

    if (!stacked) {
        if (!uniformDisplay || footprintDisplay[0]! !== 0) {
            return undefined;
        }
        return { level: 0, stacked: false };
    }

    if (!uniformDisplay) {
        return undefined;
    }

    const level = footprintDisplay[0]!;
    if (!dots.every((d) => baseDisplay(d.cell) >= level)) {
        return undefined;
    }

    return { level, stacked: level > 0 };
}

/** Bridge ends must share column height after vacating (both ends may rest on the same underlying piece). */
function bridgeLintelLevel(endBase: [number, number]): number | undefined {
    if (endBase[0] !== endBase[1]) {
        return undefined;
    }
    return endBase[0];
}

export interface StackPlacementOptions {
    /** Cells the moving piece vacates (PÜNCT may slide onto its own former footprint). */
    vacatedFootprint?: ReadonlySet<string>;
    vacatedPieceId?: string;
}

export function vacatedStackOptions(graph: PunctGraph, piece: PlacedPiece): StackPlacementOptions {
    return vacatedFootprintForBoardSlide(graph, piece);
}

/** Cells cleared when the piece slides from `fromPunct` (preview may already show it at the destination). */
export function vacatedFootprintForBoardSlide(
    graph: PunctGraph,
    piece: PlacedPiece,
    fromPunct?: string,
    fromOrient?: number,
): StackPlacementOptions {
    const slideOrigin = fromPunct ?? piece.punct;
    const slidingFromElsewhere = fromPunct !== undefined && fromPunct !== piece.punct;
    if (slidingFromElsewhere && fromOrient === undefined) {
        return { vacatedPieceId: piece.id };
    }
    const slideOrient = slidingFromElsewhere ? fromOrient! : piece.orient;
    return {
        vacatedFootprint: new Set(
            pieceDots(graph, piece.code, slideOrient, slideOrigin).map((d) => d.cell),
        ),
        vacatedPieceId: piece.id,
    };
}

export function orientFromCells(
    graph: PunctGraph,
    code: PieceCode,
    punct: string,
    minorA: string,
    minorB: string,
): number | undefined {
    const want = new Set([minorA, minorB]);
    for (let o = 0; o < 6; o++) {
        const dots = pieceDots(graph, code, o, punct);
        const minors = dots.filter((d) => d.role === "minor").map((d) => d.cell);
        if (minors.length === 2 && want.has(minors[0]!) && want.has(minors[1]!)) {
            return o;
        }
    }
    return undefined;
}

export function dotsPlayable(graph: PunctGraph, cells: string[]): boolean {
    for (const c of cells) {
        if (!graph.isPlayable(c)) {
            return false;
        }
    }
    return true;
}

export function centrePlacementAllowed(
    centerZone: Set<string>,
    cells: string[],
    standardRules: boolean,
    basicFirstWhite: boolean,
): boolean {
    if (!standardRules && !basicFirstWhite) {
        return true;
    }
    for (const c of cells) {
        if (centerZone.has(c)) {
            return false;
        }
    }
    return true;
}

/** True when punct move along line from old punct to new punct. */
export function punctOnLine(graph: PunctGraph, from: string, to: string): boolean {
    return graph.lineBetween(from, to) !== undefined;
}

export interface StackPlacementPlan {
    /**
     * 0-based lintel slot shared by every hex of the footprint (one flat height).
     * Bridge middles use spacers ({@link StackPlacementPlan.bridgeGapCell}) so the
     * piece is never tilted across different column/display heights.
     */
    level: number;
    stacked: boolean;
    /** Middle hex with no support below (bridge). */
    bridgeGapCell?: string;
}

/**
 * Validates stack/bridge placement. Invariant: all footprint hexes share one lintel
 * {@link StackPlacementPlan.level}; bridges only differ by spacer dots under the gap cell.
 */
export function planStackPlacement(
    graph: PunctGraph,
    stacks: StackModel,
    code: PieceCode,
    owner: playerid,
    orient: number,
    punct: string,
    options?: StackPlacementOptions,
): StackPlacementPlan | undefined {
    const dots = pieceDots(graph, code, orient, punct);
    if (dots.length !== 3 || !dotsPlayable(graph, dots.map((d) => d.cell))) {
        return undefined;
    }

    const punctDot = dots.find((d) => d.role === "punct");
    if (punctDot === undefined) {
        return undefined;
    }

    const topAtPunct = stacks.topDot(punctDot.cell);
    const punctVacated = options?.vacatedFootprint?.has(punctDot.cell) === true;

    if (topAtPunct !== undefined && topAtPunct.owner !== owner) {
        return undefined;
    }
    if (topAtPunct === undefined && stacks.columnDotCount(punctDot.cell) === 0 && !punctVacated) {
        const footprintCells = dots.map((d) => d.cell);
        if (!stacks.surfaceFree(footprintCells) && !(punctVacated && !stacks.surfaceFree(footprintCells))) {
            if (!punctVacated) {
                const vacatedOk =
                    options?.vacatedFootprint !== undefined &&
                    footprintCells.some((c) => options.vacatedFootprint!.has(c));
                if (!vacatedOk && !stacks.surfaceFree(footprintCells)) {
                    return undefined;
                }
            }
        }
    }

    const vacated = options?.vacatedFootprint;

    if (!canBridge(code)) {
        return planUniformFootprintPlacement(
            stacks,
            dots,
            punctVacated,
            topAtPunct,
            vacated,
        );
    }

    const bridgeShape = classifyBridgeDots(graph, dots);
    if (bridgeShape === undefined) {
        return undefined;
    }
    const { ends, middle } = bridgeShape;
    const baseDisplay = (cell: string): number => stacks.displayHeight(cell);
    const endCells = [ends[0].cell, ends[1].cell] as [string, string];
    const endBase = endCells.map(baseDisplay) as [number, number];
    const lintelAnchor = Math.max(endBase[0], endBase[1]);
    const midBase = baseDisplay(middle.cell);
    let midDisplay = midBase;
    if (vacated?.has(middle.cell) === true) {
        midDisplay = Math.max(midBase, lintelAnchor);
    }

    const footprintDisplay = dots.map((d) => {
        if (vacated?.has(d.cell) === true) {
            return Math.max(baseDisplay(d.cell), lintelAnchor);
        }
        return baseDisplay(d.cell);
    });
    const uniformDisplay = footprintDisplay.every((h) => h === footprintDisplay[0]);

    const resolveEndTop = (cell: string): StackDot | undefined => {
        const top = stacks.topDot(cell);
        if (top !== undefined) {
            return top;
        }
        if (vacated?.has(cell) === true && options?.vacatedPieceId !== undefined) {
            const ghost: StackDot = {
                pieceId: options.vacatedPieceId,
                owner,
                level: 0,
            };
            if (cell === punctDot.cell) {
                ghost.punct = true;
            }
            return ghost;
        }
        return undefined;
    };
    const endTops = [resolveEndTop(ends[0].cell), resolveEndTop(ends[1].cell)];

    const stacked =
        topAtPunct !== undefined ||
        punctVacated ||
        footprintDisplay.some((h) => h > 0) ||
        !stacks.surfaceFree(dots.map((d) => d.cell));

    if (!stacked) {
        if (!uniformDisplay || footprintDisplay[0]! !== 0) {
            return undefined;
        }
        return { level: 0, stacked: false };
    }

    const uniformLevel = uniformDisplay ? footprintDisplay[0]! : undefined;
    if (
        uniformLevel !== undefined &&
        dots.every((d) => baseDisplay(d.cell) >= uniformLevel) &&
        midBase >= uniformLevel &&
        midDisplay === uniformLevel &&
        endTops[0] !== undefined &&
        endTops[1] !== undefined
    ) {
        return { level: uniformLevel, stacked: uniformLevel > 0 };
    }

    const bridgeLevel = bridgeLintelLevel(endBase);
    if (bridgeLevel === undefined) {
        return undefined;
    }
    if (endTops[0] === undefined || endTops[1] === undefined) {
        return undefined;
    }
    if (midDisplay >= bridgeLevel) {
        return undefined;
    }

    return { level: bridgeLevel, stacked: true, bridgeGapCell: middle.cell };
}

/** Orientations that keep the footprint on the board and pass stack rules for a board slide. */
export function legalBoardMoveOrients(
    graph: PunctGraph,
    stacks: StackModel,
    piece: PlacedPiece,
    player: playerid,
    fromPunct?: string,
    toPunct?: string,
    fromOrient?: number,
): number[] {
    const origin = fromPunct ?? piece.punct;
    const vacated = vacatedFootprintForBoardSlide(graph, piece, fromPunct, fromOrient);
    const out: number[] = [];
    for (const orient of distinctOrients(piece.code)) {
        if (toPunct !== undefined) {
            if (!punctOnLine(graph, origin, toPunct)) {
                continue;
            }
            const dots = pieceDots(graph, piece.code, orient, toPunct);
            if (!dotsPlayable(graph, dots.map((d) => d.cell))) {
                continue;
            }
            const tmpStacks = stacks.cloneWithoutPiece(piece.id);
            const plan = planStackPlacement(
                graph,
                tmpStacks,
                piece.code,
                player,
                orient,
                toPunct,
                vacated,
            );
            if (plan === undefined) {
                continue;
            }
            out.push(orient);
        } else if (legalMovePunctTargets(graph, stacks, piece, orient, player, fromPunct).length > 0) {
            out.push(orient);
        }
    }
    return out;
}

/** Playable PÜNCT landing cells for a board piece (any legal orientation at each destination). */
export function legalMovePunctTargets(
    graph: PunctGraph,
    stacks: StackModel,
    piece: PlacedPiece,
    _orient: number,
    player: playerid,
    fromPunct?: string,
    fromOrient?: number,
): string[] {
    const origin = fromPunct ?? piece.punct;
    const vacated = vacatedFootprintForBoardSlide(graph, piece, fromPunct, fromOrient);
    const out: string[] = [];
    for (const dest of graph.punctRayTargets(origin)) {
        if (!punctOnLine(graph, origin, dest)) {
            continue;
        }
        let legal = false;
        for (const orient of distinctOrients(piece.code)) {
            const dots = pieceDots(graph, piece.code, orient, dest);
            if (!dotsPlayable(graph, dots.map((d) => d.cell))) {
                continue;
            }
            const tmpStacks = stacks.cloneWithoutPiece(piece.id);
            if (
                planStackPlacement(
                    graph,
                    tmpStacks,
                    piece.code,
                    player,
                    orient,
                    dest,
                    vacated,
                ) !== undefined
            ) {
                legal = true;
                break;
            }
        }
        if (legal) {
            out.push(dest);
        }
    }
    return out;
}
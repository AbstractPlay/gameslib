import type { PunctGraph } from "./graph.js";
import { canBridge, classifyBridgeDots, pieceDots } from "./pieces.js";
import type { StackModel } from "./stacks.js";
import type { PieceCode, PlacedPiece, StackDot, playerid } from "./types.js";

export interface StackPlacementOptions {
    /** Cells the moving piece vacates (PÜNCT may slide onto its own former footprint). */
    vacatedFootprint?: ReadonlySet<string>;
    vacatedPieceId?: string;
}

export function vacatedStackOptions(graph: PunctGraph, piece: PlacedPiece): StackPlacementOptions {
    return {
        vacatedFootprint: new Set(
            pieceDots(graph, piece.code, piece.orient, piece.punct).map((d) => d.cell),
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
    /** Unified level for all three hexes of the piece. */
    level: number;
    stacked: boolean;
    /** Middle cell of a bridge (unsupported at level−1). */
    bridgeGapCell?: string;
}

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
    const punctHeight = stacks.height(punctDot.cell);

    let level: number;
    let stacked: boolean;

    const punctVacated = options?.vacatedFootprint?.has(punctDot.cell) === true;

    if (topAtPunct === undefined && punctHeight === 0) {
        const footprintCells = dots.map((d) => d.cell);
        const surfaceFree = stacks.surfaceFree(footprintCells);
        if (punctVacated && !surfaceFree) {
            level = 1;
            stacked = true;
        } else {
            level = 0;
            stacked = false;
            if (!surfaceFree) {
                return undefined;
            }
        }
    } else if (topAtPunct !== undefined && topAtPunct.owner === owner) {
        level = punctHeight;
        stacked = true;
    } else {
        return undefined;
    }

    const bridgeShape = classifyBridgeDots(graph, dots);
    if (bridgeShape === undefined) {
        return undefined;
    }
    const { ends, middle } = bridgeShape;

    const resolveEndHeight = (cell: string): number => {
        if (cell === punctDot.cell && punctVacated) {
            return level;
        }
        return stacks.height(cell);
    };
    const resolveEndTop = (cell: string): StackDot | undefined => {
        const top = stacks.topDot(cell);
        if (top !== undefined) {
            return top;
        }
        if (
            cell === punctDot.cell &&
            punctVacated &&
            options?.vacatedPieceId !== undefined
        ) {
            return { pieceId: options.vacatedPieceId, owner, role: "punct", level: 0 };
        }
        return undefined;
    };
    const endHeights = [resolveEndHeight(ends[0].cell), resolveEndHeight(ends[1].cell)];
    const midHeight = stacks.height(middle.cell);
    const endTops = [resolveEndTop(ends[0].cell), resolveEndTop(ends[1].cell)];

    const uniformHeights = endHeights[0] === level && endHeights[1] === level && midHeight === level;

    if (!stacked) {
        if (!uniformHeights) {
            return undefined;
        }
        return { level, stacked: false };
    }

    if (uniformHeights) {
        return { level, stacked: true };
    }

    if (!canBridge(code)) {
        return undefined;
    }

    if (endHeights[0] !== level || endHeights[1] !== level) {
        return undefined;
    }
    if (endTops[0] === undefined || endTops[1] === undefined) {
        return undefined;
    }
    if (endTops[0].pieceId === endTops[1].pieceId) {
        return undefined;
    }
    if (midHeight >= level) {
        return undefined;
    }

    return { level, stacked: true, bridgeGapCell: middle.cell };
}

/** Playable PÜNCT landing cells for a board piece at the given orientation. */
export function legalMovePunctTargets(
    graph: PunctGraph,
    stacks: StackModel,
    piece: PlacedPiece,
    orient: number,
    player: playerid,
    fromPunct?: string,
): string[] {
    const origin = fromPunct ?? piece.punct;
    const out: string[] = [];
    for (const dest of graph.punctRayTargets(origin)) {
        if (!punctOnLine(graph, origin, dest)) {
            continue;
        }
        const dots = pieceDots(graph, piece.code, orient, dest);
        if (!dotsPlayable(graph, dots.map((d) => d.cell))) {
            continue;
        }
        const tmpStacks = stacks.cloneWithoutPiece(piece.id);
        const trialPlan = planStackPlacement(
            graph,
            tmpStacks,
            piece.code,
            player,
            orient,
            dest,
            vacatedStackOptions(graph, piece),
        );
        if (trialPlan !== undefined) {
            out.push(dest);
        }
    }
    return out;
}
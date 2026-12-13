/* eslint-disable @typescript-eslint/no-explicit-any */
import { RectGrid } from "./rectGrid.js";
import { StackSet} from "./stackset.js";
import { reviver, replacer, sortingReplacer } from "./serialization.js";
import { shuffle } from "./shuffle.js";
import { UserFacingError } from "./errors.js";
import { GipfGraph } from "../games/gipf/graph.js";
import { HexTriGraph, RhombilleEvenGraph, RESIDUEL_CARVED_BLOCKED, RESIDUEL_HEX_WIDTH, RESIDUEL_HEX_HEIGHT, normalizeHexMove, SnubSquareGraph, SquareOrthGraph, SquareDiagGraph, SquareGraph, Square3DGraph, SquareDirectedGraph, SquareFanoronaGraph, BaoGraph, SowingNoEndsGraph, RectTriGraph, BentTriGraph, StarGraph, starFrequencyFromWidth, starOuterSides, starSidesForCell, starSidesAdjacent, isStarYTripleValid, starHasYWin, starTouchedSides, starPickWitnessTriple, starBuildConnPath, starBuildConnPathForWin, HexMoonGraph, FracturedFlatGraph } from "./graphs/index.js";
import { wng } from "./namegenerator.js";
import { projectPoint, ptDistance, smallestDegreeDiff, normDeg, deg2rad, rad2deg, toggleFacing, calcBearing, matrixRectRot90, matrixRectRotN90, transposeRect, circle2poly, midpoint, distFromCircle, deg2dir, dir2deg, rotateFacing } from "./plotting.js";
import stringify from "json-stringify-deterministic";
import fnv from "fnv-plus";
import { columnLabels, indexToColumnLabel, columnLabelToIndex, generateColumnLabel } from "./columnLabels.js";
import type { GameRng } from "./rng.js";

export { columnLabels, indexToColumnLabel, columnLabelToIndex, generateColumnLabel };
export { GameRng } from "./rng.js";
export { gameApgamesT, gameApgamesUidKey } from "./game-apgames-t.js";
export { generateChallengeSeed, resolveChallengeSeed } from "./challenge-seed.js";
export { cloneState } from "./clone-state.js";
export { replayToStackIndex, assertReplayMatches } from "./replay.js";
export type { SoloReplayFactory } from "./replay.js";
export {
    formatChatLogEntries,
    formatChatLogEntryNodes,
    formatChatLogLine,
    applyChatPlayerNames,
    chatPlayerToken,
    normalizeEogReasonLeaf,
    resolveEogCatalogKey,
    findEogResult,
} from "./chat-log.js";
export type { ChatActorRef, ChatLogLine, ChatLogEntry, ChatLogTranslate, ChatLogCollectContext } from "./chat-log.js";
export {
    resolveRenderLabel,
    resolveRenderLabels,
    isStructuredRenderLabel,
} from "./render-label.js";
export type { RenderLabel, StructuredRenderLabel } from "./render-label.js";
export { isAPRenderComposite } from "./renderOutput.js";
export type { APRenderGameOutput } from "./renderOutput.js";
export type { FlagContext, GameFlag } from "./flags.js";
export {
    resolveVariantGroups,
    resolveSelection,
    isVariantSelectable,
    evaluateAvailability,
    validateVariantSelection,
    sanitizeVariantSelection,
    assertValidVariantSelection,
    resolveIncomingVariants,
} from "./variant-constraints.js";
export type {
    ResolveIncomingVariantsMode,
    VariantConstraintReason,
    VariantConstraintError,
    VariantAvailability,
    VariantSelectionState,
    ValidateVariantSelectionResult,
} from "./variant-constraints.js";
export type { SelectableUidDef } from "./selectable-uid-constraints.js";
export {
    resolveDisplayGroups,
    resolveDisplaySelection,
    isDisplaySelectable,
    evaluateDisplayAvailability,
    validateDisplaySelection,
    sanitizeDisplaySelection,
    assertValidDisplaySelection,
    resolveIncomingDisplays,
    expandLegacyDisplayIncoming,
    LEGACY_DISPLAY_EXPAND,
} from "./display-constraints.js";
export type {
    ResolveIncomingDisplaysMode,
    DisplayConstraintReason,
    DisplayConstraintError,
    DisplayAvailability,
    DisplaySelectionState,
    ValidateDisplaySelectionResult,
} from "./display-constraints.js";
export {
    isSimpleDisplayCycleGame,
    displayCycleSteps,
    nextDisplayCycleStep,
} from "./display-cycle.js";
export {
    resolveInputModeGroups,
    resolveInputModeSelection,
    isInputModeSelectable,
    evaluateInputModeAvailability,
    validateInputModeSelection,
    sanitizeInputModeSelection,
    assertValidInputModeSelection,
    resolveIncomingInputModes,
    sanitizeInputModeForGame,
} from "./input-mode-constraints.js";
export type {
    ResolveIncomingInputModesMode,
    InputModeConstraintReason,
    InputModeConstraintError,
    InputModeAvailability,
    InputModeSelectionState,
    ValidateInputModeSelectionResult,
} from "./input-mode-constraints.js";

export { RectGrid, StackSet, reviver, replacer, sortingReplacer, shuffle, UserFacingError, GipfGraph, HexTriGraph, RhombilleEvenGraph, RESIDUEL_CARVED_BLOCKED, RESIDUEL_HEX_WIDTH, RESIDUEL_HEX_HEIGHT, normalizeHexMove, SnubSquareGraph, SquareOrthGraph, SquareDiagGraph, SquareGraph, Square3DGraph, SquareDirectedGraph, SquareFanoronaGraph, BaoGraph, SowingNoEndsGraph, RectTriGraph, BentTriGraph, StarGraph, HexMoonGraph, FracturedFlatGraph, starFrequencyFromWidth, starOuterSides, starSidesForCell, starSidesAdjacent, isStarYTripleValid, starHasYWin, starTouchedSides, starPickWitnessTriple, starBuildConnPath, starBuildConnPathForWin, wng, projectPoint, ptDistance, smallestDegreeDiff, normDeg, deg2rad, rad2deg, toggleFacing, calcBearing, matrixRectRot90, matrixRectRotN90, transposeRect, circle2poly, midpoint, distFromCircle, dir2deg, deg2dir, rotateFacing };

export type DirectionCardinal = "N" | "E" | "S" | "W";
export type DirectionDiagonal = "NE" | "SE" | "SW" | "NW";
export type Direction = DirectionCardinal | DirectionDiagonal;

export const allDirections: Direction[] = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
export const diagDirections: DirectionDiagonal[] = ["NE", "SE", "SW", "NW"];
export const orthDirections: DirectionCardinal[] = ["N", "E", "S", "W"]
export const oppositeDirections: Map<Direction, Direction> = new Map([
    ["N", "S"], ["NE", "SW"], ["E", "W"], ["SE", "NW"],
    ["S", "N"], ["SW", "NE"], ["W", "E"], ["NW", "SE"]
]);

export interface IPoint {
    x: number;
    y: number;
}

export const intersects = (left: any[], right: any[]): boolean => {
    for (const l of left) {
        if (right.includes(l)) {
            return true;
        }
    }
    return false;
}

export const setsIntersect = (left: Set<any>, right: Set<any>): boolean => {
    for (const l of left) {
        if (right.has(l)) {
            return true;
        }
    }
    return false;
}

export const randomInt = (max: number, min = 1, rng?: GameRng): number => {
    if (rng !== undefined) {
        return rng.randomInt(max, min);
    }
    min = Math.ceil(min);
    max = Math.floor(max);
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

export const x2uid = (x: any): string => {
    fnv.seed("apgames");
    const hash = fnv.hash(stringify(x));
    return hash.hex();
}

export const partitionArray = (a: any[], size: number): any[][] =>
    Array.from(
        new Array(Math.ceil(a.length / size)),

        (_, i) => a.slice(i * size, i * size + size)
    );

export const coords2algebraic = (x: number, y: number, height: number, reverseNumbers = false): string => {
    const label = indexToColumnLabel(x);
    if (reverseNumbers) { return label + (y + 1).toString(); }
    return label + (height - y).toString();
}

export const algebraic2coords = (cell: string, height: number, reverseNumbers = false): [number, number] => {
    const match = cell.match(/^([a-z]+)(\d+)$/);
    if (match === null) {
        throw new Error(`The algebraic notation is invalid: ${cell}`);
    }
    const lets = match[1]; const nums = match[2];
    const x = columnLabelToIndex(lets);
    const y = parseInt(nums, 10);
    if ( (y === undefined) || (isNaN(y)) || nums === "" ) {
        throw new Error(`The row label is invalid: ${nums}`);
    }
    if (reverseNumbers) { return [x, y - 1]; }
    return [x, height - y];
}

// https://stackoverflow.com/questions/40929260/find-last-index-of-element-inside-array-by-certain-condition
export function findLastIndex<T>(array: Array<T>, predicate: (value: T, index: number, obj: T[]) => boolean): number {
    let l = array.length;
    while (l--) {
        if (predicate(array[l], l, array))
            return l;
    }
    return -1;
}

export function permute<T>(items: T[]): T[][] {
    if (items.length <= 1) {
        return [[...items]];
    }
    const result: T[][] = [];
    for (let i = 0; i < items.length; i++) {
        const rest = [...items.slice(0, i), ...items.slice(i + 1)];
        for (const tail of permute(rest)) {
            result.push([items[i], ...tail]);
        }
    }
    return result;
}

export function cartesianProduct(arrays: string[][]): string[][] {
    return arrays.reduce<string[][]>(
        (acc, curr) => acc.flatMap(prefix => curr.map(item => [...prefix, item])),
        [[]],
    );
}

export function mergePaths(a: string[], b: string[]): string[] {
    if (a.length === 0) {
        return [...b];
    }
    if (b.length === 0) {
        return [...a];
    }
    const maxOverlap = Math.min(a.length, b.length);
    for (let overlap = maxOverlap; overlap > 0; overlap--) {
        let match = true;
        for (let i = 0; i < overlap; i++) {
            if (a[a.length - overlap + i] !== b[i]) {
                match = false;
                break;
            }
        }
        if (match) {
            return [...a, ...b.slice(overlap)];
        }
    }
    return [...a, ...b];
}

import type { PendingAbility } from "./abilities.js";
import type { PlyValidationCtx } from "./moves.js";
import {
    DIVERSION_PREFIX,
    DISGUISE_PREFIX,
    DOUBLE_PREFIX,
    IMMIGRATION_FINISH_TOKEN,
    IMMIGRATION_PREFIX,
    INFORMANT_PREFIX,
    isRecruitHandSelection,
    isRecruiterHandSelection,
    parseActions,
    parseDiversionPartial,
    parseImmigrationSegment,
    parsePoliceSegment,
    parseRecruitSegment,
    parseRecruiterSegment,
    parseWakeSegment,
    plyStateAfterInProgress,
    POLICE_PREFIX,
    RECRUITER_PREFIX,
    RINGLEADER_PREFIX,
    WAKE_PREFIX,
    normaliseMove,
} from "./moves.js";
import { isOnBoard } from "./graph.js";
import { policeJumpsFrom } from "./police.js";
import { skipOptionalRingleaderPending } from "./ringleader.js";
import type { PlyState } from "./apply.js";
import type { playerid } from "./agents.js";
import type { IClickResult, IValidationResult } from "../_base.js";

/** Keep partial board preview when a click is rejected but the move box still holds a legal prefix. */
export function preserveInProgressClickPreview(
    result: IClickResult,
    move: string,
    validate: (m: string) => IValidationResult,
): void {
    const norm = normaliseMove(move);
    if (norm.length === 0) {
        return;
    }
    const base = validate(norm);
    if (!base.valid) {
        return;
    }
    result.canrender =
        base.canrender === true ||
        base.complete === 1 ||
        base.complete === 0 ||
        (base.complete === -1 && norm.length > 0);
    result.complete = base.complete;
}
import type { TypesByUid } from "./pool.js";
import { agentPieceKey } from "./glyphs.js";

function joinActions(actions: string[]): string {
    if (actions.length === 0) {
        return "";
    }
    return actions.join("; ");
}

function replaceLastAction(norm: string, segment: string): string {
    const actions = parseActions(norm);
    if (actions.length === 0) {
        return segment;
    }
    actions[actions.length - 1] = segment;
    return joinActions(actions);
}

function appendAction(norm: string, segment: string): string {
    const n = normaliseMove(norm);
    if (n.length === 0) {
        return segment;
    }
    return `${n}; ${segment}`;
}

function lastAction(norm: string): string | undefined {
    const actions = parseActions(norm);
    return actions[actions.length - 1];
}

/** Legend keys in hand areas match `agentPieceKey`; wire may also pass the hand uid. */
export function handIndexForPieceClick(
    piece: string,
    handUids: string[],
    typesByUid: TypesByUid,
    seat: playerid,
): number {
    const direct = handUids.indexOf(piece);
    if (direct >= 0) {
        return direct;
    }
    for (let i = 0; i < handUids.length; i++) {
        const uid = handUids[i]!;
        const type = typesByUid.get(uid)?.type;
        const key = agentPieceKey(seat, type, type === undefined ? "unknown" : "active");
        if (key === piece) {
            return i;
        }
    }
    return -1;
}

function completeRecruitSelection(
    ply: PlyState,
    norm: string,
    cell: string,
    graph: PlyValidationCtx["graph"],
): string | undefined {
    if (!isRecruitHandSelection(norm)) {
        return undefined;
    }
    const parsed = parseRecruitSegment(parseActions(norm)[0]!);
    if (parsed === undefined) {
        return undefined;
    }
    if (!isOnBoard(cell, graph) || ply.board.has(cell)) {
        return undefined;
    }
    return `recruit@${cell},${parsed.handIndex}`;
}

function completeRecruiterSelection(
    ply: PlyState,
    norm: string,
    cell: string,
    graph: PlyValidationCtx["graph"],
): string | undefined {
    if (!isRecruiterHandSelection(norm)) {
        return undefined;
    }
    const parsed = parseRecruiterSegment(lastAction(norm)!);
    if (parsed === undefined) {
        return undefined;
    }
    if (!isOnBoard(cell, graph) || ply.board.has(cell)) {
        return undefined;
    }
    return replaceLastAction(norm, `${RECRUITER_PREFIX}${cell},${parsed.handIndex}`);
}

function extendRecruitFromHandClick(
    ctx: PlyValidationCtx,
    norm: string,
    ply: PlyState,
    pending: PlyState["pendingAbility"],
    handIndex: number,
    cell: string,
    onBoard: boolean,
): string | undefined {
    const seat = ctx.currplayer;
    if (pending?.type === "recruiter") {
        if (onBoard && !ply.board.has(cell)) {
            if (isRecruiterHandSelection(norm)) {
                return replaceLastAction(norm, `${RECRUITER_PREFIX}${cell},${handIndex}`);
            }
            return appendAction(norm, `${RECRUITER_PREFIX}${cell},${handIndex}`);
        }
        if (!onBoard) {
            const segment = `${RECRUITER_PREFIX},${handIndex}`;
            if (isRecruiterHandSelection(norm)) {
                return replaceLastAction(norm, segment);
            }
            return appendAction(norm, segment);
        }
        return undefined;
    }
    if (pending !== undefined) {
        return undefined;
    }
    if (ctx.eliminated[seat - 1]) {
        return undefined;
    }
    if (onBoard && !ply.board.has(cell)) {
        if (norm.length === 0) {
            return `recruit@${cell},${handIndex}`;
        }
        if (isRecruitHandSelection(norm)) {
            return `recruit@${cell},${handIndex}`;
        }
        return undefined;
    }
    if (norm.length === 0 || isRecruitHandSelection(norm)) {
        return `recruit@,${handIndex}`;
    }
    return undefined;
}

function extendPoliceMove(
    ctx: PlyValidationCtx,
    norm: string,
    ply: PlyState,
    pending: Extract<PendingAbility, { type: "police" }>,
    cell: string,
): string | undefined {
    const start = pending.activatedAt;
    const last = lastAction(norm);
    let cells: string[] = [start];
    const existing = last !== undefined ? parsePoliceSegment(last) : undefined;
    if (existing !== undefined && existing.cells[0] === start) {
        cells = [...existing.cells];
    }
    const from = cells[cells.length - 1]!;
    const jumps = policeJumpsFrom(ply.board, ply.currplayer, from);
    if (!jumps.some((j) => j.land === cell)) {
        return undefined;
    }
    const nextCells = [...cells, cell];
    const segment = `${POLICE_PREFIX}${nextCells.join(",")}`;
    if (existing !== undefined) {
        return replaceLastAction(norm, segment);
    }
    return appendAction(norm, segment);
}

function extendImmigrationMove(norm: string, cell: string): string | undefined {
    const last = lastAction(norm);
    const existing = last !== undefined ? parseImmigrationSegment(last) : undefined;
    if (existing === undefined) {
        return appendAction(norm, `${IMMIGRATION_PREFIX}${cell}`);
    }
    if (existing.finished) {
        return undefined;
    }
    if (existing.cells.includes(cell)) {
        return undefined;
    }
    if (existing.cells.length >= 2) {
        return undefined;
    }
    return replaceLastAction(norm, `${IMMIGRATION_PREFIX}${existing.cells.join(",")},${cell}`);
}

function finishImmigrationMove(norm: string): string | undefined {
    const last = lastAction(norm);
    const existing = last !== undefined ? parseImmigrationSegment(last) : undefined;
    if (
        existing === undefined ||
        existing.finished ||
        existing.cells.length !== 1
    ) {
        return undefined;
    }
    return replaceLastAction(
        norm,
        `${IMMIGRATION_PREFIX}${existing.cells[0]!},${IMMIGRATION_FINISH_TOKEN}`,
    );
}

function extendDiversionMove(
    ply: PlyState,
    norm: string,
    cell: string,
): string | undefined {
    const last = lastAction(norm);
    const partial =
        last !== undefined ? parseDiversionPartial(last) : undefined;
    if (partial !== undefined && partial.to === undefined) {
        if (ply.board.has(cell)) {
            return undefined;
        }
        return replaceLastAction(norm, `${DIVERSION_PREFIX}${partial.from},${cell}`);
    }
    if (!ply.board.has(cell)) {
        return undefined;
    }
    return appendAction(norm, `${DIVERSION_PREFIX}${cell}`);
}

function appendWakeIfLegal(
    ctx: PlyValidationCtx,
    norm: string,
    ply: PlyState,
    cell: string,
): string | undefined {
    if (isRecruitHandSelection(norm) || isRecruiterHandSelection(norm)) {
        return undefined;
    }
    const actions = parseActions(norm);
    if (actions.some((a) => parseRecruitSegment(a) !== undefined)) {
        return undefined;
    }
    const wakeCells = actions
        .map((a) => parseWakeSegment(a)?.cell)
        .filter((c): c is string => c !== undefined);
    if (wakeCells.length >= 2) {
        return undefined;
    }
    if (wakeCells.includes(cell)) {
        return undefined;
    }
    const agent = ply.board.get(cell);
    if (agent === undefined || agent.faceUp || ctx.eliminated[agent.owner - 1]) {
        return undefined;
    }
    if (agent.owner !== ctx.currplayer) {
        return undefined;
    }
    if (wakeCells.length === 0) {
        return norm.length === 0 ? `${WAKE_PREFIX}${cell}` : undefined;
    }
    if (wakeCells.length === 1) {
        const sim: PlyState = {
            ...ply,
            board: ply.board,
            pendingAbility: ply.pendingAbility,
        };
        skipOptionalRingleaderPending(sim);
        if (sim.pendingAbility !== undefined) {
            return undefined;
        }
        return appendAction(norm, `${WAKE_PREFIX}${cell}`);
    }
    return undefined;
}

/** Build the next wire from a board or hand click; `undefined` if the click does not apply. */
export function extendSleepersClickMove(
    ctx: PlyValidationCtx,
    move: string,
    cell: string,
    opts: {
        handUids: string[];
        piece?: string;
        graph: PlyValidationCtx["graph"];
        onBoard: boolean;
    },
): string | undefined {
    const norm = normaliseMove(move);
    const ply = plyStateAfterInProgress(ctx, norm);
    const pending = ply.pendingAbility;

    if (isRecruitHandSelection(norm) && opts.onBoard) {
        const completed = completeRecruitSelection(ply, norm, cell, opts.graph);
        if (completed !== undefined) {
            return completed;
        }
    }
    if (isRecruiterHandSelection(norm) && opts.onBoard) {
        const completed = completeRecruiterSelection(ply, norm, cell, opts.graph);
        if (completed !== undefined) {
            return completed;
        }
    }

    if (opts.piece !== undefined) {
        const handIndex = handIndexForPieceClick(
            opts.piece,
            opts.handUids,
            ctx.typesByUid,
            ctx.currplayer,
        );
        if (handIndex >= 0) {
            const fromHand = extendRecruitFromHandClick(
                ctx,
                norm,
                ply,
                pending,
                handIndex,
                cell,
                opts.onBoard,
            );
            if (fromHand !== undefined) {
                return fromHand;
            }
        }
        if (!opts.onBoard) {
            return undefined;
        }
        // Board click: `piece` is often a board legend id, not a hand tile — fall through to wake / abilities.
    }

    const completedRecruit = completeRecruitSelection(ply, norm, cell, opts.graph);
    if (completedRecruit !== undefined) {
        return completedRecruit;
    }
    const completedRecruiter = completeRecruiterSelection(ply, norm, cell, opts.graph);
    if (completedRecruiter !== undefined) {
        return completedRecruiter;
    }

    if (!opts.onBoard || !isOnBoard(cell, opts.graph)) {
        return undefined;
    }

    if (pending !== undefined) {
        switch (pending.type) {
            case "informant":
                return appendAction(norm, `${INFORMANT_PREFIX}${cell}`);
            case "double":
                return appendAction(norm, `${DOUBLE_PREFIX}${cell}`);
            case "disguise":
                return appendAction(norm, `${DISGUISE_PREFIX}${cell}`);
            case "ringleader":
                return appendAction(norm, `${RINGLEADER_PREFIX}${cell}`);
            case "diversion":
                return extendDiversionMove(ply, norm, cell);
            case "immigration":
                if (!ply.board.has(cell)) {
                    return finishImmigrationMove(norm);
                }
                return extendImmigrationMove(norm, cell);
            case "police":
                return extendPoliceMove(ctx, norm, ply, pending, cell);
            case "recruiter": {
                if (isRecruiterHandSelection(norm)) {
                    return completeRecruiterSelection(ply, norm, cell, opts.graph);
                }
                return undefined;
            }
        }
    }

    return appendWakeIfLegal(ctx, norm, ply, cell);
}
import type { HexTriGraph } from "../../common/graphs/hextri.js";
import type { IValidationResult } from "../_base.js";
import type { BoardAgent, playerid } from "../sleepers.js";
import { isOnBoard } from "./graph.js";
import { drawFromBag } from "./pool.js";
import type { TypesByUid } from "./pool.js";
import {
    applyDiversionAction,
    applyInformantAction,
    applyDoubleAction,
    applyDisguiseAction,
    applyImmigrationAction,
    applyImmigrationActionProgress,
    applyPoliceAction,
    applyPoliceActionProgress,
    applyRecruiterAction,
    applyRingleaderAction,
    applyRecruitAction,
    applyWakeAction,
    plyStateFromGame,
    type PlyState,
} from "./apply.js";
import { skipOptionalRingleaderPending } from "./ringleader.js";
import {
    diversionRejectReason,
    disguiseRejectReason,
    doubleRejectReason,
    immigrationDeferPartialResolve,
    immigrationRejectReason,
    informantRejectReason,
    pendingAbilityFinishKey,
    recruiterRejectReason,
    ringleaderRejectReason,
} from "./abilities.js";
import { policeRejectReason } from "./police.js";
import i18next from "i18next";

/** Set by {@link validateWakePly} for {@link wakePlyCommittedSegmentCount}. */
let wakePlyCommittedSegmentCountCache = 0;

function recordWakePlyCommitted(committed: number, result: IValidationResult): IValidationResult {
    wakePlyCommittedSegmentCountCache = committed;
    return result;
}

/** How much of the current segment to replay when validation stops mid-wire. */
function wakePlyCommittedOnAbilityReject(sim: PlyState, key: string, segmentIndex: number): number {
    if (key === "apgames:validation.sleepers.FINISH_POLICE" && sim.pendingAbility?.type === "police") {
        return segmentIndex + 1;
    }
    return segmentIndex;
}

export const RECRUIT_PREFIX = "recruit@";
export const WAKE_PREFIX = "wake@";
export const DIVERSION_PREFIX = "diversion@";
export const INFORMANT_PREFIX = "informant@";
export const POLICE_PREFIX = "police@";
export const RECRUITER_PREFIX = "recruiter@";
export const IMMIGRATION_PREFIX = "immigration@";
export const DOUBLE_PREFIX = "double@";
export const DISGUISE_PREFIX = "disguise@";
export const RINGLEADER_PREFIX = "ringleader@";

export interface PlyValidationCtx {
    graph: HexTriGraph;
    currplayer: playerid;
    eliminated: boolean[];
    board: Map<string, BoardAgent>;
    hands: string[][];
    bags: string[][];
    typesByUid: TypesByUid;
    kills: number[];
    graveyard: Array<{ uid: string; owner: playerid; wasActive: boolean }>;
}

export interface ParsedRecruit {
    handIndex: number;
    cell: string;
}

export interface ParsedWake {
    cell: string;
}

/** Collapse whitespace; keep `; ` structure for multi-action plies. */
export function normaliseMove(m: string): string {
    return m
        .trim()
        .replace(/\s*;\s*/g, "; ")
        .replace(/\s+/g, " ")
        .replace(/; $/, "");
}

export function parseActions(norm: string): string[] {
    if (norm.length === 0) {
        return [];
    }
    return norm.split(";").map((s) => s.trim()).filter((s) => s.length > 0);
}

/** Parse `recruit@<cell>,<handIndex>`. */
export function isMainRecruitSegment(segment: string): boolean {
    const lower = segment.toLowerCase();
    return lower.startsWith(RECRUIT_PREFIX) && !lower.startsWith(RECRUITER_PREFIX);
}

export function parseRecruitSegment(segment: string): ParsedRecruit | undefined {
    if (!isMainRecruitSegment(segment)) {
        return undefined;
    }
    const rest = segment.slice(RECRUIT_PREFIX.length);
    const comma = rest.indexOf(",");
    if (comma < 0) {
        return undefined;
    }
    const cell = rest.slice(0, comma).trim().toLowerCase();
    const indexStr = rest.slice(comma + 1).trim();
    const handIndex = Number.parseInt(indexStr, 10);
    if (Number.isNaN(handIndex) || handIndex < 0) {
        return undefined;
    }
    return { handIndex, cell };
}

export function isRecruitHandSelection(norm: string): boolean {
    const actions = parseActions(norm);
    if (actions.length !== 1) {
        return false;
    }
    const parsed = parseRecruitSegment(actions[0]!);
    return parsed !== undefined && parsed.cell.length === 0;
}

export function parseWakeSegment(segment: string): ParsedWake | undefined {
    if (!segment.toLowerCase().startsWith(WAKE_PREFIX)) {
        return undefined;
    }
    const cell = segment.slice(WAKE_PREFIX.length).trim().toLowerCase();
    if (cell.length === 0 || cell.includes(",") || cell.includes(";")) {
        return undefined;
    }
    return { cell };
}

export interface ParsedDiversion {
    from: string;
    to?: string;
}

/** Parse `diversion@<from>` or `diversion@<from>,<to>` (incomplete wire for click building). */
export function parseDiversionPartial(segment: string): ParsedDiversion | undefined {
    if (!segment.toLowerCase().startsWith(DIVERSION_PREFIX)) {
        return undefined;
    }
    const rest = segment.slice(DIVERSION_PREFIX.length);
    const parts = rest
        .split(",")
        .map((p) => p.trim().toLowerCase())
        .filter((p) => p.length > 0);
    if (parts.length === 0 || parts.length > 2) {
        return undefined;
    }
    if (parts.length === 1) {
        return { from: parts[0]! };
    }
    return { from: parts[0]!, to: parts[1]! };
}

/** Parse complete `diversion@<from>,<to>`. */
export function parseDiversionSegment(segment: string): ParsedDiversion | undefined {
    const parsed = parseDiversionPartial(segment);
    if (parsed?.from === undefined || parsed.to === undefined) {
        return undefined;
    }
    return { from: parsed.from, to: parsed.to };
}

function isDiversionSegment(segment: string): boolean {
    return segment.toLowerCase().startsWith(DIVERSION_PREFIX);
}

function isInformantSegment(segment: string): boolean {
    return segment.toLowerCase().startsWith(INFORMANT_PREFIX);
}

function isPoliceSegment(segment: string): boolean {
    return segment.toLowerCase().startsWith(POLICE_PREFIX);
}

function isRecruiterSegment(segment: string): boolean {
    return segment.toLowerCase().startsWith(RECRUITER_PREFIX);
}

function isImmigrationSegment(segment: string): boolean {
    return segment.toLowerCase().startsWith(IMMIGRATION_PREFIX);
}

function isDoubleSegment(segment: string): boolean {
    return segment.toLowerCase().startsWith(DOUBLE_PREFIX);
}

function isDisguiseSegment(segment: string): boolean {
    return segment.toLowerCase().startsWith(DISGUISE_PREFIX);
}

function isRingleaderSegment(segment: string): boolean {
    return segment.toLowerCase().startsWith(RINGLEADER_PREFIX);
}

export interface ParsedRingleader {
    target: string;
}

/** Parse `ringleader@<cell>`. */
export function parseRingleaderSegment(segment: string): ParsedRingleader | undefined {
    if (!segment.toLowerCase().startsWith(RINGLEADER_PREFIX)) {
        return undefined;
    }
    const cell = segment.slice(RINGLEADER_PREFIX.length).trim().toLowerCase();
    if (cell.length === 0 || cell.includes(",") || cell.includes(";")) {
        return undefined;
    }
    return { target: cell };
}

export interface ParsedDouble {
    target: string;
}

export interface ParsedDisguise {
    target: string;
}

/** Parse `disguise@<cell>`. */
export function parseDisguiseSegment(segment: string): ParsedDisguise | undefined {
    if (!segment.toLowerCase().startsWith(DISGUISE_PREFIX)) {
        return undefined;
    }
    const cell = segment.slice(DISGUISE_PREFIX.length).trim().toLowerCase();
    if (cell.length === 0 || cell.includes(",") || cell.includes(";")) {
        return undefined;
    }
    return { target: cell };
}

/** Parse `double@<cell>`. */
export function parseDoubleSegment(segment: string): ParsedDouble | undefined {
    if (!segment.toLowerCase().startsWith(DOUBLE_PREFIX)) {
        return undefined;
    }
    const cell = segment.slice(DOUBLE_PREFIX.length).trim().toLowerCase();
    if (cell.length === 0 || cell.includes(",") || cell.includes(";")) {
        return undefined;
    }
    return { target: cell };
}

/** Parse `recruiter@<cell>,<handIndex>` (same shape as main recruit). */
export function parseRecruiterSegment(segment: string): ParsedRecruit | undefined {
    if (!segment.toLowerCase().startsWith(RECRUITER_PREFIX)) {
        return undefined;
    }
    const rest = segment.slice(RECRUITER_PREFIX.length);
    const comma = rest.indexOf(",");
    if (comma < 0) {
        return undefined;
    }
    const cell = rest.slice(0, comma).trim().toLowerCase();
    const indexStr = rest.slice(comma + 1).trim();
    const handIndex = Number.parseInt(indexStr, 10);
    if (Number.isNaN(handIndex) || handIndex < 0) {
        return undefined;
    }
    return { handIndex, cell };
}

export function isRecruiterHandSelection(norm: string): boolean {
    const actions = parseActions(norm);
    const last = actions[actions.length - 1];
    if (last === undefined) {
        return false;
    }
    const parsed = parseRecruiterSegment(last);
    return parsed !== undefined && parsed.cell.length === 0;
}

/** Trailing wire token: finish immigration after one return (`immigration@a,-`). */
export const IMMIGRATION_FINISH_TOKEN = "-";

export interface ParsedImmigration {
    cells: string[];
    /** Set when the wire ends with `,-` (one return chosen, immigration complete). */
    finished: boolean;
}

/** Parse `immigration@<cell>`, `immigration@<cell1>,<cell2>`, or `immigration@<cell>,-`. */
export function parseImmigrationSegment(segment: string): ParsedImmigration | undefined {
    if (!segment.toLowerCase().startsWith(IMMIGRATION_PREFIX)) {
        return undefined;
    }
    const rest = segment.slice(IMMIGRATION_PREFIX.length);
    const rawParts = rest.split(",").map((p) => p.trim().toLowerCase());
    let finished = false;
    if (rawParts[rawParts.length - 1] === IMMIGRATION_FINISH_TOKEN) {
        finished = true;
        rawParts.pop();
    }
    const parts = rawParts.filter((p) => p.length > 0);
    if (parts.length === 0 || parts.length > 2) {
        return undefined;
    }
    if (finished && parts.length !== 1) {
        return undefined;
    }
    return { cells: parts, finished };
}

export interface ParsedPolice {
    cells: string[];
}

/** Parse `police@<start>,<land1>,...`. */
export function parsePoliceSegment(segment: string): ParsedPolice | undefined {
    if (!segment.toLowerCase().startsWith(POLICE_PREFIX)) {
        return undefined;
    }
    const rest = segment.slice(POLICE_PREFIX.length);
    const parts = rest
        .split(",")
        .map((p) => p.trim().toLowerCase())
        .filter((p) => p.length > 0);
    if (parts.length < 2) {
        return undefined;
    }
    return { cells: parts };
}

function policeValidationMessage(key: string, segment: string, cells: string[]): string {
    if (key === "apgames:validation.sleepers.FINISH_POLICE") {
        return i18next.t("apgames:validation.sleepers.FINISH_POLICE");
    }
    if (key === "apgames:validation.sleepers.INVALID_POLICE") {
        return i18next.t("apgames:validation.sleepers.INVALID_POLICE");
    }
    return i18next.t(key, {
        move: segment,
        where: cells[0] ?? "",
        start: cells[0] ?? "",
    });
}

export interface ParsedInformant {
    target: string;
}

/** Parse `informant@<cell>`. */
export function parseInformantSegment(segment: string): ParsedInformant | undefined {
    if (!segment.toLowerCase().startsWith(INFORMANT_PREFIX)) {
        return undefined;
    }
    const cell = segment.slice(INFORMANT_PREFIX.length).trim().toLowerCase();
    if (cell.length === 0 || cell.includes(",") || cell.includes(";")) {
        return undefined;
    }
    return { target: cell };
}

function finishPendingMessage(pending: NonNullable<PlyState["pendingAbility"]>): string {
    return i18next.t(pendingAbilityFinishKey(pending));
}

/** Public `lastmove` for recruit: cell only. */
export function recruitLastmove(cell: string): string {
    return `${RECRUIT_PREFIX}${cell.toLowerCase()}`;
}

/** Public `lastmove` for recruiter follow-up: cell only (no hand index). */
export function recruiterLastmove(cell: string): string {
    return `${RECRUITER_PREFIX}${cell.toLowerCase()}`;
}

function canonicalActionLastmove(segment: string): string {
    const recruit = parseRecruitSegment(segment);
    if (recruit !== undefined) {
        return recruitLastmove(recruit.cell);
    }
    const recruiter = parseRecruiterSegment(segment);
    if (recruiter !== undefined && recruiter.cell.length > 0) {
        return recruiterLastmove(recruiter.cell);
    }
    return segment;
}

export function canonicalLastmove(norm: string): string {
    const actions = parseActions(norm);
    if (actions.length === 0) {
        return "";
    }
    return actions.map((segment) => canonicalActionLastmove(segment)).join("; ");
}

/**
 * Wire segments fully applied on the committed prefix of an in-progress wake ply.
 * Mirrors {@link validateWakePly}'s simulation (must stay in sync via shared returns there).
 */
export function wakePlyCommittedSegmentCount(ctx: PlyValidationCtx, norm: string): number {
    const actions = parseActions(norm);
    if (actions.length === 0) {
        return 0;
    }
    if (actions.length === 1) {
        if (isRecruitHandSelection(norm)) {
            return 0;
        }
        return 1;
    }
    validateWakePly(ctx, norm);
    return wakePlyCommittedSegmentCountCache;
}

export function plyPrefixActionCount(
    ctx: PlyValidationCtx,
    v: IValidationResult,
    actionCount: number,
    norm = "",
): number {
    if (!v.valid) {
        return 0;
    }
    if (v.complete === 1) {
        return actionCount;
    }
    if (v.complete === 0) {
        return actionCount;
    }
    if (v.complete === -1) {
        return wakePlyCommittedSegmentCount(ctx, norm);
    }
    return 0;
}

export function wakeRejectReason(
    ctx: PlyValidationCtx,
    state: PlyState,
    cell: string,
): string | undefined {
    const seatIndex = ctx.currplayer - 1;
    if (ctx.eliminated[seatIndex]) {
        return i18next.t("apgames:validation.sleepers.INACTIVE_SEAT");
    }
    if (!isOnBoard(cell, ctx.graph)) {
        return i18next.t("apgames:validation._general.INVALID_MOVE", { move: `${WAKE_PREFIX}${cell}` });
    }
    const agent = state.board.get(cell);
    if (agent === undefined) {
        return i18next.t("apgames:validation.sleepers.NOT_SLEEPER", { where: cell });
    }
    if (ctx.eliminated[agent.owner - 1]) {
        return i18next.t("apgames:validation.sleepers.ELIMINATED_OWNER", { where: cell });
    }
    if (agent.owner !== ctx.currplayer) {
        return i18next.t("apgames:validation.sleepers.NOT_YOUR_SLEEPER", { where: cell });
    }
    if (agent.faceUp) {
        return i18next.t("apgames:validation.sleepers.NOT_SLEEPER", { where: cell });
    }
    return undefined;
}

export function validateRecruitPly(ctx: PlyValidationCtx, norm: string): IValidationResult {
    const result: IValidationResult = {
        valid: false,
        message: i18next.t("apgames:validation._general.DEFAULT_HANDLER"),
    };
    const seatIndex = ctx.currplayer - 1;
    if (ctx.eliminated[seatIndex]) {
        result.message = i18next.t("apgames:validation.sleepers.INACTIVE_SEAT");
        return result;
    }
    const actions = parseActions(norm);
    if (actions.length !== 1) {
        result.message = i18next.t("apgames:validation.sleepers.RECRUIT_ONLY_PLY");
        return result;
    }
    const parsed = parseRecruitSegment(actions[0]!);
    if (parsed === undefined) {
        result.message = i18next.t("apgames:validation.sleepers.INVALID_RECRUIT");
        return result;
    }
    const hand = ctx.hands[seatIndex];
    if (hand === undefined) {
        result.message = i18next.t("apgames:validation.sleepers.INVALID_RECRUIT");
        return result;
    }
    if (parsed.handIndex >= hand.length) {
        result.message = i18next.t("apgames:validation.sleepers.BAD_HAND_INDEX", {
            index: parsed.handIndex,
        });
        return result;
    }
    if (parsed.cell.length === 0) {
        result.valid = true;
        result.complete = -1;
        result.canrender = true;
        result.message = i18next.t("apgames:validation.sleepers.PARTIAL_RECRUIT");
        return result;
    }
    if (!isOnBoard(parsed.cell, ctx.graph)) {
        result.message = i18next.t("apgames:validation._general.INVALID_MOVE", {
            move: `${RECRUIT_PREFIX}${parsed.cell},${parsed.handIndex}`,
        });
        return result;
    }
    if (ctx.board.has(parsed.cell)) {
        result.message = i18next.t("apgames:validation._general.OCCUPIED", { where: parsed.cell });
        return result;
    }
    result.valid = true;
    result.complete = 1;
    result.message = i18next.t("apgames:validation._general.VALID_MOVE");
    return result;
}

export function validateWakePly(ctx: PlyValidationCtx, norm: string): IValidationResult {
    const result: IValidationResult = {
        valid: false,
        message: i18next.t("apgames:validation._general.DEFAULT_HANDLER"),
    };
    const actions = parseActions(norm);
    wakePlyCommittedSegmentCountCache = actions.length;
    if (actions.length === 0) {
        result.message = i18next.t("apgames:validation.sleepers.INVALID_WAKE");
        return recordWakePlyCommitted(0, result);
    }
    if (actions.some((a) => parseRecruitSegment(a) !== undefined)) {
        result.message = i18next.t("apgames:validation.sleepers.MIXED_RECRUIT_WAKE");
        return recordWakePlyCommitted(0, result);
    }

    const sim: PlyState = plyStateFromGame({
        currplayer: ctx.currplayer,
        board: ctx.board,
        hands: ctx.hands,
        bags: ctx.bags,
        typesByUid: ctx.typesByUid,
        kills: ctx.kills,
        graveyard: ctx.graveyard,
        results: [],
    });

    const wakeCells: string[] = [];
    let wakeCount = 0;
    for (let i = 0; i < actions.length; i++) {
        const segment = actions[i]!;
        const informant = parseInformantSegment(segment);
        if (informant !== undefined) {
            const key = informantRejectReason(sim, informant.target, (c) => isOnBoard(c, ctx.graph));
            if (key !== undefined) {
                result.complete = -1;
                if (i === 0) {
                    result.valid = false;
                    result.message =
                        key === "apgames:validation.sleepers.FINISH_INFORMANT"
                            ? i18next.t("apgames:validation.sleepers.INVALID_INFORMANT")
                            : i18next.t(key, {
                                  where: informant.target,
                                  move: segment,
                              });
                } else {
                    result.valid = true;
                    result.message = i18next.t(key, {
                        where: informant.target,
                        move: segment,
                    });
                }
                return recordWakePlyCommitted(wakePlyCommittedOnAbilityReject(sim, key, i), result);
            }
            try {
                applyInformantAction(sim, informant.target);
            } catch {
                result.valid = i > 0;
                result.complete = -1;
                result.message = i18next.t("apgames:validation.sleepers.INVALID_INFORMANT");
                return recordWakePlyCommitted(i, result);
            }
            continue;
        }

        const ringleader = parseRingleaderSegment(segment);
        if (ringleader !== undefined) {
            const key = ringleaderRejectReason(sim, ringleader.target, (c) => isOnBoard(c, ctx.graph));
            if (key !== undefined) {
                result.complete = -1;
                if (i === 0) {
                    result.valid = false;
                    result.message =
                        key === "apgames:validation.sleepers.FINISH_RINGLEADER"
                            ? i18next.t("apgames:validation.sleepers.INVALID_RINGLEADER")
                            : i18next.t(key, {
                                  where: ringleader.target,
                                  move: segment,
                              });
                } else {
                    result.valid = true;
                    result.message = i18next.t(key, {
                        where: ringleader.target,
                        move: segment,
                    });
                }
                return recordWakePlyCommitted(wakePlyCommittedOnAbilityReject(sim, key, i), result);
            }
            try {
                applyRingleaderAction(sim, ringleader.target);
            } catch {
                result.valid = i > 0;
                result.complete = -1;
                result.message = i18next.t("apgames:validation.sleepers.INVALID_RINGLEADER");
                return recordWakePlyCommitted(i, result);
            }
            continue;
        }

        const double = parseDoubleSegment(segment);
        if (double !== undefined) {
            const key = doubleRejectReason(sim, double.target, (c) => isOnBoard(c, ctx.graph));
            if (key !== undefined) {
                result.complete = -1;
                if (i === 0) {
                    result.valid = false;
                    result.message =
                        key === "apgames:validation.sleepers.FINISH_DOUBLE"
                            ? i18next.t("apgames:validation.sleepers.INVALID_DOUBLE")
                            : i18next.t(key, {
                                  where: double.target,
                                  move: segment,
                              });
                } else {
                    result.valid = true;
                    result.message = i18next.t(key, {
                        where: double.target,
                        move: segment,
                    });
                }
                return recordWakePlyCommitted(wakePlyCommittedOnAbilityReject(sim, key, i), result);
            }
            try {
                applyDoubleAction(sim, double.target);
            } catch {
                result.valid = i > 0;
                result.complete = -1;
                result.message = i18next.t("apgames:validation.sleepers.INVALID_DOUBLE");
                return recordWakePlyCommitted(i, result);
            }
            continue;
        }

        const disguise = parseDisguiseSegment(segment);
        if (disguise !== undefined) {
            const key = disguiseRejectReason(sim, disguise.target, (c) => isOnBoard(c, ctx.graph));
            if (key !== undefined) {
                result.complete = -1;
                if (i === 0) {
                    result.valid = false;
                    result.message =
                        key === "apgames:validation.sleepers.FINISH_DISGUISE"
                            ? i18next.t("apgames:validation.sleepers.INVALID_DISGUISE")
                            : i18next.t(key, {
                                  where: disguise.target,
                                  move: segment,
                              });
                } else {
                    result.valid = true;
                    result.message = i18next.t(key, {
                        where: disguise.target,
                        move: segment,
                    });
                }
                return recordWakePlyCommitted(wakePlyCommittedOnAbilityReject(sim, key, i), result);
            }
            try {
                applyDisguiseAction(sim, disguise.target);
            } catch {
                result.valid = i > 0;
                result.complete = -1;
                result.message = i18next.t("apgames:validation.sleepers.INVALID_DISGUISE");
                return recordWakePlyCommitted(i, result);
            }
            continue;
        }

        const immigration = parseImmigrationSegment(segment);
        if (immigration !== undefined) {
            const key = immigrationRejectReason(sim, immigration.cells, (c) => isOnBoard(c, ctx.graph));
            if (key !== undefined) {
                result.complete = -1;
                if (i === 0) {
                    result.valid = false;
                    result.message =
                        key === "apgames:validation.sleepers.FINISH_IMMIGRATION"
                            ? i18next.t("apgames:validation.sleepers.INVALID_IMMIGRATION")
                            : i18next.t(key, { move: segment });
                } else {
                    result.valid = true;
                    result.message = i18next.t(key, { move: segment });
                }
                return recordWakePlyCommitted(wakePlyCommittedOnAbilityReject(sim, key, i), result);
            }
            if (
                !immigration.finished &&
                immigrationDeferPartialResolve(sim, immigration.cells) &&
                i === actions.length - 1
            ) {
                result.valid = true;
                result.complete = -1;
                result.canrender = true;
                result.message = i18next.t("apgames:validation.sleepers.OPTIONAL_SECOND_IMMIGRATION");
                return recordWakePlyCommitted(i + 1, result);
            }
            try {
                applyImmigrationAction(sim, immigration.cells);
            } catch {
                result.valid = i > 0;
                result.complete = -1;
                result.message = i18next.t("apgames:validation.sleepers.INVALID_IMMIGRATION");
                return recordWakePlyCommitted(i, result);
            }
            continue;
        }

        const recruiter = parseRecruiterSegment(segment);
        if (recruiter !== undefined) {
            if (recruiter.cell.length === 0) {
                if (i !== actions.length - 1) {
                    result.valid = false;
                    result.message = i18next.t("apgames:validation.sleepers.INVALID_RECRUITER");
                    return recordWakePlyCommitted(0, result);
                }
                const key =
                    sim.pendingAbility?.type !== "recruiter"
                        ? "apgames:validation.sleepers.FINISH_RECRUITER"
                        : recruiter.handIndex < 0 ||
                            recruiter.handIndex >= (sim.hands[sim.currplayer - 1]?.length ?? 0)
                          ? "apgames:validation.sleepers.BAD_HAND_INDEX"
                          : undefined;
                if (key !== undefined) {
                    result.complete = -1;
                    if (i === 0) {
                        result.valid = false;
                        result.message =
                            key === "apgames:validation.sleepers.FINISH_RECRUITER"
                                ? i18next.t("apgames:validation.sleepers.INVALID_RECRUITER")
                                : i18next.t(key, { index: recruiter.handIndex });
                    } else {
                        result.valid = true;
                        result.message = i18next.t(key, { index: recruiter.handIndex });
                    }
                    return recordWakePlyCommitted(wakePlyCommittedOnAbilityReject(sim, key, i), result);
                }
                result.valid = true;
                result.complete = -1;
                result.canrender = true;
                result.message = i18next.t("apgames:validation.sleepers.PARTIAL_RECRUITER");
                return recordWakePlyCommitted(i, result);
            }
            const key = recruiterRejectReason(
                sim,
                recruiter.handIndex,
                recruiter.cell,
                (c) => isOnBoard(c, ctx.graph),
            );
            if (key !== undefined) {
                result.complete = -1;
                if (i === 0) {
                    result.valid = false;
                    result.message =
                        key === "apgames:validation.sleepers.FINISH_RECRUITER"
                            ? i18next.t("apgames:validation.sleepers.INVALID_RECRUITER")
                            : i18next.t(key, {
                                  index: recruiter.handIndex,
                                  where: recruiter.cell,
                                  move: segment,
                              });
                } else {
                    result.valid = true;
                    result.message = i18next.t(key, {
                        index: recruiter.handIndex,
                        where: recruiter.cell,
                        move: segment,
                    });
                }
                return recordWakePlyCommitted(wakePlyCommittedOnAbilityReject(sim, key, i), result);
            }
            try {
                applyRecruiterAction(sim, recruiter.handIndex, recruiter.cell);
            } catch {
                result.valid = i > 0;
                result.complete = -1;
                result.message = i18next.t("apgames:validation.sleepers.INVALID_RECRUITER");
                return recordWakePlyCommitted(i, result);
            }
            continue;
        }

        const police = parsePoliceSegment(segment);
        if (police !== undefined) {
            const key = policeRejectReason(sim, police.cells, (c) => isOnBoard(c, ctx.graph));
            if (key !== undefined) {
                result.complete = -1;
                if (i === 0) {
                    result.valid = false;
                    result.message =
                        key === "apgames:validation.sleepers.FINISH_POLICE"
                            ? i18next.t("apgames:validation.sleepers.INVALID_POLICE")
                            : policeValidationMessage(key, segment, police.cells);
                } else {
                    result.valid = true;
                    result.message = policeValidationMessage(key, segment, police.cells);
                }
                return recordWakePlyCommitted(wakePlyCommittedOnAbilityReject(sim, key, i), result);
            }
            try {
                applyPoliceAction(sim, police.cells);
            } catch {
                result.valid = i > 0;
                result.complete = -1;
                result.message = i18next.t("apgames:validation.sleepers.INVALID_POLICE");
                return recordWakePlyCommitted(i, result);
            }
            continue;
        }

        const diversionPartial = parseDiversionPartial(segment);
        if (
            diversionPartial !== undefined &&
            diversionPartial.to === undefined &&
            diversionPartial.from !== undefined
        ) {
            if (i < actions.length - 1) {
                result.message = i18next.t("apgames:validation.sleepers.INVALID_DIVERSION");
                return recordWakePlyCommitted(0, result);
            }
            if (sim.pendingAbility?.type !== "diversion") {
                result.valid = true;
                result.complete = -1;
                result.message = i18next.t("apgames:validation.sleepers.FINISH_DIVERSION");
                return recordWakePlyCommitted(i, result);
            }
            if (!sim.board.has(diversionPartial.from)) {
                result.valid = true;
                result.complete = -1;
                result.message = i18next.t("apgames:validation.sleepers.DIVERSION_NO_AGENT");
                return recordWakePlyCommitted(i, result);
            }
            result.valid = true;
            result.complete = -1;
            result.message = i18next.t("apgames:validation.sleepers.FINISH_DIVERSION");
            continue;
        }

        const diversion = parseDiversionSegment(segment);
        if (diversion !== undefined) {
            const key = diversionRejectReason(sim, diversion.from, diversion.to!, (c) =>
                isOnBoard(c, ctx.graph),
            );
            if (key !== undefined) {
                result.complete = -1;
                if (i === 0) {
                    result.valid = false;
                    result.message =
                        key === "apgames:validation.sleepers.FINISH_DIVERSION"
                            ? i18next.t("apgames:validation.sleepers.INVALID_DIVERSION")
                            : i18next.t(key, {
                                  from: diversion.from,
                                  to: diversion.to,
                                  where: diversion.from,
                                  move: segment,
                              });
                } else {
                    result.valid = true;
                    result.message = i18next.t(key, {
                        from: diversion.from,
                        to: diversion.to,
                        where: diversion.from,
                        move: segment,
                    });
                }
                return recordWakePlyCommitted(wakePlyCommittedOnAbilityReject(sim, key, i), result);
            }
            try {
                applyDiversionAction(sim, diversion.from, diversion.to!);
            } catch {
                result.valid = i > 0;
                result.complete = -1;
                result.message = i18next.t("apgames:validation.sleepers.INVALID_DIVERSION");
                return recordWakePlyCommitted(i, result);
            }
            continue;
        }

        const parsed = parseWakeSegment(segment);
        if (parsed === undefined) {
            result.message = i18next.t(
                i === 0 ? "apgames:validation.sleepers.INVALID_WAKE" : "apgames:validation.sleepers.INVALID_ACTION",
            );
            return recordWakePlyCommitted(0, result);
        }
        if (sim.pendingAbility !== undefined) {
            if (!skipOptionalRingleaderPending(sim)) {
                result.valid = true;
                result.complete = -1;
                result.message = finishPendingMessage(sim.pendingAbility);
                return recordWakePlyCommitted(i, result);
            }
        }
        if (wakeCount >= 2) {
            result.message = i18next.t("apgames:validation.sleepers.TOO_MANY_ACTIVATIONS");
            return recordWakePlyCommitted(0, result);
        }
        if (wakeCells.includes(parsed.cell)) {
            result.message = i18next.t("apgames:validation.sleepers.DUPLICATE_WAKE", { where: parsed.cell });
            return recordWakePlyCommitted(0, result);
        }
        const reject = wakeRejectReason(ctx, sim, parsed.cell);
        if (reject !== undefined) {
            if (i === 0) {
                result.message = reject;
                return recordWakePlyCommitted(0, result);
            }
            result.valid = true;
            result.complete = -1;
            result.message = reject;
            return recordWakePlyCommitted(i, result);
        }
        try {
            applyWakeAction(sim, parsed.cell);
        } catch {
            if (i === 0) {
                result.message = i18next.t("apgames:validation.sleepers.INVALID_WAKE");
                return recordWakePlyCommitted(0, result);
            }
            result.valid = true;
            result.complete = -1;
            result.message = i18next.t("apgames:validation.sleepers.FINISH_SECOND_WAKE");
            return recordWakePlyCommitted(i, result);
        }
        wakeCount++;
        wakeCells.push(parsed.cell);
    }

    if (sim.pendingAbility !== undefined) {
        if (
            sim.pendingAbility.type === "ringleader" &&
            sim.pendingAbility.awakened.length >= 1
        ) {
            result.valid = true;
            result.complete = 0;
            result.message = i18next.t("apgames:validation.sleepers.OPTIONAL_SECOND_RINGLEADER");
            return recordWakePlyCommitted(actions.length, result);
        }
        result.valid = true;
        result.complete = -1;
        result.message = finishPendingMessage(sim.pendingAbility);
        return recordWakePlyCommitted(actions.length, result);
    }

    result.valid = true;
    result.message = i18next.t("apgames:validation._general.VALID_MOVE");
    if (wakeCount === 1) {
        result.complete = 0;
    } else if (wakeCount === 2) {
        result.complete = 1;
    } else {
        result.message = i18next.t("apgames:validation.sleepers.INVALID_WAKE");
        result.valid = false;
        return recordWakePlyCommitted(0, result);
    }
    return recordWakePlyCommitted(actions.length, result);
}

export function validateSleepersPly(ctx: PlyValidationCtx, norm: string): IValidationResult {
    const actions = parseActions(norm);
    const hasRecruit = actions.some((a) => isMainRecruitSegment(a));
    const hasWake = actions.some((a) => a.toLowerCase().startsWith(WAKE_PREFIX));
    const hasDiversion = actions.some((a) => isDiversionSegment(a));
    const hasInformant = actions.some((a) => isInformantSegment(a));
    const hasPolice = actions.some((a) => isPoliceSegment(a));
    const hasRecruiter = actions.some((a) => isRecruiterSegment(a));
    const hasImmigration = actions.some((a) => isImmigrationSegment(a));
    const hasDouble = actions.some((a) => isDoubleSegment(a));
    const hasDisguise = actions.some((a) => isDisguiseSegment(a));
    const hasRingleader = actions.some((a) => isRingleaderSegment(a));
    if (
        hasRecruit &&
        (hasWake ||
            hasDiversion ||
            hasInformant ||
            hasPolice ||
            hasRecruiter ||
            hasImmigration ||
            hasDouble ||
            hasDisguise ||
            hasRingleader)
    ) {
        return {
            valid: false,
            message: i18next.t("apgames:validation.sleepers.MIXED_RECRUIT_WAKE"),
        };
    }
    if (hasRecruit) {
        return validateRecruitPly(ctx, norm);
    }
    if (
        hasWake ||
        hasDiversion ||
        hasInformant ||
        hasPolice ||
        hasRecruiter ||
        hasImmigration ||
        hasDouble ||
        hasDisguise ||
        hasRingleader ||
        actions.length > 0
    ) {
        return validateWakePly(ctx, norm);
    }
    return {
        valid: false,
        message: i18next.t("apgames:validation.sleepers.NOT_IMPLEMENTED"),
    };
}

/** Apply the first `segmentCount` actions onto `state` (mutates). */
export function applyActionSegments(
    ctx: PlyValidationCtx,
    state: PlyState,
    norm: string,
    segmentCount: number,
): void {
    const allActions = parseActions(norm);
    const actions = allActions.slice(0, segmentCount);
    for (const segment of actions) {
        const recruiter = parseRecruiterSegment(segment);
        if (recruiter !== undefined) {
            if (recruiter.cell.length > 0) {
                applyRecruiterAction(state, recruiter.handIndex, recruiter.cell);
            }
            continue;
        }
        const recruit = parseRecruitSegment(segment);
        if (recruit !== undefined) {
            if (recruit.cell.length > 0) {
                applyRecruitAction(state, recruit.handIndex, recruit.cell);
            }
            continue;
        }
        const immigration = parseImmigrationSegment(segment);
        if (immigration !== undefined) {
            if (
                !immigration.finished &&
                immigrationDeferPartialResolve(state, immigration.cells) &&
                segment === allActions[allActions.length - 1]
            ) {
                applyImmigrationActionProgress(state, immigration.cells);
                continue;
            }
            applyImmigrationAction(state, immigration.cells);
            continue;
        }
        const diversion = parseDiversionSegment(segment);
        if (diversion !== undefined) {
            applyDiversionAction(state, diversion.from, diversion.to!);
            continue;
        }
        const diversionPartial = parseDiversionPartial(segment);
        if (diversionPartial !== undefined && diversionPartial.to === undefined) {
            continue;
        }
        const informant = parseInformantSegment(segment);
        if (informant !== undefined) {
            applyInformantAction(state, informant.target);
            continue;
        }
        const double = parseDoubleSegment(segment);
        if (double !== undefined) {
            applyDoubleAction(state, double.target);
            continue;
        }
        const disguise = parseDisguiseSegment(segment);
        if (disguise !== undefined) {
            applyDisguiseAction(state, disguise.target);
            continue;
        }
        const ringleader = parseRingleaderSegment(segment);
        if (ringleader !== undefined) {
            applyRingleaderAction(state, ringleader.target);
            continue;
        }
        const police = parsePoliceSegment(segment);
        if (police !== undefined) {
            applyPoliceActionProgress(state, police.cells);
            continue;
        }
        const wake = parseWakeSegment(segment);
        if (wake !== undefined) {
            skipOptionalRingleaderPending(state);
            applyWakeAction(state, wake.cell);
        }
    }
}

/** Simulate committed prefix of an in-flight wire (for click routing). */
export function plyStateAfterInProgress(ctx: PlyValidationCtx, norm: string): PlyState {
    const state = plyStateFromGame({
        currplayer: ctx.currplayer,
        board: ctx.board,
        hands: ctx.hands,
        bags: ctx.bags,
        typesByUid: ctx.typesByUid,
        kills: ctx.kills,
        graveyard: ctx.graveyard,
        results: [],
    });
    if (norm.length === 0) {
        return state;
    }
    const actions = parseActions(norm);
    const v = validateSleepersPly(ctx, norm);
    const count = plyPrefixActionCount(ctx, v, actions.length, norm);
    if (count > 0) {
        applyActionSegments(ctx, state, norm, count);
    }
    return state;
}

/** After a committed ply: draw while hand size ≤ 4; skip if hand already > 4. */
export function refillHandToFour(bags: string[][], hands: string[][], seatIndex: number): void {
    const hand = hands[seatIndex];
    if (hand === undefined) {
        return;
    }
    if (hand.length > 4) {
        return;
    }
    while (hand.length < 4) {
        const drawn = drawFromBag(bags, hands, seatIndex);
        if (drawn === undefined) {
            break;
        }
    }
}
import type { BoardAgent } from "../sleepers.js";
import type { AgentType } from "./agents.js";
import { parseAgentUid } from "./agents.js";
import type { PlyState } from "./apply.js";
import { neighbours } from "./graph.js";
import { killAgentOnBoard } from "./goals.js";
import { hasPoliceCaptureFrom } from "./police.js";
import { hasRecruiterPlacement } from "./recruitment.js";
import {
    finishAbilityFollowUp,
    listFriendlySleeperCells,
    restoreRingleaderPendingOrClear,
    RINGLEADER_MAX_WAKES,
    type RingleaderResume,
} from "./ringleader.js";

export { finishAbilityFollowUp };
export type { RingleaderResume };

export interface OnRevealOutcome {
    /** Whether the activation ability is fully resolved on the wire. */
    abilityComplete: boolean;
}

export type PendingAbility =
    | { type: "diversion"; activatedAt: string }
    | { type: "informant"; activatedAt: string }
    | { type: "police"; activatedAt: string }
    | { type: "recruiter"; activatedAt: string }
    | { type: "immigration"; activatedAt: string }
    | { type: "double"; activatedAt: string }
    | { type: "disguise"; activatedAt: string }
    | { type: "ringleader"; activatedAt: string; awakened: string[] };

export const IMMIGRATION_MAX_RETURNS = 2;

export function pendingAbilityFinishKey(pending: PendingAbility): string {
    switch (pending.type) {
        case "diversion":
            return "apgames:validation.sleepers.FINISH_DIVERSION";
        case "informant":
            return "apgames:validation.sleepers.FINISH_INFORMANT";
        case "police":
            return "apgames:validation.sleepers.FINISH_POLICE";
        case "recruiter":
            return "apgames:validation.sleepers.FINISH_RECRUITER";
        case "immigration":
            return "apgames:validation.sleepers.FINISH_IMMIGRATION";
        case "double":
            return "apgames:validation.sleepers.FINISH_DOUBLE";
        case "disguise":
            return "apgames:validation.sleepers.FINISH_DISGUISE";
        case "ringleader":
            return "apgames:validation.sleepers.FINISH_RINGLEADER";
    }
}

/**
 * Optional ability follow-up: if no legal continuation exists at activation, the ply may end;
 * otherwise the player must complete the continuation on the wire.
 */
export function hasOtherBoardAgent(board: Map<string, BoardAgent>, cell: string): boolean {
    for (const [c] of board) {
        if (c !== cell) {
            return true;
        }
    }
    return false;
}

export function hasAdjacentBoardAgent(board: Map<string, BoardAgent>, cell: string): boolean {
    for (const n of neighbours(cell)) {
        if (board.has(n)) {
            return true;
        }
    }
    return false;
}

/** Scientist and militia have no on-reveal effect; disguise cannot copy them as no-ops. */
export function agentTypeHasActivatableOnReveal(type: AgentType): boolean {
    return type !== "scientist" && type !== "militia";
}

/** Adjacent face-up agents whose on-reveal ability disguise may copy. */
export function listAdjacentActivatableCopyTargets(
    board: Map<string, BoardAgent>,
    cell: string,
): string[] {
    const cells: string[] = [];
    for (const n of neighbours(cell)) {
        const agent = board.get(n);
        if (
            agent !== undefined &&
            agent.faceUp &&
            agent.type !== undefined &&
            agentTypeHasActivatableOnReveal(agent.type)
        ) {
            cells.push(n);
        }
    }
    return cells;
}

/** Face-down → face-up on the board; optionally run on-reveal ability. */
export function wakeAgent(
    state: PlyState,
    cell: string,
    { runAbility }: { runAbility: boolean },
): OnRevealOutcome {
    const agent = state.board.get(cell);
    if (agent === undefined) {
        throw new Error(`wakeAgent: no agent at ${cell}`);
    }
    const uid = agent.uid;
    agent.faceUp = true;
    state.results.push({ type: "flip", where: cell, revealed: uid });
    if (!runAbility) {
        return { abilityComplete: true };
    }
    if (agent.type === undefined) {
        throw new Error(`wakeAgent: missing agent type at ${cell}`);
    }
    return runOnRevealAbility(state, cell, agent.type);
}

/** Toggle face-up ↔ face-down without running the target's on-reveal ability. */
export function toggleAgentWithoutAbility(state: PlyState, cell: string): void {
    const agent = state.board.get(cell);
    if (agent === undefined) {
        throw new Error(`toggleAgentWithoutAbility: no agent at ${cell}`);
    }
    const uid = agent.uid;
    if (agent.faceUp) {
        agent.faceUp = false;
        state.results.push({ type: "flip", where: cell, revealed: "sleeper" });
    } else {
        agent.faceUp = true;
        state.results.push({ type: "flip", where: cell, revealed: uid });
    }
}

export function resolveInformantFlip(state: PlyState, target: string): void {
    toggleAgentWithoutAbility(state, target);
    finishAbilityFollowUp(state);
}

export function resolveSaboteurExplosion(state: PlyState, cell: string): void {
    const targets = new Set<string>([cell, ...neighbours(cell)]);
    for (const c of targets) {
        const destroyed = killAgentOnBoard(
            state.board,
            state.graveyard,
            state.kills,
            c,
            "destroy",
        );
        if (destroyed !== undefined) {
            state.results.push(destroyed);
        }
    }
}

export function resolveDiversion(
    state: PlyState,
    from: string,
    to: string,
): void {
    const agent = state.board.get(from);
    if (agent === undefined) {
        throw new Error(`resolveDiversion: no agent at ${from}`);
    }
    const moved: BoardAgent = {
        uid: agent.uid,
        owner: agent.owner,
        type: agent.type,
        faceUp: agent.faceUp,
    };
    state.board.delete(from);
    state.board.set(to, moved);
    state.results.push({ type: "move", from, to, what: agent.uid });
    finishAbilityFollowUp(state);
}

/** On-reveal resolution (deferred sub-steps return abilityComplete: false). */
export function runOnRevealAbility(
    state: PlyState,
    cell: string,
    type: AgentType,
): OnRevealOutcome {
    switch (type) {
        case "scientist":
        case "militia":
            return { abilityComplete: true };
        case "saboteur":
            resolveSaboteurExplosion(state, cell);
            return { abilityComplete: true };
        case "diversion": {
            // No adjacent agent → optional follow-up; otherwise `diversion@` is required.
            if (!hasAdjacentBoardAgent(state.board, cell)) {
                return { abilityComplete: true };
            }
            state.pendingAbility = { type: "diversion", activatedAt: cell };
            return { abilityComplete: false };
        }
        case "informant": {
            if (!hasOtherBoardAgent(state.board, cell)) {
                return { abilityComplete: true };
            }
            state.pendingAbility = { type: "informant", activatedAt: cell };
            return { abilityComplete: false };
        }
        case "police": {
            if (!hasPoliceCaptureFrom(state.board, state.currplayer, cell)) {
                return { abilityComplete: true };
            }
            state.pendingAbility = { type: "police", activatedAt: cell };
            return { abilityComplete: false };
        }
        case "recruiter": {
            if (!hasRecruiterPlacement(state)) {
                return { abilityComplete: true };
            }
            state.pendingAbility = { type: "recruiter", activatedAt: cell };
            return { abilityComplete: false };
        }
        case "immigration": {
            if (!hasOtherBoardAgent(state.board, cell)) {
                return { abilityComplete: true };
            }
            state.pendingAbility = { type: "immigration", activatedAt: cell };
            return { abilityComplete: false };
        }
        case "double": {
            if (!hasOtherBoardAgent(state.board, cell)) {
                return { abilityComplete: true };
            }
            state.pendingAbility = { type: "double", activatedAt: cell };
            return { abilityComplete: false };
        }
        case "ringleader": {
            if (listFriendlySleeperCells(state.board, state.currplayer, cell).length === 0) {
                return { abilityComplete: true };
            }
            state.pendingAbility = { type: "ringleader", activatedAt: cell, awakened: [] };
            return { abilityComplete: false };
        }
        case "disguise": {
            if (listAdjacentActivatableCopyTargets(state.board, cell).length === 0) {
                return { abilityComplete: true };
            }
            state.pendingAbility = { type: "disguise", activatedAt: cell };
            return { abilityComplete: false };
        }
        default:
            return { abilityComplete: true };
    }
}

/** Copy an adjacent active agent's on-reveal ability from the disguise's cell (no extra flip). */
export function resolveDisguiseCopy(state: PlyState, target: string): void {
    if (state.pendingAbility?.type !== "disguise") {
        throw new Error("resolveDisguiseCopy: no pending disguise ability");
    }
    const activatedAt = state.pendingAbility.activatedAt;
    const copied = state.board.get(target);
    if (copied === undefined) {
        throw new Error(`resolveDisguiseCopy: no agent at ${target}`);
    }
    if (copied.type === undefined) {
        throw new Error(`resolveDisguiseCopy: missing agent type at ${target}`);
    }
    state.results.push({ type: "use", what: copied.type });
    state.pendingAbility = undefined;
    const outcome = runOnRevealAbility(state, activatedAt, copied.type);
    if (outcome.abilityComplete) {
        finishAbilityFollowUp(state);
    }
}

export function resolveRingleaderWake(state: PlyState, target: string): void {
    if (state.pendingAbility?.type !== "ringleader") {
        throw new Error("resolveRingleaderWake: no pending ringleader ability");
    }
    const { activatedAt, awakened } = state.pendingAbility;
    const agent = state.board.get(target);
    if (agent === undefined) {
        throw new Error(`resolveRingleaderWake: no agent at ${target}`);
    }
    const outcome = wakeAgent(state, target, { runAbility: true });
    const newAwakened = [...awakened, target];
    if (!outcome.abilityComplete) {
        state.ringleaderResume = { activatedAt, awakened: newAwakened };
        return;
    }
    restoreRingleaderPendingOrClear(state, activatedAt, newAwakened);
}

/** Return listed board agents to hands and emit `remove` results; does not clear pending. */
export function applyImmigrationReturns(
    state: PlyState,
    cells: string[],
    opts?: { skipMissing?: boolean },
): void {
    for (const cell of cells) {
        const agent = state.board.get(cell);
        if (agent === undefined) {
            if (opts?.skipMissing) {
                continue;
            }
            throw new Error(`applyImmigrationReturns: no agent at ${cell}`);
        }
        const uid = agent.uid;
        const ownerIndex = agent.owner - 1;
        state.board.delete(cell);
        const ownerHand = state.hands[ownerIndex];
        if (ownerHand === undefined) {
            throw new Error(`applyImmigrationReturns: no hand for owner ${agent.owner}`);
        }
        ownerHand.push(uid);
        state.results.push({
            type: "remove",
            where: cell,
            what: uid,
            whose: agent.owner,
            ...(agent.faceUp ? { how: "immigration" as const } : { how: "hidden" as const }),
        });
    }
}

export function resolveImmigration(state: PlyState, cells: string[]): void {
    const skipMissing = state.pendingAbility?.type === "immigration";
    applyImmigrationReturns(state, cells, { skipMissing });
    finishAbilityFollowUp(state);
}

export function resolveDoubleSwap(state: PlyState, target: string): void {
    if (state.pendingAbility?.type !== "double") {
        throw new Error("resolveDoubleSwap: no pending double ability");
    }
    const activatedAt = state.pendingAbility.activatedAt;
    const atAgent = state.board.get(activatedAt);
    const targetAgent = state.board.get(target);
    if (atAgent === undefined || targetAgent === undefined) {
        throw new Error("resolveDoubleSwap: missing agent on board");
    }
    state.board.set(activatedAt, {
        uid: targetAgent.uid,
        owner: targetAgent.owner,
        type: targetAgent.type,
        faceUp: targetAgent.faceUp,
    });
    state.board.set(target, {
        uid: atAgent.uid,
        owner: atAgent.owner,
        type: atAgent.type,
        faceUp: atAgent.faceUp,
    });
    state.results.push({ type: "swap", where: activatedAt, with: target });
    finishAbilityFollowUp(state);
}

export function resolveRecruiterPlace(state: PlyState, handIndex: number, cell: string): void {
    const seatIndex = state.currplayer - 1;
    const hand = state.hands[seatIndex]!;
    const uid = hand[handIndex]!;
    hand.splice(handIndex, 1);
    const meta = state.typesByUid.get(uid) ?? parseAgentUid(uid);
    state.board.set(cell, { uid, owner: state.currplayer, type: meta.type, faceUp: false });
    state.results.push({ type: "place", where: cell, what: uid, how: "recruit" });
    finishAbilityFollowUp(state);
}

export function diversionRejectReason(
    state: PlyState,
    from: string,
    to: string,
    isOnBoard: (cell: string) => boolean,
): string | undefined {
    if (state.pendingAbility?.type !== "diversion") {
        return "apgames:validation.sleepers.FINISH_DIVERSION";
    }
    if (!isOnBoard(from) || !isOnBoard(to)) {
        return "apgames:validation._general.INVALID_MOVE";
    }
    if (from === to) {
        return "apgames:validation.sleepers.DIVERSION_SAME_CELL";
    }
    if (!state.board.has(from)) {
        return "apgames:validation.sleepers.DIVERSION_NO_AGENT";
    }
    if (state.board.has(to)) {
        return "apgames:validation._general.OCCUPIED";
    }
    return undefined;
}

export function informantRejectReason(
    state: PlyState,
    target: string,
    isOnBoard: (cell: string) => boolean,
): string | undefined {
    if (state.pendingAbility?.type !== "informant") {
        return "apgames:validation.sleepers.FINISH_INFORMANT";
    }
    if (!isOnBoard(target)) {
        return "apgames:validation._general.INVALID_MOVE";
    }
    if (!state.board.has(target)) {
        return "apgames:validation.sleepers.INFORMANT_NO_AGENT";
    }
    return undefined;
}

/** Board cells that may be returned (not the immigration agent's square). */
export function immigrationReturnableCells(
    board: Map<string, BoardAgent>,
    activatedAt: string,
    alreadySelected: readonly string[] = [],
): string[] {
    const skip = new Set<string>([activatedAt, ...alreadySelected]);
    const out: string[] = [];
    for (const [cell] of board) {
        if (!skip.has(cell)) {
            out.push(cell);
        }
    }
    return out;
}

/** One target chosen on the wire; player may add a second before resolving. */
export function immigrationDeferPartialResolve(state: PlyState, cells: string[]): boolean {
    if (state.pendingAbility?.type !== "immigration" || cells.length !== 1) {
        return false;
    }
    return (
        immigrationReturnableCells(state.board, state.pendingAbility.activatedAt, cells).length > 0
    );
}

export function immigrationRejectReason(
    state: PlyState,
    cells: string[],
    isOnBoardCell: (cell: string) => boolean,
): string | undefined {
    if (state.pendingAbility?.type !== "immigration") {
        return "apgames:validation.sleepers.FINISH_IMMIGRATION";
    }
    if (cells.length === 0 || cells.length > IMMIGRATION_MAX_RETURNS) {
        return "apgames:validation.sleepers.INVALID_IMMIGRATION";
    }
    const seen = new Set<string>();
    for (const cell of cells) {
        if (!isOnBoardCell(cell)) {
            return "apgames:validation._general.INVALID_MOVE";
        }
        if (seen.has(cell)) {
            return "apgames:validation.sleepers.IMMIGRATION_DUPLICATE";
        }
        seen.add(cell);
        if (!state.board.has(cell)) {
            return "apgames:validation.sleepers.IMMIGRATION_NO_AGENT";
        }
    }
    return undefined;
}

export function recruiterRejectReason(
    state: PlyState,
    handIndex: number,
    cell: string,
    isOnBoardCell: (cell: string) => boolean,
): string | undefined {
    if (state.pendingAbility?.type !== "recruiter") {
        return "apgames:validation.sleepers.FINISH_RECRUITER";
    }
    const seatIndex = state.currplayer - 1;
    const hand = state.hands[seatIndex];
    if (hand === undefined) {
        return "apgames:validation.sleepers.INVALID_RECRUITER";
    }
    if (handIndex < 0 || handIndex >= hand.length) {
        return "apgames:validation.sleepers.BAD_HAND_INDEX";
    }
    if (!isOnBoardCell(cell)) {
        return "apgames:validation._general.INVALID_MOVE";
    }
    if (state.board.has(cell)) {
        return "apgames:validation._general.OCCUPIED";
    }
    return undefined;
}

export function disguiseRejectReason(
    state: PlyState,
    target: string,
    isOnBoardCell: (cell: string) => boolean,
): string | undefined {
    if (state.pendingAbility?.type !== "disguise") {
        return "apgames:validation.sleepers.FINISH_DISGUISE";
    }
    const { activatedAt } = state.pendingAbility;
    if (!isOnBoardCell(target)) {
        return "apgames:validation._general.INVALID_MOVE";
    }
    if (target === activatedAt) {
        return "apgames:validation.sleepers.DISGUISE_SELF";
    }
    if (!neighbours(activatedAt).includes(target)) {
        return "apgames:validation.sleepers.DISGUISE_NOT_ADJACENT";
    }
    const agent = state.board.get(target);
    if (agent === undefined) {
        return "apgames:validation.sleepers.DISGUISE_NO_AGENT";
    }
    if (!agent.faceUp) {
        return "apgames:validation.sleepers.DISGUISE_NOT_ACTIVE";
    }
    if (agent.type === undefined || !agentTypeHasActivatableOnReveal(agent.type)) {
        return "apgames:validation.sleepers.DISGUISE_PASSIVE";
    }
    return undefined;
}

export function doubleRejectReason(
    state: PlyState,
    target: string,
    isOnBoardCell: (cell: string) => boolean,
): string | undefined {
    if (state.pendingAbility?.type !== "double") {
        return "apgames:validation.sleepers.FINISH_DOUBLE";
    }
    if (!isOnBoardCell(target)) {
        return "apgames:validation._general.INVALID_MOVE";
    }
    if (state.pendingAbility.activatedAt === target) {
        return "apgames:validation.sleepers.DOUBLE_SAME_CELL";
    }
    if (!state.board.has(target)) {
        return "apgames:validation.sleepers.DOUBLE_NO_AGENT";
    }
    if (!state.board.has(state.pendingAbility.activatedAt)) {
        return "apgames:validation.sleepers.DOUBLE_NO_AGENT";
    }
    return undefined;
}

export function ringleaderRejectReason(
    state: PlyState,
    target: string,
    isOnBoardCell: (cell: string) => boolean,
): string | undefined {
    if (state.pendingAbility?.type !== "ringleader") {
        return "apgames:validation.sleepers.FINISH_RINGLEADER";
    }
    const { activatedAt, awakened } = state.pendingAbility;
    if (!isOnBoardCell(target)) {
        return "apgames:validation._general.INVALID_MOVE";
    }
    if (awakened.length >= RINGLEADER_MAX_WAKES) {
        return "apgames:validation.sleepers.RINGLEADER_TOO_MANY";
    }
    if (awakened.includes(target)) {
        return "apgames:validation.sleepers.RINGLEADER_DUPLICATE";
    }
    if (target === activatedAt) {
        return "apgames:validation.sleepers.RINGLEADER_SELF";
    }
    const agent = state.board.get(target);
    if (agent === undefined) {
        return "apgames:validation.sleepers.RINGLEADER_NO_SLEEPER";
    }
    if (agent.owner !== state.currplayer) {
        return "apgames:validation.sleepers.NOT_YOUR_SLEEPER";
    }
    if (agent.faceUp) {
        return "apgames:validation.sleepers.NOT_SLEEPER";
    }
    return undefined;
}

/** After ringleader follow-up: must wake ≥1 friendly sleeper before the ply can commit. */
export function ringleaderBatchIncomplete(state: PlyState): boolean {
    return state.pendingAbility?.type === "ringleader" && state.pendingAbility.awakened.length === 0;
}
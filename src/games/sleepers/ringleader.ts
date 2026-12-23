import type { BoardAgent, playerid } from "../sleepers.js";
import type { PlyState } from "./apply.js";

export const RINGLEADER_MAX_WAKES = 2;

export interface RingleaderResume {
    activatedAt: string;
    awakened: string[];
}

/** Friendly face-down sleepers the activating seat may wake (excluding `exclude`). */
export function listFriendlySleeperCells(
    board: Map<string, BoardAgent>,
    currplayer: playerid,
    exclude?: string,
): string[] {
    const cells: string[] = [];
    for (const [cell, agent] of board) {
        if (cell === exclude) {
            continue;
        }
        if (agent.owner === currplayer && !agent.faceUp) {
            cells.push(cell);
        }
    }
    return cells;
}

/** Player may use a main wake instead of a second `ringleader@` when at least one ringleader wake is done. */
export function skipOptionalRingleaderPending(state: PlyState): boolean {
    const pending = state.pendingAbility;
    if (pending?.type !== "ringleader" || pending.awakened.length === 0) {
        return false;
    }
    state.pendingAbility = undefined;
    return true;
}

export function restoreRingleaderPendingOrClear(
    state: PlyState,
    activatedAt: string,
    awakened: string[],
): void {
    const remaining = listFriendlySleeperCells(state.board, state.currplayer, activatedAt).filter(
        (c) => !awakened.includes(c),
    );
    if (awakened.length >= RINGLEADER_MAX_WAKES || remaining.length === 0) {
        state.pendingAbility = undefined;
    } else {
        state.pendingAbility = { type: "ringleader", activatedAt, awakened };
    }
}

/** Clears nested follow-up; restores ringleader batch wake if one was suspended. */
export function finishAbilityFollowUp(state: PlyState): void {
    state.pendingAbility = undefined;
    if (state.ringleaderResume === undefined) {
        return;
    }
    const frame = state.ringleaderResume;
    state.ringleaderResume = undefined;
    restoreRingleaderPendingOrClear(state, frame.activatedAt, frame.awakened);
}
import type { APMoveResult } from "../../schemas/moveresults.js";
import type { BoardAgent, playerid } from "../sleepers.js";
import { parseAgentUid } from "./agents.js";
import {
    applyImmigrationReturns,
    resolveDiversion,
    resolveDisguiseCopy,
    resolveDoubleSwap,
    resolveImmigration,
    resolveInformantFlip,
    resolveRecruiterPlace,
    resolveRingleaderWake,
    wakeAgent,
    type OnRevealOutcome,
} from "./abilities.js";
import { applyPolicePathProgress, resolvePolicePath } from "./police.js";
import { drawFromBag } from "./pool.js";
import type { TypesByUid } from "./pool.js";
import type { PendingAbility } from "./abilities.js";
import type { RingleaderResume } from "./ringleader.js";

export interface PlyState {
    currplayer: playerid;
    board: Map<string, BoardAgent>;
    hands: string[][];
    bags: string[][];
    typesByUid: TypesByUid;
    kills: number[];
    graveyard: Array<{ uid: string; owner: playerid; wasActive: boolean }>;
    results: APMoveResult[];
    pendingAbility?: PendingAbility;
    ringleaderResume?: RingleaderResume;
}

export function applyRecruitAction(
    state: PlyState,
    handIndex: number,
    cell: string,
): void {
    const seat = state.currplayer;
    const seatIndex = seat - 1;
    const hand = state.hands[seatIndex]!;
    const uid = hand[handIndex]!;
    hand.splice(handIndex, 1);
    const meta = state.typesByUid.get(uid) ?? parseAgentUid(uid);
    state.board.set(cell, { uid, owner: seat, type: meta.type, faceUp: false });
    state.results.push({ type: "place", where: cell, what: uid, how: "recruit" });
}

export function applyWakeAction(state: PlyState, cell: string): OnRevealOutcome {
    const agent = state.board.get(cell);
    if (agent === undefined) {
        throw new Error(`applyWakeAction: no agent at ${cell}`);
    }
    const outcome = wakeAgent(state, cell, { runAbility: true });
    if (outcome.abilityComplete) {
        state.pendingAbility = undefined;
    }
    return outcome;
}

export function applyDiversionAction(state: PlyState, from: string, to: string): void {
    resolveDiversion(state, from, to);
}

export function applyInformantAction(state: PlyState, target: string): void {
    resolveInformantFlip(state, target);
}

export function applyPoliceAction(state: PlyState, cells: string[]): void {
    resolvePolicePath(state, cells);
}

/** In-flight ply preview: apply legal jump prefix even when more captures remain. */
export function applyPoliceActionProgress(state: PlyState, cells: string[]): void {
    applyPolicePathProgress(state, cells);
}

export function applyImmigrationAction(state: PlyState, cells: string[]): void {
    resolveImmigration(state, cells);
}

/** In-flight ply preview: apply returns on the wire while immigration is still open. */
export function applyImmigrationActionProgress(state: PlyState, cells: string[]): void {
    applyImmigrationReturns(state, cells, { skipMissing: true });
}

export function applyDoubleAction(state: PlyState, target: string): void {
    resolveDoubleSwap(state, target);
}

export function applyDisguiseAction(state: PlyState, target: string): void {
    resolveDisguiseCopy(state, target);
}

export function applyRecruiterAction(state: PlyState, handIndex: number, cell: string): void {
    resolveRecruiterPlace(state, handIndex, cell);
}

export function applyRingleaderAction(state: PlyState, target: string): void {
    resolveRingleaderWake(state, target);
}

export function refillHandToFourOnState(state: PlyState): void {
    const seatIndex = state.currplayer - 1;
    const hand = state.hands[seatIndex];
    if (hand === undefined) {
        return;
    }
    if (hand.length > 4) {
        return;
    }
    while (hand.length < 4) {
        const drawn = drawFromBag(state.bags, state.hands, seatIndex);
        if (drawn === undefined) {
            break;
        }
    }
}

export function plyStateFromGame(game: {
    currplayer: playerid;
    board: Map<string, BoardAgent>;
    hands: string[][];
    bags: string[][];
    typesByUid: TypesByUid;
    kills: number[];
    graveyard: Array<{ uid: string; owner: playerid; wasActive: boolean }>;
    results: APMoveResult[];
    pendingAbility?: PendingAbility;
}): PlyState {
    return {
        currplayer: game.currplayer,
        board: new Map(
            [...game.board.entries()].map(([cell, agent]) => [cell, { ...agent }]),
        ),
        hands: game.hands.map((h) => [...h]),
        bags: game.bags.map((b) => [...b]),
        typesByUid: game.typesByUid,
        kills: [...game.kills],
        graveyard: [...game.graveyard],
        results: [...game.results],
        pendingAbility: game.pendingAbility,
        ringleaderResume: undefined,
    };
}

export function copyPlyStateToGame(
    state: PlyState,
    game: {
        board: Map<string, BoardAgent>;
        hands: string[][];
        bags: string[][];
        kills: number[];
        graveyard: Array<{ uid: string; owner: playerid; wasActive: boolean }>;
        results: APMoveResult[];
        pendingAbility?: PendingAbility;
    },
): void {
    game.board = state.board;
    game.hands = state.hands;
    game.bags = state.bags;
    game.kills = state.kills;
    game.graveyard = state.graveyard;
    game.results = state.results;
    game.pendingAbility = state.pendingAbility;
}
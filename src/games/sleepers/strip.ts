import type { APMoveResult } from "../../schemas/moveresults.js";
import type { BoardAgent, IMoveState } from "../sleepers.js";
import type { playerid } from "./agents.js";

export interface StripExportOptions {
    viewer: playerid;
    memory: boolean;
    gameover: boolean;
}

function shouldRedactSleeperType(owner: playerid, viewer: playerid, memory: boolean): boolean {
    return owner !== viewer || memory;
}

/** Seat that committed the stack frame (`currplayer` after the move). */
export function actorSeatBeforeMove(currplayer: number, numplayers: number): playerid {
    let seat = currplayer - 1;
    if (seat < 1) {
        seat = numplayers;
    }
    return seat as playerid;
}

type CaptureResult = Extract<APMoveResult, { type: "capture" }>;
type ImmigrationRemoveResult = Extract<APMoveResult, { type: "remove" }>;

function agentIdentityHiddenInChat(r: { what?: string; how?: string }, gameover: boolean): boolean {
    if (gameover) {
        return r.what === undefined;
    }
    if (r.what === undefined) {
        return true;
    }
    return r.how === "hidden";
}

/** Whether a capture result should render as a generic sleeper line in chat. */
export function captureIsHiddenInChat(r: CaptureResult, gameover: boolean): boolean {
    if (r.where === undefined) {
        return false;
    }
    return agentIdentityHiddenInChat(r, gameover);
}

/** Whether an immigration `remove` should render as a generic sleeper line in chat. */
export function immigrationRemoveIsHiddenInChat(
    r: ImmigrationRemoveResult,
    gameover: boolean,
): boolean {
    if (r.where === undefined) {
        return false;
    }
    if (r.how !== "immigration" && r.how !== "hidden") {
        return false;
    }
    return agentIdentityHiddenInChat(r, gameover);
}

/**
 * Per-viewer `_results` redaction for {@link SleepersGame.state} when the integrator passes
 * `strip: true` and `player` (same contract as `serialize`). Clients do not strip locally.
 */
export function redactResultsForExport(
    results: APMoveResult[],
    gameover: boolean,
    viewer?: playerid,
): APMoveResult[] {
    if (gameover) {
        return results.map((r) => ({ ...r }));
    }
    return results.map((r) => {
        if (r.type === "place" && r.how === "recruit" && r.what !== undefined) {
            return { ...r, what: undefined };
        }
        // Face-down jump captures: only the victim seat keeps `what`; the capturer must not learn the type until EOG.
        if (
            (r.type === "capture" || r.type === "remove") &&
            r.how === "hidden" &&
            r.what !== undefined &&
            viewer !== undefined
        ) {
            const victimOwner = r.whose as playerid | undefined;
            if (victimOwner !== undefined && viewer === victimOwner) {
                if (r.type === "remove") {
                    return { ...r, how: "immigration" as const };
                }
                return { ...r, how: undefined };
            }
            return { ...r, what: undefined };
        }
        return { ...r };
    });
}

/** Export-only clone of one stack entry for a seated client (`strip: true`, `!gameover`). */
export function redactMoveStateForExport(entry: IMoveState, opts: StripExportOptions): IMoveState {
    if (opts.gameover) {
        return {
            ...entry,
            board: new Map([...entry.board].map(([c, a]) => [c, { ...a }])),
            hands: entry.hands.map((h) => [...h]),
            bags: entry.bags.map((b) => [...b]),
            graveyard: [...entry.graveyard],
            kills: [...entry.kills],
            eliminated: [...entry.eliminated],
            typesByUid: new Map(entry.typesByUid),
            _results: entry._results.map((r) => ({ ...r })),
        };
    }

    const viewerIdx = opts.viewer - 1;
    const typesByUid = new Map(entry.typesByUid);

    const hands = entry.hands.map((hand, seatIdx) => {
        if (seatIdx === viewerIdx) {
            return [...hand];
        }
        for (const uid of hand) {
            typesByUid.delete(uid);
        }
        return [];
    });

    const bags = entry.bags.map((bag, seatIdx) => {
        if (seatIdx === viewerIdx) {
            return [...bag];
        }
        for (const uid of bag) {
            typesByUid.delete(uid);
        }
        return bag.map(() => "");
    });

    const board = new Map<string, BoardAgent>();
    for (const [cell, agent] of entry.board) {
        if (agent.faceUp) {
            board.set(cell, { ...agent });
            continue;
        }
        if (shouldRedactSleeperType(agent.owner, opts.viewer, opts.memory)) {
            typesByUid.delete(agent.uid);
            board.set(cell, { uid: agent.uid, owner: agent.owner, faceUp: false });
        } else {
            board.set(cell, { ...agent });
        }
    }

    for (const yard of entry.graveyard) {
        if (!yard.wasActive && shouldRedactSleeperType(yard.owner, opts.viewer, opts.memory)) {
            typesByUid.delete(yard.uid);
        }
    }

    return {
        ...entry,
        board,
        hands,
        bags,
        graveyard: entry.graveyard.map((y) => ({ ...y })),
        kills: [...entry.kills],
        eliminated: [...entry.eliminated],
        typesByUid,
        _results: redactResultsForExport(entry._results, false, opts.viewer),
    };
}

/** Plan alias — same as {@link redactMoveStateForExport}. */
export const redactStackForPlayer = redactMoveStateForExport;
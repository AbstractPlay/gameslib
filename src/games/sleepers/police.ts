import type { HexDir } from "../../common/graphs/hextri.js";
import { HexTriGraph } from "../../common/graphs/hextri.js";
import type { BoardAgent, playerid } from "../sleepers.js";
import { finishAbilityFollowUp } from "./ringleader.js";
import type { PlyState } from "./apply.js";
import { stepCell } from "./graph.js";
import { killAgentOnBoard } from "./goals.js";

const HEX_DIRS: HexDir[] = HexTriGraph.directions;

export function isEnemyAgent(agent: BoardAgent, currplayer: playerid): boolean {
    return agent.owner !== currplayer;
}

/** Legal one-step capture jumps from `from` for the activating seat. */
export function policeJumpsFrom(
    board: Map<string, BoardAgent>,
    currplayer: playerid,
    from: string,
): Array<{ over: string; land: string; dir: HexDir }> {
    const jumps: Array<{ over: string; land: string; dir: HexDir }> = [];
    for (const dir of HEX_DIRS) {
        const over = stepCell(from, dir);
        if (over === undefined) {
            continue;
        }
        const victim = board.get(over);
        if (victim === undefined || !isEnemyAgent(victim, currplayer)) {
            continue;
        }
        const land = stepCell(over, dir);
        if (land === undefined || board.has(land)) {
            continue;
        }
        jumps.push({ over, land, dir });
    }
    return jumps;
}

export function hasPoliceCaptureFrom(
    board: Map<string, BoardAgent>,
    currplayer: playerid,
    from: string,
): boolean {
    return policeJumpsFrom(board, currplayer, from).length > 0;
}

function findJumpToLand(
    board: Map<string, BoardAgent>,
    currplayer: playerid,
    from: string,
    land: string,
): { over: string; dir: HexDir } | undefined {
    for (const jump of policeJumpsFrom(board, currplayer, from)) {
        if (jump.land === land) {
            return { over: jump.over, dir: jump.dir };
        }
    }
    return undefined;
}

/** Where the in-flight police jump continues from (matches click routing: last path cell, else board). */
export function policeJumpFromCell(
    board: Map<string, BoardAgent>,
    currplayer: playerid,
    activatedAt: string,
    pathCells?: string[],
): string {
    if (pathCells !== undefined && pathCells.length >= 1 && pathCells[0] === activatedAt) {
        const last = pathCells[pathCells.length - 1]!;
        const onLast = board.get(last);
        if (onLast?.type === "police" && onLast.owner === currplayer) {
            return last;
        }
    }
    for (const [cell, agent] of board) {
        if (agent.type === "police" && agent.owner === currplayer) {
            return cell;
        }
    }
    return activatedAt;
}

/** Landing cells for the next mandatory/optional capture jump (in-progress police ply). */
export function policeNextJumpLands(
    board: Map<string, BoardAgent>,
    currplayer: playerid,
    activatedAt: string,
    pathCells?: string[],
): string[] {
    const from = policeJumpFromCell(board, currplayer, activatedAt, pathCells);
    return policeJumpsFrom(board, currplayer, from).map((j) => j.land);
}

function applyOnePoliceJumpOnBoard(
    board: Map<string, BoardAgent>,
    graveyard: PlyState["graveyard"],
    kills: number[],
    results: PlyState["results"],
    currplayer: playerid,
    from: string,
    land: string,
): void {
    const jump = findJumpToLand(board, currplayer, from, land);
    if (jump === undefined) {
        throw new Error(`police jump ${from} -> ${land} illegal`);
    }
    const police = board.get(from);
    if (police === undefined) {
        throw new Error(`police jump: no piece at ${from}`);
    }
    const victim = board.get(jump.over);
    killAgentOnBoard(board, graveyard, kills, jump.over, "silent");
    board.delete(from);
    board.set(land, {
        uid: police.uid,
        owner: police.owner,
        type: police.type,
        faceUp: police.faceUp,
    });
    results.push({ type: "move", from, to: land, what: police.uid });
    if (victim !== undefined) {
        results.push({
            type: "capture",
            where: jump.over,
            what: victim.uid,
            whose: victim.owner,
            ...(victim.faceUp ? {} : { how: "hidden" as const }),
        });
    } else {
        results.push({ type: "capture", where: jump.over });
    }
}

/** Dry-run a comma-separated jump path; returns false if incomplete or illegal. */
export function policePathIsComplete(
    board: Map<string, BoardAgent>,
    currplayer: playerid,
    activatedAt: string,
    cells: string[],
): boolean {
    if (cells.length < 2 || cells[0] !== activatedAt) {
        return false;
    }
    const work = new Map(
        [...board.entries()].map(([cell, agent]) => [cell, { ...agent }]),
    );
    const graveyard: PlyState["graveyard"] = [];
    const kills = [0, 0, 0];
    const results: PlyState["results"] = [];
    let pos = cells[0]!;
    const opener = work.get(pos);
    if (opener === undefined || opener.owner !== currplayer) {
        return false;
    }
    for (let i = 1; i < cells.length; i++) {
        const land = cells[i]!;
        try {
            applyOnePoliceJumpOnBoard(work, graveyard, kills, results, currplayer, pos, land);
        } catch {
            return false;
        }
        pos = land;
    }
    return !hasPoliceCaptureFrom(work, currplayer, pos);
}

/** Apply every jump in `cells` on `state`; finish the ability when no further captures remain. */
export function applyPolicePathProgress(state: PlyState, cells: string[]): void {
    if (state.pendingAbility?.type !== "police") {
        throw new Error("applyPolicePathProgress: no pending police ability");
    }
    const activatedAt = state.pendingAbility.activatedAt;
    if (cells.length < 2 || cells[0] !== activatedAt) {
        throw new Error("applyPolicePathProgress: police path must start at activated cell");
    }
    let pos = cells[0]!;
    for (let i = 1; i < cells.length; i++) {
        applyOnePoliceJumpOnBoard(
            state.board,
            state.graveyard,
            state.kills,
            state.results,
            state.currplayer,
            pos,
            cells[i]!,
        );
        pos = cells[i]!;
    }
    if (!hasPoliceCaptureFrom(state.board, state.currplayer, pos)) {
        finishAbilityFollowUp(state);
    }
}

export function resolvePolicePath(state: PlyState, cells: string[]): void {
    if (state.pendingAbility?.type !== "police") {
        throw new Error("resolvePolicePath: no pending police ability");
    }
    const activatedAt = state.pendingAbility.activatedAt;
    if (!policePathIsComplete(state.board, state.currplayer, activatedAt, cells)) {
        throw new Error("resolvePolicePath: incomplete or illegal path");
    }
    applyPolicePathProgress(state, cells);
}

export function policeRejectReason(
    state: PlyState,
    cells: string[],
    isOnBoardCell: (cell: string) => boolean,
): string | undefined {
    if (state.pendingAbility?.type !== "police") {
        return "apgames:validation.sleepers.FINISH_POLICE";
    }
    const activatedAt = state.pendingAbility.activatedAt;
    if (cells.length < 2) {
        return "apgames:validation.sleepers.INVALID_POLICE";
    }
    if (cells[0] !== activatedAt) {
        return "apgames:validation.sleepers.POLICE_WRONG_START";
    }
    for (const cell of cells) {
        if (!isOnBoardCell(cell)) {
            return "apgames:validation._general.INVALID_MOVE";
        }
    }
    const opener = state.board.get(activatedAt);
    if (opener === undefined || opener.owner !== state.currplayer) {
        return "apgames:validation.sleepers.POLICE_NO_PIECE";
    }
    if (!policePathIsComplete(state.board, state.currplayer, activatedAt, cells)) {
        const work = new Map(
            [...state.board.entries()].map(([cell, agent]) => [cell, { ...agent }]),
        );
        let pos = cells[0]!;
        for (let i = 1; i < cells.length; i++) {
            const land = cells[i]!;
            const jump = findJumpToLand(work, state.currplayer, pos, land);
            if (jump === undefined) {
                return "apgames:validation.sleepers.INVALID_POLICE";
            }
            const police = work.get(pos);
            if (police === undefined) {
                return "apgames:validation.sleepers.INVALID_POLICE";
            }
            work.delete(jump.over);
            work.delete(pos);
            work.set(land, { ...police });
            pos = land;
        }
        if (hasPoliceCaptureFrom(work, state.currplayer, pos)) {
            return "apgames:validation.sleepers.FINISH_POLICE";
        }
        return "apgames:validation.sleepers.INVALID_POLICE";
    }
    return undefined;
}
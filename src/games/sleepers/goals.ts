import type { HexDir } from "../../common/graphs/hextri.js";
import { HexTriGraph } from "../../common/graphs/hextri.js";
import type { APMoveResult } from "../../schemas/moveresults.js";
import type { BoardAgent } from "../sleepers.js";
import type { playerid } from "./agents.js";
import { OPPOSITE_EDGE_PAIRS, SLEEPERS_GRAPH, stepCell } from "./graph.js";

export const MORALE_ELIMINATION_KILLS = 10;
export const LIBERATION_SCIENTIST_COUNT = 5;

const HEX_DIRS: HexDir[] = ["NE", "E", "SE", "SW", "W", "NW"];

export interface GoalsSnapshot {
    numplayers: number;
    currplayer: playerid;
    board: Map<string, BoardAgent>;
    hands: string[][];
    bags: string[][];
    kills: number[];
    eliminated: boolean[];
}

export function isActiveSeat(seatIndex: number, eliminated: boolean[]): boolean {
    return !eliminated[seatIndex];
}

export function countsAsMilitiaForCapture(agent: BoardAgent | undefined): boolean {
    if (agent === undefined || !agent.faceUp) {
        return false;
    }
    return agent.type === "militia" || agent.type === "disguise";
}

export function countsAsScientistForLiberation(agent: BoardAgent | undefined): boolean {
    if (agent === undefined || !agent.faceUp) {
        return false;
    }
    return agent.type === "scientist" || agent.type === "disguise";
}

function activeAgentCellsForOwner(board: Map<string, BoardAgent>, owner: playerid): Set<string> {
    const out = new Set<string>();
    for (const [cell, agent] of board) {
        if (agent.owner === owner && agent.faceUp) {
            out.add(cell);
        }
    }
    return out;
}

function isCaptureSurrounded(
    cell: string,
    board: Map<string, BoardAgent>,
    g: HexTriGraph = SLEEPERS_GRAPH,
): boolean {
    for (const dir of HEX_DIRS) {
        const next = stepCell(cell, dir, g);
        if (next === undefined) {
            continue;
        }
        const occupant = board.get(next);
        if (!countsAsMilitiaForCapture(occupant)) {
            return false;
        }
    }
    return true;
}

export function captureEliminationOwners(
    board: Map<string, BoardAgent>,
    eliminated: boolean[],
): playerid[] {
    const losers = new Set<playerid>();
    for (const [cell, agent] of board) {
        if (eliminated[agent.owner - 1]) {
            continue;
        }
        if (isCaptureSurrounded(cell, board)) {
            losers.add(agent.owner);
        }
    }
    return [...losers];
}

export function moraleEliminationOwners(kills: number[], eliminated: boolean[]): playerid[] {
    const losers: playerid[] = [];
    for (let i = 0; i < kills.length; i++) {
        if (eliminated[i]) {
            continue;
        }
        if ((kills[i] ?? 0) >= MORALE_ELIMINATION_KILLS) {
            losers.push((i + 1) as playerid);
        }
    }
    return losers;
}

export function attritionEliminationOwners(snapshot: GoalsSnapshot): playerid[] {
    const losers: playerid[] = [];
    for (let seat = 1; seat <= snapshot.numplayers; seat++) {
        const idx = seat - 1;
        if (snapshot.eliminated[idx]) {
            continue;
        }
        const hand = snapshot.hands[idx]?.length ?? 0;
        const bag = snapshot.bags[idx]?.length ?? 0;
        if (hand + bag > 0) {
            continue;
        }
        let hasSleeper = false;
        for (const agent of snapshot.board.values()) {
            if (agent.owner === seat && !agent.faceUp) {
                hasSleeper = true;
                break;
            }
        }
        if (!hasSleeper) {
            losers.push(seat as playerid);
        }
    }
    return losers;
}

function connectsOppositeEdges(
    owner: playerid,
    board: Map<string, BoardAgent>,
    g: HexTriGraph = SLEEPERS_GRAPH,
): boolean {
    const active = activeAgentCellsForOwner(board, owner);
    if (active.size === 0) {
        return false;
    }
    const edges = g.getEdges();
    for (const [a, b] of OPPOSITE_EDGE_PAIRS) {
        const sideA = edges.get(a) ?? [];
        const sideB = edges.get(b) ?? [];
        if (sideConnectsSides(active, sideA, sideB, g)) {
            return true;
        }
    }
    return false;
}

function seedsTouchingSide(active: Set<string>, side: string[], g: HexTriGraph): Set<string> {
    const seeds = new Set<string>();
    for (const c of side) {
        if (active.has(c)) {
            seeds.add(c);
        }
        for (const n of g.neighbours(c)) {
            if (active.has(n)) {
                seeds.add(n);
            }
        }
    }
    return seeds;
}

function sideConnectsSides(
    active: Set<string>,
    sideA: string[],
    sideB: string[],
    g: HexTriGraph,
): boolean {
    const startCells = seedsTouchingSide(active, sideA, g);
    if (startCells.size === 0) {
        return false;
    }
    const goalCells = seedsTouchingSide(active, sideB, g);
    if (goalCells.size === 0) {
        return false;
    }
    const visited = new Set<string>(startCells);
    const queue = [...startCells];
    while (queue.length > 0) {
        const cell = queue.shift()!;
        if (goalCells.has(cell)) {
            return true;
        }
        for (const n of g.neighbours(cell)) {
            if (active.has(n) && !visited.has(n)) {
                visited.add(n);
                queue.push(n);
            }
        }
    }
    return false;
}

export function hasLiberationWin(owner: playerid, board: Map<string, BoardAgent>, g = SLEEPERS_GRAPH): boolean {
    const cells = g.listCells() as string[];
    for (const start of cells) {
        const agent = board.get(start);
        if (agent === undefined || agent.owner !== owner || !countsAsScientistForLiberation(agent)) {
            continue;
        }
        for (const dir of HEX_DIRS) {
            let run = 0;
            let cur: string | undefined = start;
            while (cur !== undefined) {
                const a = board.get(cur);
                if (a === undefined || a.owner !== owner || !countsAsScientistForLiberation(a)) {
                    break;
                }
                run++;
                if (run >= LIBERATION_SCIENTIST_COUNT) {
                    return true;
                }
                cur = stepCell(cur, dir, g);
            }
        }
    }
    return false;
}

export function hasSuccessWin(owner: playerid, board: Map<string, BoardAgent>, g = SLEEPERS_GRAPH): boolean {
    return connectsOppositeEdges(owner, board, g);
}

function activeSeats(snapshot: GoalsSnapshot): playerid[] {
    const out: playerid[] = [];
    for (let seat = 1; seat <= snapshot.numplayers; seat++) {
        if (!snapshot.eliminated[seat - 1]) {
            out.push(seat as playerid);
        }
    }
    return out;
}

export function eliminateSeat(
    seat: playerid,
    eliminated: boolean[],
    bags: string[][],
): boolean {
    const idx = seat - 1;
    if (eliminated[idx]) {
        return false;
    }
    eliminated[idx] = true;
    const bag = bags[idx];
    if (bag !== undefined) {
        bag.length = 0;
    }
    return true;
}

export type SleepersEogReason =
    | "morale"
    | "capture"
    | "attrition"
    | "liberation"
    | "success"
    | "last_opponent";

export interface GoalCheckOutcome {
    gameover: boolean;
    winner: playerid[];
    results: APMoveResult[];
}

/** Machine `eog.reason` for the declared winner(s), using rule condition names from the Sleepers rules. */
export function eogReasonForWinners(
    winner: playerid[],
    snapshot: GoalsSnapshot,
    eliminationReasons: Map<playerid, SleepersEogReason>,
): SleepersEogReason {
    const w = winner[0]!;
    const { board } = snapshot;
    if (hasLiberationWin(w, board)) {
        return "liberation";
    }
    if (hasSuccessWin(w, board)) {
        return "success";
    }
    const losers = [...eliminationReasons.keys()];
    if (losers.length === 1) {
        return eliminationReasons.get(losers[0]!) ?? "last_opponent";
    }
    return "last_opponent";
}

/** Apply morale / capture / attrition losses, then win checks. Mutates `eliminated` and `bags`. */
export function checkGoals(snapshot: GoalsSnapshot): GoalCheckOutcome {
    const results: APMoveResult[] = [];
    const { eliminated, bags, board, kills, currplayer } = snapshot;

    const lossSeats = new Set<playerid>();
    const eliminationReasons = new Map<playerid, SleepersEogReason>();
    for (const p of captureEliminationOwners(board, eliminated)) {
        lossSeats.add(p);
        eliminationReasons.set(p, "capture");
    }
    for (const p of moraleEliminationOwners(kills, eliminated)) {
        lossSeats.add(p);
        if (!eliminationReasons.has(p)) {
            eliminationReasons.set(p, "morale");
        }
    }
    for (const p of attritionEliminationOwners(snapshot)) {
        lossSeats.add(p);
        if (!eliminationReasons.has(p)) {
            eliminationReasons.set(p, "attrition");
        }
    }

    for (const p of lossSeats) {
        if (eliminateSeat(p, eliminated, bags)) {
            results.push({ type: "eliminated", who: p.toString() });
        }
    }

    const remaining = activeSeats(snapshot);
    const winCandidates = new Set<playerid>();

    if (remaining.length === 1) {
        winCandidates.add(remaining[0]!);
    }

    for (const p of remaining) {
        if (hasSuccessWin(p, board)) {
            winCandidates.add(p);
        }
        if (hasLiberationWin(p, board)) {
            winCandidates.add(p);
        }
    }

    if (winCandidates.size === 0) {
        return { gameover: false, winner: [], results };
    }

    let winner: playerid[];
    if (winCandidates.size === 1) {
        winner = [...winCandidates];
    } else if (winCandidates.has(currplayer)) {
        winner = [currplayer];
    } else {
        winner = [[...winCandidates].sort((a, b) => a - b)[0]!];
    }

    const reason = eogReasonForWinners(winner, snapshot, eliminationReasons);
    results.push({ type: "eog", reason });
    results.push({ type: "winners", players: [...winner] });
    return { gameover: true, winner, results };
}

export type KillBoardResultStyle = "capture" | "destroy" | "silent";

/** Remove an agent from the board and record the kill (morale counter for the victim). */
export function killAgentOnBoard(
    board: Map<string, BoardAgent>,
    graveyard: Array<{ uid: string; owner: playerid; wasActive: boolean }>,
    kills: number[],
    cell: string,
    resultStyle: KillBoardResultStyle = "capture",
): APMoveResult | undefined {
    const agent = board.get(cell);
    if (agent === undefined) {
        return undefined;
    }
    board.delete(cell);
    graveyard.push({ uid: agent.uid, owner: agent.owner, wasActive: agent.faceUp });
    kills[agent.owner - 1] = (kills[agent.owner - 1] ?? 0) + 1;
    if (resultStyle === "silent") {
        return undefined;
    }
    if (resultStyle === "destroy") {
        return { type: "destroy", what: agent.uid, where: cell };
    }
    return {
        type: "capture",
        where: cell,
        what: agent.uid,
        whose: agent.owner,
    };
}
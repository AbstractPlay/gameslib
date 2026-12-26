import type {
    APRenderRep,
    AreaKey,
    AreaPieces,
    Colourfuncs,
    PiecesAreaLabeledPiece,
    RowCol,
} from "@abstractplay/renderer/build/schemas/schema";
import type { StructuredRenderLabel } from "../_base.js";
import type { APMoveResult } from "../../schemas/moveresults.js";
import type { BoardAgent } from "../sleepers.js";
import type { AgentType, playerid } from "./agents.js";
import { AGENT_TYPES, RESERVE_SORT_NAMES, compareAgentTypesForReserve } from "./agents.js";
import { SLEEPERS_GRAPH } from "./graph.js";
import type { TypesByUid } from "./pool.js";
import { agentGlyphMode, ensureAgentLegendEntry } from "./glyphs.js";
import type { PendingAbility } from "./abilities.js";
import { policeNextJumpLands } from "./police.js";
import { parseActions, parsePoliceSegment } from "./moves.js";

export interface SleepersRenderInput {
    numplayers: number;
    currplayer: playerid;
    board: Map<string, BoardAgent>;
    hands: string[][];
    bags: string[][];
    graveyard: Array<{ uid: string; owner: playerid; wasActive: boolean }>;
    eliminated: boolean[];
    typesByUid: TypesByUid;
    results: APMoveResult[];
    pendingAbility?: PendingAbility;
    partialMove?: string;
    /** When true (default), include the agent icon key area. */
    showAgentKey?: boolean;
    getPlayerColour: (p: playerid) => number | string | Colourfuncs;
    seatAreaLabel: (seat: playerid, key: string) => StructuredRenderLabel;
    neutralAreaLabel: (key: string) => StructuredRenderLabel;
}

function typeForUid(types: TypesByUid, uid: string): AgentType | undefined {
    return types.get(uid)?.type;
}

function glyphKeyForAgent(
    legend: NonNullable<APRenderRep["legend"]>,
    agent: { owner: playerid; type?: AgentType; faceUp: boolean },
    typeKnown: boolean,
    colour: number | string | Colourfuncs,
): string {
    const mode = agentGlyphMode(agent.faceUp, typeKnown);
    return ensureAgentLegendEntry(legend, agent.owner, agent.type, mode, colour);
}

function glyphKeyForUid(
    legend: NonNullable<APRenderRep["legend"]>,
    uid: string,
    types: TypesByUid,
    owner: playerid,
    faceUp: boolean,
    colour: number | string | Colourfuncs,
): string {
    const meta = types.get(uid);
    const type = meta?.type;
    const typeKnown = type !== undefined;
    return glyphKeyForAgent(
        legend,
        { owner: meta?.owner ?? owner, type, faceUp },
        typeKnown,
        colour,
    );
}

function reserveCountsForSeat(bags: string[], types: TypesByUid): Map<AgentType, number> {
    const counts = new Map<AgentType, number>();
    for (const uid of bags) {
        const type = typeForUid(types, uid);
        if (type === undefined) {
            continue;
        }
        counts.set(type, (counts.get(type) ?? 0) + 1);
    }
    return counts;
}

function boardAgentForRender(
    agent: BoardAgent,
    types: TypesByUid,
): { owner: playerid; type?: AgentType; faceUp: boolean; typeKnown: boolean } {
    const meta = types.get(agent.uid);
    const type = agent.faceUp ? (agent.type ?? meta?.type) : (meta?.type ?? agent.type);
    const typeKnown = agent.faceUp ? type !== undefined : meta?.type !== undefined || agent.type !== undefined;
    return {
        owner: agent.owner,
        type,
        faceUp: agent.faceUp,
        typeKnown,
    };
}

function buildBoardString(
    input: SleepersRenderInput,
    legend: NonNullable<APRenderRep["legend"]>,
): string {
    const rows = SLEEPERS_GRAPH.listCells(true) as string[][];
    const lines: string[] = [];
    for (const row of rows) {
        const cells = row.map((cell) => {
            const agent = input.board.get(cell);
            if (agent === undefined) {
                return "-";
            }
            const colour = input.getPlayerColour(agent.owner);
            const view = boardAgentForRender(agent, input.typesByUid);
            return glyphKeyForAgent(legend, view, view.typeKnown, colour);
        });
        lines.push(cells.join(","));
    }
    return lines.join("\n");
}

function buildAgentKeyArea(
    input: SleepersRenderInput,
    legend: NonNullable<APRenderRep["legend"]>,
): AreaKey | undefined {
    if (input.showAgentKey === false) {
        return undefined;
    }
    const keyColour = input.getPlayerColour(1);
    const list = [...AGENT_TYPES].sort(compareAgentTypesForReserve).map((type) => {
        const piece = ensureAgentLegendEntry(legend, 1, type, "active", keyColour);
        return { piece, name: RESERVE_SORT_NAMES[type] };
    });
    return {
        type: "key",
        height: 0.7,
        buffer: 0.12,
        list,
        clickable: false,
    };
}

function buildHandAreas(
    input: SleepersRenderInput,
    legend: NonNullable<APRenderRep["legend"]>,
): AreaPieces[] {
    const areas: AreaPieces[] = [];
    for (let seat = 1; seat <= input.numplayers; seat++) {
        const idx = seat - 1;
        if (input.eliminated[idx]) {
            continue;
        }
        const hand = input.hands[idx] ?? [];
        if (hand.length === 0) {
            continue;
        }
        const pieces: string[] = [];
        const colour = input.getPlayerColour(seat as playerid);
        for (const uid of hand) {
            const type = typeForUid(input.typesByUid, uid);
            const key =
                type === undefined
                    ? ensureAgentLegendEntry(legend, seat as playerid, undefined, "unknown", colour)
                    : ensureAgentLegendEntry(legend, seat as playerid, type, "active", colour);
            pieces.push(key);
        }
        areas.push({
            type: "pieces",
            label: input.seatAreaLabel(seat as playerid, "apgames:validation.sleepers.LABEL_HAND"),
            pieces: pieces as [string, ...string[]],
            spacing: 0.45,
        });
    }
    return areas;
}

function buildReserveAreas(
    input: SleepersRenderInput,
    legend: NonNullable<APRenderRep["legend"]>,
): AreaPieces[] {
    const areas: AreaPieces[] = [];
    for (let seat = 1; seat <= input.numplayers; seat++) {
        const idx = seat - 1;
        if (input.eliminated[idx]) {
            continue;
        }
        const bag = input.bags[idx] ?? [];
        const counts = reserveCountsForSeat(bag, input.typesByUid);
        const entries: PiecesAreaLabeledPiece[] = [];
        const colour = input.getPlayerColour(seat as playerid);
        for (const type of [...AGENT_TYPES].sort(compareAgentTypesForReserve)) {
            const n = counts.get(type) ?? 0;
            if (n === 0) {
                continue;
            }
            const key = ensureAgentLegendEntry(legend, seat as playerid, type, "active", colour);
            entries.push({
                piece: key,
                text: `×${n}`,
                textPosition: "below",
            });
        }
        if (entries.length === 0) {
            continue;
        }
        areas.push({
            type: "pieces",
            label: input.seatAreaLabel(seat as playerid, "apgames:validation.sleepers.LABEL_RESERVE"),
            pieces: entries as [PiecesAreaLabeledPiece, ...PiecesAreaLabeledPiece[]],
            spacing: 0.35,
        });
    }
    return areas;
}

function buildGraveyardArea(
    input: SleepersRenderInput,
    legend: NonNullable<APRenderRep["legend"]>,
): AreaPieces | undefined {
    if (input.graveyard.length === 0) {
        return undefined;
    }
    const pieces: string[] = [];
    for (const entry of input.graveyard) {
        const colour = input.getPlayerColour(entry.owner);
        const type = typeForUid(input.typesByUid, entry.uid);
        if (!entry.wasActive && type === undefined) {
            pieces.push(
                ensureAgentLegendEntry(legend, entry.owner, undefined, "unknown", colour),
            );
            continue;
        }
        pieces.push(
            glyphKeyForUid(
                legend,
                entry.uid,
                input.typesByUid,
                entry.owner,
                entry.wasActive,
                colour,
            ),
        );
    }
    return {
        type: "pieces",
        label: input.neutralAreaLabel("apgames:validation.sleepers.LABEL_GRAVEYARD"),
        pieces: pieces as [string, ...string[]],
        spacing: 0.35,
    };
}

function rowCol(cell: string): RowCol {
    const [col, row] = SLEEPERS_GRAPH.algebraic2coords(cell);
    return { row, col };
}

function policePathFromPartial(partialMove: string | undefined, activatedAt: string): string[] | undefined {
    if (partialMove === undefined || partialMove.trim().length === 0) {
        return undefined;
    }
    const actions = parseActions(partialMove);
    for (let i = actions.length - 1; i >= 0; i--) {
        const parsed = parsePoliceSegment(actions[i]!);
        if (parsed !== undefined && parsed.cells[0] === activatedAt) {
            return parsed.cells;
        }
    }
    return undefined;
}

function appendResultAnnotations(rep: APRenderRep, results: APMoveResult[]): void {
    if (results.length === 0) {
        return;
    }
    const ann: NonNullable<APRenderRep["annotations"]> = rep.annotations ?? [];
    const exitCells = new Set<string>();
    for (const r of results) {
        if (r.type === "place" && r.where !== undefined) {
            ann.push({ type: "enter", targets: [rowCol(r.where)] });
        } else if (r.type === "convert" && r.where !== undefined) {
            ann.push({ type: "enter", shape: "circle", targets: [rowCol(r.where)] });
        } else if (r.type === "move" && r.from !== undefined && r.to !== undefined) {
            ann.push({
                type: "move",
                targets: [rowCol(r.from), rowCol(r.to)],
            });
        } else if (
            (r.type === "destroy" ||
                r.type === "capture" ||
                (r.type === "remove" && (r.how === "immigration" || r.how === "hidden"))) &&
            r.where !== undefined
        ) {
            exitCells.add(r.where);
        }
    }
    if (exitCells.size > 0) {
        const targets = [...exitCells].map((cell) => rowCol(cell)) as [RowCol, ...RowCol[]];
        ann.push({ type: "exit", targets });
    }
    if (ann.length > 0) {
        rep.annotations = ann;
    }
}

function appendInProgressAnnotations(rep: APRenderRep, input: SleepersRenderInput): void {
    const pending = input.pendingAbility;
    if (pending === undefined) {
        return;
    }
    if (pending.type !== "police") {
        return;
    }
    const path = policePathFromPartial(input.partialMove, pending.activatedAt);
    const lands = policeNextJumpLands(
        input.board,
        input.currplayer,
        pending.activatedAt,
        path,
    );
    if (lands.length === 0) {
        return;
    }
    const ann: NonNullable<APRenderRep["annotations"]> = rep.annotations ?? [];
    ann.push({
        type: "dots",
        targets: lands.map((cell) => rowCol(cell)) as [RowCol, ...RowCol[]],
    });
    rep.annotations = ann;
}

export function buildSleepersRender(input: SleepersRenderInput): APRenderRep {
    const legend: NonNullable<APRenderRep["legend"]> = {};

    const areas: (AreaPieces | AreaKey)[] = [];
    const key = buildAgentKeyArea(input, legend);
    if (key !== undefined) {
        areas.push(key);
    }
    areas.push(...buildHandAreas(input, legend), ...buildReserveAreas(input, legend));
    const grave = buildGraveyardArea(input, legend);
    if (grave !== undefined) {
        areas.push(grave);
    }

    const rep: APRenderRep = {
        board: {
            style: "hex-of-hex",
            minWidth: 5,
            maxWidth: 9,
        },
        legend,
        pieces: buildBoardString(input, legend),
        areas: areas.length > 0 ? areas : undefined,
    };

    appendResultAnnotations(rep, input.results);
    appendInProgressAnnotations(rep, input);
    return rep;
}
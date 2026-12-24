import {
    GameBase,
    IAPGameState,
    IClickResult,
    IIndividualState,
    IValidationResult,
    type ChatLogCollectContext,
    type ChatLogLine,
    formatCommaSeparatedCells,
} from "./_base.js";
import type { APGamesInformation } from "../schemas/gameinfo.js";
import type { AnnotationBasic, APRenderRep, MarkerFlood, RowCol } from "@abstractplay/renderer/build/schemas/schema";
import type { APMoveResult } from "../schemas/moveresults.js";
import { HexTriGraph, reviver, UserFacingError } from "../common/index.js";
import i18next from "i18next";
import { allLegalMoves } from "./hinge/moves.js";
import {
    type Board,
    enemyGroupForTag,
    flipGroupCells,
    groupRep,
} from "./hinge/groups.js";
import { canonicalCommittedSwipe, parseWire } from "./hinge/notation.js";
import { isLegalPlacement, placementRejectReason } from "./hinge/placement.js";
import { type playerid, hexSide, makeGraph, isInteriorCell } from "./hinge/layout.js";
import { legalSwipeDestinations, swipeDisplayPath, swipeOutcomesFor } from "./hinge/swipe.js";

export const gameApgamesEn = {
    validation: {
        INITIAL_INSTRUCTIONS: "Place on an empty interior cell, or click your piece and swipe to a highlighted cell.",
        NOT_YOUR_PIECE: "{{where}} is not one of your pieces.",
        NO_DESTINATIONS: "That piece has no legal swipe.",
        ILLEGAL_PLACEMENT: "You may not place at {{where}}.",
        EDGE_PLACEMENT: "{{where}} is on the border. Place on an interior cell.",
        SINGLETON_TOUCHES_ENEMY:
            "A lone stone at {{where}} cannot be placed next to an enemy. Join a friendly group or place away from enemies.",
        ILLEGAL_SWIPE: "That swipe is not legal.",
        PICK_FLIP: "Choose which enemy group to flip.",
        INVALID_FLIP: "That is not a legal group to flip.",
    },
    variants: {
        "#board": { name: "Size-7 hex", group: "board" },
        "hex-8": { name: "Size-8 hex", group: "board" },
        "hex-9": { name: "Size-9 hex", group: "board" },
        "hex-10": { name: "Size-10 hex", group: "board" },
    },
};

export const gameApresultsEn = {
    MOVE: {
        default: "{{player}} swiped {{from}} to {{to}}.",
    },
    CONVERT: {
        default_one: "{{player}} flipped the piece at {{where}}.",
        default_other: "{{player}} flipped pieces at {{where}}.",
    },
    EOG: {
        annihilate: "All opposing tokens were captured.",
        immobilize: "The opponent has no legal move.",
    },
};

interface IMoveState extends IIndividualState {
    currplayer: playerid;
    board: Map<string, playerid>;
    lastmove?: string;
}

export interface IHingeState extends IAPGameState {
    winner: playerid[];
    stack: Array<IMoveState>;
}

export class HingeGame extends GameBase {
    public static readonly gameinfo: APGamesInformation = {
        name: "Hinge",
        uid: "hinge",
        playercounts: [2],
        version: "20261221",
        dateAdded: "2026-12-21",
        description:
            "Exnihilation on a hexhex board: place interior stones or swipe around a friendly pivot to land next to and flip enemy groups.",
        urls: [
            "https://www.iggamecenter.com/en/rules/hinge",
            "https://boardgamegeek.com/boardgame/432665/hinge",
        ],
        bggid: "432665",
        people: [
            {
                type: "designer",
                name: "Corey Clark",
                urls: ["https://boardgamegeek.com/boardgamedesigner/38921/corey-clark"],
                apid: "d1cd6092-7429-4241-826b-bbc157d08d93",
            },
            {
                type: "coder",
                name: "Aaron Dalton (Perlkönig)",
                urls: [],
                apid: "124dd3ce-b309-4d14-9c8e-856e56241dfe",
            },
        ],
        variants: [
            { uid: "#board", group: "board", default: true },
            { uid: "hex-8", group: "board" },
            { uid: "hex-9", group: "board" },
            { uid: "hex-10", group: "board" },
        ],
        categories: [
            "goal>annihilate",
            "mechanic>place",
            "mechanic>move",
            "mechanic>convert",
            "board>shape>hex",
            "board>connect>hex",
            "components>simple>1per",
        ],
        flags: ["experimental"],
    };

    public numplayers = 2;
    public currplayer: playerid = 1;
    public board!: Board;
    public graph!: HexTriGraph;
    public gameover = false;
    public winner: playerid[] = [];
    public variants: string[] = [];
    public stack!: Array<IMoveState>;
    public results: Array<APMoveResult> = [];

    private side = 7;
    private dotHighlights: string[] = [];
    private enterHighlights: string[] = [];

    constructor(state?: IHingeState | string, variants?: string[]) {
        super();
        if (state === undefined) {
            if (variants !== undefined) {
                this.variants = [...variants];
            }
            const fresh: IMoveState = {
                _version: HingeGame.gameinfo.version,
                _results: [],
                _timestamp: new Date(),
                currplayer: 1,
                board: new Map(),
            };
            this.stack = [fresh];
        } else {
            if (typeof state === "string") {
                state = JSON.parse(state, reviver) as IHingeState;
            }
            if (state.game !== HingeGame.gameinfo.uid) {
                throw new Error(`The Hinge engine cannot process a game of '${state.game}'.`);
            }
            this.gameover = state.gameover;
            this.winner = [...state.winner];
            this.variants = state.variants;
            this.stack = [...state.stack];
        }
        this.applyLayout();
        this.load();
    }

    private applyLayout(): void {
        this.side = hexSide(this.variants);
        this.graph = makeGraph(this.side);
    }

    public coords2algebraic(x: number, y: number): string {
        return this.graph.coords2algebraic(x, y);
    }

    public algebraic2coords(cell: string): [number, number] {
        return this.graph.algebraic2coords(cell);
    }

    private rowCol(cell: string): RowCol {
        const [x, y] = this.algebraic2coords(cell);
        return { row: y, col: x };
    }

    public load(idx = -1): HingeGame {
        if (idx < 0) {
            idx += this.stack.length;
        }
        if (idx < 0 || idx >= this.stack.length) {
            throw new Error("Could not load the requested state from the stack.");
        }
        const state = this.stack[idx]!;
        this.currplayer = state.currplayer;
        this.board = new Map(state.board);
        this.results = [...state._results];
        this.lastmove = state.lastmove;
        this.clearUiHighlights();
        return this;
    }

    private clearUiHighlights(): void {
        this.dotHighlights = [];
        this.enterHighlights = [];
    }

    private syncUiFromWire(m: string): void {
        this.clearUiHighlights();
        const p = parseWire(m);
        const player = this.currplayer;
        if (p.kind === "swipe_partial_from") {
            this.dotHighlights = legalSwipeDestinations(this.board, this.graph, player, p.from);
            return;
        }
        if (p.kind === "swipe_partial") {
            const reps = swipeOutcomesFor(this.board, this.graph, player, p.from, p.to);
            for (const rep of reps) {
                const group = enemyGroupForTag(this.board, this.graph, player, rep);
                if (group !== undefined) {
                    for (const c of group) {
                        this.enterHighlights.push(c);
                    }
                }
            }
            return;
        }
        if (p.kind === "swipe") {
            const group = enemyGroupForTag(this.board, this.graph, player, p.xCell);
            if (group !== undefined) {
                this.enterHighlights = [...group];
            }
        }
    }

    private placementValidationMessage(cell: string): string {
        const reason = placementRejectReason(this.board, this.graph, this.currplayer, cell);
        switch (reason) {
            case "edge":
                return i18next.t("apgames:validation.hinge.EDGE_PLACEMENT", { where: cell });
            case "occupied":
                return i18next.t("apgames:validation._general.OCCUPIED", { where: cell });
            case "singleton_touches_enemy":
                return i18next.t("apgames:validation.hinge.SINGLETON_TOUCHES_ENEMY", { where: cell });
            default:
                return i18next.t("apgames:validation.hinge.ILLEGAL_PLACEMENT", { where: cell });
        }
    }

    private resolveCanonical(m: string): string | undefined {
        const p = parseWire(m);
        if (p.kind === "placement") {
            return isLegalPlacement(this.board, this.graph, this.currplayer, p.cell) ? p.cell : undefined;
        }
        if (p.kind === "swipe") {
            const group = enemyGroupForTag(this.board, this.graph, this.currplayer, p.xCell);
            if (group === undefined) {
                return undefined;
            }
            const rep = groupRep(group);
            const legal = swipeOutcomesFor(this.board, this.graph, this.currplayer, p.from, p.to);
            if (!legal.includes(rep)) {
                return undefined;
            }
            return canonicalCommittedSwipe(p.from, p.to, rep);
        }
        if (p.kind === "swipe_partial") {
            const reps = swipeOutcomesFor(this.board, this.graph, this.currplayer, p.from, p.to);
            if (reps.length === 1) {
                return canonicalCommittedSwipe(p.from, p.to, reps[0]!);
            }
            return undefined;
        }
        return undefined;
    }

    public moves(player?: playerid): string[] {
        if (this.gameover) {
            return [];
        }
        return allLegalMoves(this.board, this.graph, player ?? this.currplayer);
    }

    public handleClick(move: string, row: number, col: number): IClickResult {
        try {
            const cell = this.coords2algebraic(col, row);
            let newmove = move.toLowerCase().replace(/\s+/g, "");
            const player = this.currplayer;
            const parsed = newmove.length > 0 ? parseWire(newmove) : { kind: "empty" as const };

            if (parsed.kind === "empty" || (parsed.kind !== "swipe_partial" && parsed.kind !== "swipe_partial_from")) {
                if (!this.board.has(cell)) {
                    newmove = cell;
                } else if (this.board.get(cell) === player) {
                    newmove = `${cell}-`;
                }
            } else if (parsed.kind === "swipe_partial_from") {
                const from = parsed.from;
                if (this.board.get(cell) === player) {
                    if (cell === from) {
                        newmove = `${from}-${from}`;
                        const reps = swipeOutcomesFor(this.board, this.graph, player, from, from);
                        if (reps.length === 1) {
                            newmove = canonicalCommittedSwipe(from, from, reps[0]!);
                        }
                    } else {
                        newmove = `${cell}-`;
                    }
                } else if (!this.board.has(cell)) {
                    const reps = swipeOutcomesFor(this.board, this.graph, player, from, cell);
                    if (reps.length === 0) {
                        newmove = cell;
                    } else {
                        newmove = `${from}-${cell}`;
                        if (reps.length === 1) {
                            newmove = canonicalCommittedSwipe(from, cell, reps[0]!);
                        }
                    }
                }
            } else if (parsed.kind === "swipe_partial") {
                const opp = (3 - player) as playerid;
                if (this.board.get(cell) === opp) {
                    const group = enemyGroupForTag(this.board, this.graph, player, cell);
                    if (group !== undefined) {
                        const rep = groupRep(group);
                        const legal = swipeOutcomesFor(this.board, this.graph, player, parsed.from, parsed.to);
                        if (legal.includes(rep)) {
                            newmove = canonicalCommittedSwipe(parsed.from, parsed.to, rep);
                        }
                    }
                } else if (!this.board.has(cell)) {
                    newmove = cell;
                } else if (this.board.get(cell) === player) {
                    newmove = `${cell}-`;
                }
            }

            const result = this.validateMove(newmove) as IClickResult;
            if (result.valid) {
                if (result.complete === 1) {
                    result.move = this.resolveCanonical(newmove) ?? newmove;
                } else {
                    result.move = newmove;
                }
            } else {
                result.move = move;
            }
            return result;
        } catch (e) {
            return {
                move,
                valid: false,
                message: i18next.t("apgames:validation._general.GENERIC", {
                    move,
                    row,
                    col,
                    emessage: (e as Error).message,
                }),
            };
        }
    }

    public validateMove(m: string): IValidationResult {
        const result: IValidationResult = {
            valid: false,
            message: i18next.t("apgames:validation._general.DEFAULT_HANDLER"),
        };
        if (this.gameover) {
            result.message = i18next.t("apgames:validation._general.MOVES_GAMEOVER");
            return result;
        }
        m = m.toLowerCase().replace(/\s+/g, "");
        if (m.length === 0) {
            this.clearUiHighlights();
            result.valid = true;
            result.complete = -1;
            result.canrender = true;
            result.message = i18next.t("apgames:validation.hinge.INITIAL_INSTRUCTIONS");
            return result;
        }

        let parsed;
        try {
            parsed = parseWire(m);
        } catch {
            this.clearUiHighlights();
            result.message = i18next.t("apgames:validation._general.INVALID_MOVE", { move: m });
            return result;
        }

        if (parsed.kind === "swipe_partial_from") {
            if (this.board.get(parsed.from) !== this.currplayer) {
                this.clearUiHighlights();
                result.message = i18next.t("apgames:validation.hinge.NOT_YOUR_PIECE", { where: parsed.from });
                return result;
            }
            const dests = legalSwipeDestinations(this.board, this.graph, this.currplayer, parsed.from);
            if (dests.length === 0) {
                this.clearUiHighlights();
                result.message = i18next.t("apgames:validation.hinge.NO_DESTINATIONS");
                return result;
            }
            result.valid = true;
            result.complete = 0;
            result.canrender = true;
            result.message = i18next.t("apgames:validation.hinge.INITIAL_INSTRUCTIONS");
            this.syncUiFromWire(m);
            return result;
        }

        if (parsed.kind === "swipe_partial") {
            const reps = swipeOutcomesFor(this.board, this.graph, this.currplayer, parsed.from, parsed.to);
            if (reps.length === 0) {
                this.clearUiHighlights();
                result.message = i18next.t("apgames:validation.hinge.ILLEGAL_SWIPE");
                return result;
            }
            if (reps.length > 1) {
                result.valid = true;
                result.complete = 0;
                result.canrender = true;
                result.message = i18next.t("apgames:validation.hinge.PICK_FLIP");
                this.syncUiFromWire(m);
                return result;
            }
            m = canonicalCommittedSwipe(parsed.from, parsed.to, reps[0]!);
            parsed = parseWire(m);
        }

        const canonical = this.resolveCanonical(m);
        if (canonical === undefined) {
            this.clearUiHighlights();
            if (parsed.kind === "swipe") {
                result.message = i18next.t("apgames:validation.hinge.INVALID_FLIP");
            } else if (parsed.kind === "placement") {
                result.message = this.placementValidationMessage(parsed.cell);
            } else {
                result.message = i18next.t("apgames:validation.hinge.ILLEGAL_SWIPE");
            }
            return result;
        }

        if (!this.moves().includes(canonical)) {
            this.clearUiHighlights();
            result.message = i18next.t("apgames:validation._general.INVALID_MOVE", { move: m });
            return result;
        }

        result.valid = true;
        result.complete = 1;
        result.canrender = true;
        result.message = i18next.t("apgames:validation._general.VALID_MOVE");
        this.syncUiFromWire(canonical);
        return result;
    }

    public move(m: string, { trusted = false, partial = false } = {}): HingeGame {
        if (this.gameover) {
            throw new UserFacingError("MOVES_GAMEOVER", i18next.t("apgames:validation._general.MOVES_GAMEOVER"));
        }
        m = m.toLowerCase().replace(/\s+/g, "");
        if (m.length === 0) {
            if (partial) {
                this.clearUiHighlights();
            }
            return this;
        }

        const validation = this.validateMove(m);
        if (!validation.valid) {
            if (partial) {
                return this;
            }
            throw new UserFacingError("VALIDATION_GENERAL", validation.message);
        }
        if (partial) {
            return this;
        }
        if (!trusted && validation.complete !== 1) {
            throw new UserFacingError("VALIDATION_GENERAL", validation.message);
        }

        let canonical = m;
        const parsed = parseWire(m);
        if (parsed.kind === "swipe_partial") {
            const reps = swipeOutcomesFor(this.board, this.graph, this.currplayer, parsed.from, parsed.to);
            canonical = canonicalCommittedSwipe(parsed.from, parsed.to, reps[0]!);
        } else {
            const resolved = this.resolveCanonical(m);
            if (resolved === undefined) {
                throw new UserFacingError("VALIDATION_GENERAL", i18next.t("apgames:validation._general.INVALID_MOVE", { move: m }));
            }
            canonical = resolved;
        }

        if (!trusted && !this.moves().includes(canonical)) {
            throw new UserFacingError("VALIDATION_FAILSAFE", i18next.t("apgames:validation._general.FAILSAFE", { move: canonical }));
        }

        this.results = [];
        const player = this.currplayer;
        const wire = parseWire(canonical);

        if (wire.kind === "placement") {
            this.board.set(wire.cell, player);
            this.results.push({ type: "place", where: wire.cell });
            this.lastmove = canonical;
        } else if (wire.kind === "swipe") {
            const path = swipeDisplayPath(
                this.board,
                this.graph,
                player,
                wire.from,
                wire.to,
                wire.xCell,
            );
            this.board.delete(wire.from);
            this.board.set(wire.to, player);
            const group = enemyGroupForTag(this.board, this.graph, player, wire.xCell)!;
            const cells = [...group];
            flipGroupCells(this.board, cells, player);
            this.results.push({
                type: "move",
                who: player,
                from: wire.from,
                to: wire.to,
                what: path?.join(","),
            });
            this.results.push({
                type: "capture",
                where: cells.join(","),
                count: cells.length,
                how: "flip",
            });
            this.lastmove = canonical;
        } else {
            throw new UserFacingError("VALIDATION_GENERAL", i18next.t("apgames:validation._general.INVALID_MOVE", { move: m }));
        }

        let newplayer = (this.currplayer as number) + 1;
        if (newplayer > this.numplayers) {
            newplayer = 1;
        }
        this.currplayer = newplayer as playerid;
        this.checkEOG();
        this.clearUiHighlights();
        this.saveState();
        return this;
    }

    protected checkEOG(): HingeGame {
        const winnerBefore = this.winner.length > 0;
        const justMoved = (3 - this.currplayer) as playerid;
        const enemy = (3 - justMoved) as playerid;
        const prevBoard = this.stack[this.stack.length - 1]!.board;
        let enemyNow = 0;
        let enemyHad = false;
        for (const o of this.board.values()) {
            if (o === enemy) {
                enemyNow++;
            }
        }
        for (const o of prevBoard.values()) {
            if (o === enemy) {
                enemyHad = true;
                break;
            }
        }
        if (enemyNow === 0 && enemyHad) {
            this.gameover = true;
            this.winner = [justMoved];
            if (!winnerBefore) {
                this.results.push({ type: "eog", reason: "annihilate" });
                this.results.push({ type: "winners", players: [...this.winner] });
            }
            return this;
        }
        if (this.moves().length === 0) {
            this.gameover = true;
            this.winner = [(3 - this.currplayer) as playerid];
            if (!winnerBefore) {
                this.results.push({ type: "eog", reason: "immobilize" });
                this.results.push({ type: "winners", players: [...this.winner] });
            }
        }
        return this;
    }

    public moveState(): IMoveState {
        return {
            _version: HingeGame.gameinfo.version,
            _results: [...this.results],
            _timestamp: new Date(),
            currplayer: this.currplayer,
            board: new Map(this.board),
            lastmove: this.lastmove,
        };
    }

    public state(): IHingeState {
        return {
            game: HingeGame.gameinfo.uid,
            numplayers: this.numplayers,
            variants: this.variants,
            gameover: this.gameover,
            winner: [...this.winner],
            stack: [...this.stack],
        };
    }

    public render(): APRenderRep {
        const rows = this.graph.listCells(true) as string[][];
        let pstr = "";
        for (const row of rows) {
            if (pstr.length > 0) {
                pstr += "\n";
            }
            pstr += row
                .map((cell) => {
                    const o = this.board.get(cell);
                    if (o === 1) {
                        return "A";
                    }
                    if (o === 2) {
                        return "B";
                    }
                    return "-";
                })
                .join("");
        }

        const edgeMarkers: RowCol[] = [];
        for (const cell of this.graph.listCells() as string[]) {
            if (!isInteriorCell(this.graph, cell)) {
                edgeMarkers.push(this.rowCol(cell));
            }
        }

        const markers: MarkerFlood[] = [];
        if (edgeMarkers.length > 0) {
            markers.push({
                type: "flood",
                colour: "#888",
                opacity: 0.15,
                belowGrid: true,
                points: edgeMarkers as [RowCol, ...RowCol[]],
            });
        }

        const rep: APRenderRep = {
            board: {
                style: "hex-of-hex",
                minWidth: this.side,
                maxWidth: this.side * 2 - 1,
                markers,
            },
            legend: {
                A: { name: "piece", colour: 1 },
                B: { name: "piece", colour: 2 },
            },
            pieces: pstr,
        };

        const ann: AnnotationBasic[] = [];
        if (this.dotHighlights.length > 0) {
            ann.push({
                type: "dots",
                targets: this.dotHighlights.map((c) => this.rowCol(c)) as [RowCol, ...RowCol[]],
            });
        }
        if (this.enterHighlights.length > 0) {
            const unique = [...new Set(this.enterHighlights)];
            ann.push({
                type: "enter",
                shape: "circle",
                targets: unique.map((c) => this.rowCol(c)) as [RowCol, ...RowCol[]],
            });
        }
        const partialUiActive = this.dotHighlights.length > 0 || this.enterHighlights.length > 0;
        if (partialUiActive) {
            if (ann.length > 0) {
                rep.annotations = ann;
            }
            return rep;
        }
        for (const r of this.results) {
            if (r.type === "move" && r.from && r.to) {
                const path =
                    r.what !== undefined && r.what.length > 0
                        ? r.what.split(",")
                        : [r.from, r.to];
                for (let i = 0; i < path.length - 1; i++) {
                    const a = path[i]!;
                    const b = path[i + 1]!;
                    ann.push({
                        type: "move",
                        targets: [this.rowCol(a), this.rowCol(b)],
                    });
                }
            } else if (r.type === "place" && r.where) {
                ann.push({ type: "enter", targets: [this.rowCol(r.where)] });
            } else if (r.type === "capture" && r.how === "flip" && r.where) {
                const cells = r.where.split(",").filter((c) => c.length > 0);
                if (cells.length > 0) {
                    ann.push({
                        type: "enter",
                        shape: "circle",
                        targets: cells.map((c) => this.rowCol(c)) as [RowCol, ...RowCol[]],
                    });
                }
            }
        }
        if (ann.length > 0) {
            rep.annotations = ann;
        }
        return rep;
    }

    public collectChatLogLine(lines: ChatLogLine[], r: APMoveResult, ctx: ChatLogCollectContext): boolean {
        switch (r.type) {
            case "place":
                this.pushSeatChatLine(lines, ctx.defaultSeat, "apresults:_general.PLACE.nowhat", {
                    where: r.where ?? "",
                });
                return true;
            case "move":
                this.pushSeatChatLine(lines, (r.who ?? ctx.defaultSeat) as playerid, "apresults:hinge.MOVE.default", {
                    player: this.resolveChatPlayerName((r.who ?? ctx.defaultSeat) as playerid, ctx.players),
                    from: r.from ?? "",
                    to: r.to ?? "",
                });
                return true;
            case "capture":
                if (r.how === "flip") {
                    this.pushSeatChatLine(lines, ctx.defaultSeat, "apresults:hinge.CONVERT.default", {
                        player: this.resolveChatPlayerName(ctx.defaultSeat, ctx.players),
                        where: formatCommaSeparatedCells(r.where ?? ""),
                        count: r.count ?? 1,
                    });
                    return true;
                }
                return false;
            case "eog":
                this.pushNeutralChatLine(lines, `apresults:hinge.EOG.${r.reason ?? "annihilate"}`, {});
                return true;
            default:
                return false;
        }
    }

    public clone(): HingeGame {
        return new HingeGame(this.serialize());
    }
}
import { GameBase, IAPGameState, IClickResult, IIndividualState, IValidationResult, type ChatLogCollectContext, type ChatLogLine } from "./_base.js";
import type { APGamesInformation } from "../schemas/gameinfo.js";
import type { AnnotationBasic, APRenderRep, RowCol } from "@abstractplay/renderer/build/schemas/schema";
import type { APMoveResult } from "../schemas/moveresults.js";
import { HexTriGraph, cloneState, reviver, UserFacingError } from "../common/index.js";
import type { HexDir } from "../common/graphs/hextri.js";
import i18next from "i18next";

export const gameApgamesEn = {
    validation: {
        INITIAL_INSTRUCTIONS: "Select one of your checkers, then click an empty cell to move it forward.",
        PARTIAL: "Select the empty cell to move to, or select a different checker.",
        NOT_YOURS: "You can only move your own checkers.",
        OCCUPIED: "Moves are only to empty cells.",
        FORWARD: "Checkers may only move one cell directly forward or diagonally forward.",
        GAMEOVER: "The game is already over.",
    },
};

export const gameApresultsEn = {
    EOG: {
        immobilize: "{{player}} has no legal move and wins the game.",
    },
};

export type playerid = 1 | 2;

export interface IMoveState extends IIndividualState {
    currplayer: playerid;
    board: Map<string, playerid>;
    lastmove?: string;
}

export interface IDodoState extends IAPGameState {
    winner: playerid[];
    stack: Array<IMoveState>;
}

const DODO_GRAPH = new HexTriGraph(4, 7);

/** Fig. 1 Red corner (13 cells) on hexhex-4; Blue is the 180° rotation. */
export const DODO_RED_START = [
    "a1", "a2", "a3", "a4",
    "b2", "b3", "b4", "b5",
    "c4", "c5", "c6",
    "d6", "d7",
] as const;

export const DODO_BLUE_START = DODO_RED_START.map(c => DODO_GRAPH.rot180(c));

/** Forward on the rotated hex-of-hex board (Red toward Blue’s corner). */
const P1_FORWARD = new Set<HexDir>(["NW", "NE", "W"]);
const P2_FORWARD = new Set<HexDir>(["SW", "SE", "E"]);

export class DodoGame extends GameBase {
    public static readonly gameinfo: APGamesInformation = {
        name: "Dodo",
        uid: "dodo",
        playercounts: [2],
        version: "20261220",
        dateAdded: "2026-12-20",
        description:
            "Advance your checkers one step at a time on a hexagonal board. Each move goes to an empty cell, directly or diagonally forward. If you begin your turn with no legal move, you win.",
        notes:
            "Dodo was designed by Mark Steere in May 2021.\n\nRed and Blue take turns moving one checker of their own colour. Passing is not allowed when you have a legal move. If at the beginning of your turn you have no available move, you win immediately.",
        urls: [
            "https://www.marksteeregames.com/Dodo_rules.pdf",
            "https://www.marksteeregames.com",
        ],
        people: [
            {
                type: "designer",
                name: "Mark Steere",
                urls: ["https://www.marksteeregames.com"],
            },
            {
                type: "coder",
                name: "Aaron Dalton (Perlkönig)",
                urls: [],
                apid: "124dd3ce-b309-4d14-9c8e-856e56241dfe",
            },
        ],
        categories: ["goal>immobilize", "mechanic>move", "board>shape>hex", "board>connect>hex", "components>simple>1per"],
        flags: ["experimental"],
    };

    public numplayers = 2;
    public currplayer: playerid = 1;
    public board!: Map<string, playerid>;
    public gameover = false;
    public winner: playerid[] = [];
    public variants: string[] = [];
    public stack!: Array<IMoveState>;
    public results: Array<APMoveResult> = [];

    /** Render-only selection (not serialized). */
    private selected?: string;
    private destDots: string[] = [];

    public static initialBoard(g: HexTriGraph = DODO_GRAPH): Map<string, playerid> {
        const board = new Map<string, playerid>();
        for (const cell of DODO_RED_START) {
            board.set(cell, 1);
        }
        for (const cell of DODO_RED_START) {
            board.set(g.rot180(cell), 2);
        }
        return board;
    }

    constructor(state?: IDodoState | string, variants?: string[]) {
        super();
        if (state === undefined) {
            if (variants !== undefined) {
                this.variants = [...variants];
            }
            const fresh: IMoveState = {
                _version: DodoGame.gameinfo.version,
                _results: [],
                _timestamp: new Date(),
                currplayer: 1,
                board: DodoGame.initialBoard(),
            };
            this.stack = [fresh];
        } else {
            if (typeof state === "string") {
                state = JSON.parse(state, reviver) as IDodoState;
            }
            if (state.game !== DodoGame.gameinfo.uid) {
                throw new Error(`The Dodo engine cannot process a game of '${state.game}'.`);
            }
            this.gameover = state.gameover;
            this.winner = [...state.winner];
            this.variants = state.variants;
            this.stack = [...state.stack];
        }
        this.load();
    }

    public get graph(): HexTriGraph {
        return DODO_GRAPH;
    }

    public load(idx = -1): DodoGame {
        if (idx < 0) {
            idx += this.stack.length;
        }
        if (idx < 0 || idx >= this.stack.length) {
            throw new Error("Could not load the requested state from the stack.");
        }
        const state = this.stack[idx];
        this.currplayer = state.currplayer;
        this.board = new Map(state.board);
        this.lastmove = state.lastmove;
        this.results = [...state._results];
        this.selected = undefined;
        this.destDots = [];
        if (!this.gameover) {
            this.checkEOG();
        }
        return this;
    }

    private isForward(from: string, to: string, player: playerid): boolean {
        const bearing = this.graph.bearing(from, to);
        if (bearing === undefined) {
            return false;
        }
        return (player === 1 ? P1_FORWARD : P2_FORWARD).has(bearing);
    }

    public legalDestinations(from: string, player?: playerid): string[] {
        if (player === undefined) {
            player = this.currplayer;
        }
        const owner = this.board.get(from);
        if (owner !== player) {
            return [];
        }
        const dests: string[] = [];
        for (const to of this.graph.neighbours(from)) {
            if (this.board.has(to)) {
                continue;
            }
            if (this.isForward(from, to, player)) {
                dests.push(to);
            }
        }
        return dests.sort((a, b) => a.localeCompare(b));
    }

    public moves(player?: playerid): string[] {
        if (this.gameover) {
            return [];
        }
        if (player === undefined) {
            player = this.currplayer;
        }
        const moves: string[] = [];
        for (const [cell, owner] of this.board.entries()) {
            if (owner !== player) {
                continue;
            }
            for (const to of this.legalDestinations(cell, player)) {
                moves.push(`${cell}-${to}`);
            }
        }
        return moves.sort((a, b) => a.localeCompare(b));
    }

    public handleClick(move: string, row: number, col: number, piece?: string): IClickResult {
        try {
            const cell = this.graph.coords2algebraic(col, row);
            let newmove: string;
            if (move === "" || move.includes("-")) {
                newmove = cell;
            } else if (cell === move) {
                newmove = "";
            } else if (this.board.get(cell) === this.currplayer) {
                newmove = cell;
            } else {
                newmove = `${move}-${cell}`;
            }
            const result = this.validateMove(newmove) as IClickResult;
            if (!result.valid) {
                result.move = move.includes("-") ? "" : move;
            } else {
                result.move = newmove;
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
                    piece,
                    emessage: (e as Error).message,
                }),
            };
        }
    }

    public validateMove(m: string): IValidationResult {
        m = m.toLowerCase().replace(/\s+/g, "");
        const result: IValidationResult = {
            valid: false,
            message: i18next.t("apgames:validation._general.DEFAULT_HANDLER"),
        };
        const legal = this.moves();

        if (this.gameover) {
            result.message = i18next.t("apgames:validation.dodo.GAMEOVER");
            return result;
        }

        if (m.length === 0) {
            result.valid = true;
            result.complete = -1;
            result.canrender = true;
            result.message = i18next.t("apgames:validation.dodo.INITIAL_INSTRUCTIONS");
            return result;
        }

        if (!m.includes("-")) {
            if (this.board.get(m) !== this.currplayer) {
                result.message = i18next.t("apgames:validation.dodo.NOT_YOURS");
                return result;
            }
            result.valid = true;
            result.complete = 0;
            result.canrender = true;
            result.message = i18next.t("apgames:validation.dodo.PARTIAL");
            return result;
        }

        if (!legal.includes(m)) {
            const [from, to] = m.split("-");
            if (this.board.get(from) !== this.currplayer) {
                result.message = i18next.t("apgames:validation.dodo.NOT_YOURS");
            } else if (this.board.has(to)) {
                result.message = i18next.t("apgames:validation.dodo.OCCUPIED");
            } else if (!this.graph.neighbours(from).includes(to)) {
                result.message = i18next.t("apgames:validation._general.INVALID_MOVE", { move: m });
            } else {
                result.message = i18next.t("apgames:validation.dodo.FORWARD");
            }
            return result;
        }

        result.valid = true;
        result.complete = 1;
        result.canrender = true;
        result.message = i18next.t("apgames:validation._general.VALID_MOVE");
        return result;
    }

    public move(m: string, { trusted = false, partial = false } = {}): DodoGame {
        if (this.gameover) {
            throw new UserFacingError("MOVES_GAMEOVER", i18next.t("apgames:validation._general.MOVES_GAMEOVER"));
        }
        if (m.length === 0) {
            return this;
        }
        m = m.toLowerCase().replace(/\s+/g, "");
        if (partial && !m.includes("-")) {
            this.selected = m;
            this.destDots = this.legalDestinations(m);
            return this;
        }
        this.results = [];
        if (!trusted) {
            const v = this.validateMove(m);
            if (!v.valid) {
                throw new UserFacingError("VALIDATION_GENERAL", v.message);
            }
        }
        const [from, to] = m.split("-");
        this.board.delete(from);
        this.board.set(to, this.currplayer);
        this.results.push({ type: "move", from, to });
        this.lastmove = m;
        this.selected = undefined;
        this.destDots = [];
        this.currplayer = this.currplayer === 1 ? 2 : 1;
        this.checkEOG();
        this.saveState();
        return this;
    }

    protected checkEOG(): DodoGame {
        if (this.gameover) {
            return this;
        }
        if (this.moves().length === 0) {
            this.gameover = true;
            this.winner = [this.currplayer];
            this.results.push(
                { type: "eog", reason: "immobilize" },
                { type: "winners", players: [...this.winner] },
            );
        }
        return this;
    }

    public state(): IDodoState {
        return {
            game: DodoGame.gameinfo.uid,
            numplayers: this.numplayers,
            variants: this.variants,
            gameover: this.gameover,
            winner: [...this.winner],
            stack: [...this.stack],
        };
    }

    public moveState(): IMoveState {
        return {
            _version: DodoGame.gameinfo.version,
            _results: [...this.results],
            _timestamp: new Date(),
            currplayer: this.currplayer,
            lastmove: this.lastmove,
            board: cloneState(this.board) as Map<string, playerid>,
        };
    }

    private rowCol(cell: string): RowCol {
        const [col, row] = this.graph.algebraic2coords(cell);
        return { row, col };
    }

    public render(): APRenderRep {
        const rows = this.graph.listCells(true) as string[][];
        const pstr = rows
            .map(row => row.map(cell => {
                const owner = this.board.get(cell);
                return owner === 1 ? "A" : owner === 2 ? "B" : "-";
            }).join(","))
            .join("\n");

        const rep: APRenderRep = {
            renderer: "stacking-offset",
            board: {
                style: "hex-of-hex",
                minWidth: 4,
                maxWidth: 7,
                rotate: 30,
            },
            legend: {
                A: { name: "piece", colour: 1 },
                B: { name: "piece", colour: 2 },
            },
            pieces: pstr,
        };

        const annotations: AnnotationBasic[] = [];
        for (const r of this.results) {
            if (r.type === "move" && r.from !== undefined && r.to !== undefined) {
                annotations.push({ type: "move", targets: [this.rowCol(r.from), this.rowCol(r.to)] });
            }
        }
        if (this.selected !== undefined) {
            annotations.push({ type: "enter", targets: [this.rowCol(this.selected)] });
        }
        if (this.destDots.length > 0) {
            annotations.push({
                type: "dots",
                targets: this.destDots.map(c => this.rowCol(c)) as [RowCol, ...RowCol[]],
            });
        }
        if (annotations.length > 0) {
            rep.annotations = annotations;
        }
        return rep;
    }

    public collectChatLogLine(lines: ChatLogLine[], r: APMoveResult, ctx: ChatLogCollectContext): boolean {
        if (r.type === "move" && r.from !== undefined && r.to !== undefined) {
            this.pushSeatChatLine(lines, ctx.defaultSeat, "apresults:_general.MOVE.nowhat", {
                from: r.from,
                to: r.to,
            });
            return true;
        }
        if (r.type === "eog" && r.reason === "immobilize") {
            const w = this.winner[0] ?? ctx.currplayer;
            this.pushNeutralChatLine(lines, "apresults:dodo.EOG.immobilize", {
                player: this.resolveChatPlayerName(w, ctx.players),
            });
            return true;
        }
        return super.collectChatLogLine(lines, r, ctx);
    }

    public clone(): DodoGame {
        return new DodoGame(this.serialize());
    }
}
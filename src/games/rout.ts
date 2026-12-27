import { GameBase, type IAPGameState, type IClickResult, type IIndividualState, type IMoveOptions, type IScores, type IValidationResult } from "./_base.js";
import type { APGamesInformation } from "../schemas/gameinfo.js";
import type { APMoveResult } from "../schemas/moveresults.js";
import type { APRenderRep, AnnotationBasic, Colourfuncs, RowCol } from "@abstractplay/renderer/build/schemas/schema";
import { HexTriGraph, reviver, UserFacingError } from "../common/index.js";
import i18next from "i18next";

export const gameApgamesEn = {
    validation: {
        INITIAL_INSTRUCTIONS: "Place a stone on an unoccupied cell.",
        CAPTURE: "Select one of the marked enemy stones to capture it.",
        CONTINUE: "Place another stone. You can use the cell you just emptied.",
        BAD_CAPTURE: "You must take an enemy stone with at least three occupied neighbours.",
        QUIET: "A placement without a capture ends your turn.",
        WON: "You have captured the last enemy stone. Your turn is over.",
    },
    variants: {
        "size-2": { name: "Side 2 (7 cells)" },
        "size-3": { name: "Side 3 (19 cells)" },
        "size-4": { name: "Side 4 (37 cells)" },
        "#board": { name: "Side 5 (61 cells)" },
        "size-6": { name: "Side 6 (91 cells)" },
        "size-7": { name: "Side 7 (127 cells)" },
    },
};

type playerid = 1 | 2;
type Board = Map<string, playerid>;

interface IMoveState extends IIndividualState {
    currplayer: playerid;
    board: Board;
    lastmove?: string;
}

export interface IRoutState extends IAPGameState {
    winner: playerid[];
    stack: IMoveState[];
}

interface Turn {
    board: Board;
    results: APMoveResult[];
    targets: string[];
    won: boolean;
}

export class RoutGame extends GameBase {
    public static readonly gameinfo: APGamesInformation = {
        name: "Rout",
        uid: "rout",
        playercounts: [2],
        version: "20261225",
        dateAdded: "2026-12-25",
        description: "Place a stone on any empty cell. If any enemy stone anywhere on the board has at least three neighbours of either or both colours, capture one such stone and place again. Capture the last enemy stone to win.",
        notes: "Mark Steere designed Rout with AI assistance in December 2026.\n\nBlack plays first. After the opening placement the second player may swap colours. The stone stays where it is and White plays next.\n\nStones are neighbours if their cells share a side. After each placement, click one marked enemy stone if any are marked. You must then place again, even if the only empty cell is the one you just vacated. A placement without a capture ends your turn. Taking the last enemy stone wins immediately.\n\nIn the side 3 example on the rule sheet, Black wins with c3xc4,a2xd2,b3xa3. Each x identifies a capture. Commas separate placements in the same turn.",
        urls: ["https://www.marksteeregames.com/Rout_rules.pdf", "https://www.marksteeregames.com/"],
        people: [
            { type: "designer", name: "Mark Steere", urls: ["https://www.marksteeregames.com/"], apid: "e7a3ebf6-5b05-4548-ae95-299f75527b3f" },
            { type: "coder", name: "ChatGPT (OpenAI)" },
        ],
        variants: [
            { uid: "size-2", group: "board" },
            { uid: "size-3", group: "board" },
            { uid: "size-4", group: "board" },
            { uid: "#board" },
            { uid: "size-6", group: "board" },
            { uid: "size-7", group: "board" },
        ],
        categories: [
            "goal>annihilate",
            "mechanic>place",
            "mechanic>capture",
            "board>shape>hex",
            "board>connect>hex",
            "components>simple>1per",
        ],
        flags: ["experimental", "pie", "no-moves", "custom-randomization", "custom-colours"],
        customizations: [
            { num: 1, player: 1, default: "#151b23", explanation: "Black stones" },
            { num: 2, player: 2, default: "#ffffff", explanation: "White stones" },
        ],
    };

    public numplayers = 2;
    public currplayer: playerid = 1;
    public board: Board = new Map();
    public gameover = false;
    public winner: playerid[] = [];
    public variants: string[];
    public stack: IMoveState[];
    public results: APMoveResult[] = [];
    private readonly graph: HexTriGraph;
    private targets: string[] = [];
    private preview = false;

    constructor(state?: IRoutState | string, variants?: string[]) {
        super();
        if (state === undefined) {
            this.variants = this.applyVariantConstraints(variants);
            this.stack = [this.moveState()];
        } else {
            if (typeof state === "string") {
                state = JSON.parse(state, reviver) as IRoutState;
            }
            if (state.game !== RoutGame.gameinfo.uid) {
                throw new Error("The Rout engine cannot load a game of " + state.game + ".");
            }
            this.variants = [...state.variants];
            this.gameover = state.gameover;
            this.winner = [...state.winner];
            this.stack = [...state.stack];
        }
        const size = Number(this.variants.find(v => /^size-[23467]$/.test(v))?.slice(5) ?? 5);
        this.graph = new HexTriGraph(size, 2 * size - 1);
        this.load();
    }

    public load(idx = -1): RoutGame {
        if (idx < 0) { idx += this.stack.length; }
        const state = this.stack[idx];
        if (state === undefined) { throw new Error("Invalid Rout history index."); }
        this.currplayer = state.currplayer;
        this.board = new Map(state.board);
        this.lastmove = state.lastmove;
        this.results = [...state._results];
        this.targets = [];
        this.preview = false;
        return this;
    }

    public isPieTurn(): boolean {
        return !this.gameover && this.stack.length === 2 && this.currplayer === 2;
    }

    private vulnerable(board: Board): string[] {
        // An enemy can already be vulnerable before the placement, anywhere on the board.
        const targets: string[] = [];
        for (const [cell, owner] of board) {
            if (owner !== this.currplayer && this.graph.neighbours(cell).filter(n => board.has(n)).length >= 3) {
                targets.push(cell);
            }
        }
        return targets;
    }

    private startTurn(): Turn {
        return {board: new Map(this.board), results: [], targets: [], won: false};
    }

    // One stack entry is a whole turn. Work on a copy until every action is legal.
    private readTurn(m: string, turn: Turn): IValidationResult {
        if (this.gameover) {
            return {valid: false, message: i18next.t("apgames:validation._general.MOVES_GAMEOVER")};
        }
        if (m === "") {
            return {valid: true, complete: -1, message: i18next.t("apgames:validation.rout.INITIAL_INSTRUCTIONS")};
        }
        const steps = m.split(",");
        for (const [i, step] of steps.entries()) {
            const last = i === steps.length - 1;
            const parts = step.split("x");
            const [cell, target] = parts;
            if (parts.length > 2 || cell === "" || target === "") {
                return {valid: false, message: i18next.t("apgames:validation._general.INVALID_MOVE", {move: m})};
            }
            if (!this.graph.graph.hasNode(cell)) {
                return {valid: false, message: i18next.t("apgames:validation._general.INVALIDCELL", {cell})};
            }
            if (turn.board.has(cell)) {
                return {valid: false, message: i18next.t("apgames:validation._general.OCCUPIED", {where: cell})};
            }
            turn.board.set(cell, this.currplayer);
            turn.results.push({type: "place", where: cell});
            turn.targets = this.vulnerable(turn.board);
            if (turn.targets.length === 0) {
                if (!last || target !== undefined) {
                    return {valid: false, message: i18next.t("apgames:validation.rout.QUIET")};
                }
                break;
            }
            if (target === undefined && last) {
                return {valid: true, complete: -1, canrender: true, message: i18next.t("apgames:validation.rout.CAPTURE")};
            }
            if (!turn.targets.includes(target)) {
                return {valid: false, message: i18next.t("apgames:validation.rout.BAD_CAPTURE")};
            }
            turn.board.delete(target);
            turn.results.push({type: "capture", where: target});
            turn.targets = [];
            // Only a capture can end the game. Black's opening also leaves no enemy stones.
            turn.won = ![...turn.board.values()].some(p => p !== this.currplayer);
            if (turn.won && !last) {
                return {valid: false, message: i18next.t("apgames:validation.rout.WON")};
            }
            if (!turn.won && last) {
                return {valid: true, complete: -1, canrender: true, message: i18next.t("apgames:validation.rout.CONTINUE")};
            }
        }
        return {valid: true, complete: 1, message: i18next.t("apgames:validation._general.VALID_MOVE")};
    }

    public validateMove(m: string): IValidationResult {
        return this.readTurn(m.toLowerCase().replace(/\s+/g, ""), this.startTurn());
    }

    public handleClick(move: string, row: number, col: number): IClickResult {
        if (!Number.isInteger(row) || !Number.isInteger(col) || row < 0 || row >= this.graph.height ||
            col < 0 || col >= this.graph.rowWidthAt(row)) {
            return {valid: false, move, message: i18next.t("apgames:validation._general.UNKNOWN_CLICK")};
        }
        const m = move.toLowerCase().replace(/\s+/g, "");
        const separator = m === "" ? "" : m.lastIndexOf("x") > m.lastIndexOf(",") ? "," : "x";
        const next = m + separator + this.graph.coords2algebraic(col, row);
        const result = this.validateMove(next);
        return {...result, move: result.valid ? next : move};
    }

    public move(m: string, {partial = false}: IMoveOptions = {}): RoutGame {
        m = m.toLowerCase().replace(/\s+/g, "");
        const turn = this.startTurn();
        const result = this.readTurn(m, turn);
        if (!result.valid || (!partial && result.complete !== 1)) {
            throw new UserFacingError(this.gameover ? "MOVES_GAMEOVER" : "VALIDATION_GENERAL", result.message);
        }
        this.board = turn.board;
        this.results = turn.results;
        this.targets = turn.targets;
        this.preview = partial;
        if (partial) { return this; }

        this.lastmove = m;
        if (turn.won) {
            this.gameover = true;
            this.winner = [this.currplayer];
            this.results.push({type: "eog", reason: "elimination"}, {type: "winners", players: [...this.winner]});
        }
        this.currplayer = this.currplayer === 1 ? 2 : 1;
        this.saveState();
        return this;
    }

    public randomMove(): string {
        if (this.gameover) { return ""; }
        const board = new Map(this.board);
        const cells = this.graph.graph.nodes();
        const steps: string[] = [];
        const pick = (choices: string[]) => choices[Math.floor(Math.random() * choices.length)];
        do {
            const cell = pick(cells.filter(c => !board.has(c)));
            board.set(cell, this.currplayer);
            const targets = this.vulnerable(board);
            if (targets.length === 0) {
                steps.push(cell);
                break;
            }
            const target = pick(targets);
            board.delete(target);
            steps.push(cell + "x" + target);
        } while ([...board.values()].some(p => p !== this.currplayer));
        return steps.join(",");
    }

    public state(): IRoutState {
        return {
            game: RoutGame.gameinfo.uid, numplayers: this.numplayers, variants: [...this.variants],
            gameover: this.gameover, winner: [...this.winner], stack: [...this.stack],
        };
    }

    protected moveState(): IMoveState {
        return {
            _version: RoutGame.gameinfo.version, _timestamp: new Date(), _results: [...this.results],
            currplayer: this.currplayer, lastmove: this.lastmove, board: new Map(this.board),
        };
    }

    public clone(): RoutGame {
        return new RoutGame(this.serialize());
    }

    public sidebarScores(): IScores[] {
        const scores = [0, 0];
        for (const p of this.board.values()) { scores[p - 1]++; }
        return [{name: this.neutralAreaLabel("apgames:status.PIECESONBOARD"), scores}];
    }

    public getPlayerColour(player: playerid): Colourfuncs {
        return {func: "custom", default: player === 1 ? "#151b23" : "#ffffff", palette: player};
    }

    private renderBoard(board: Board, results: APMoveResult[], targets: string[]): APRenderRep {
        const rows = this.graph.listCells(true) as string[][];
        const pieces = rows.map(row => row.map(cell => ["-", "A", "B"][board.get(cell) ?? 0]).join("")).join("\n");
        const point = (cell: string): RowCol => {
            const [col, row] = this.graph.algebraic2coords(cell);
            return {row, col};
        };
        const annotations: AnnotationBasic[] = [];
        for (const r of results) {
            if (r.type === "place") {
                annotations.push({type: "enter", targets: [point(r.where!)]});
            } else if (r.type === "capture" && !board.has(r.where!)) {
                annotations.push({type: "exit", targets: [point(r.where!)]});
            }
        }
        for (const cell of targets) {
            annotations.push({type: "dots", targets: [point(cell)], dotShape: "ring", size: 0.5, colour: "#e39917"});
        }
        return {
            board: {style: "hex-of-hex", minWidth: this.graph.minwidth, maxWidth: this.graph.maxwidth},
            legend: {
                A: {name: "piece", paint: {fill: this.getPlayerColour(1)}},
                B: {name: "piece", paint: {fill: this.getPlayerColour(2)}},
            },
            pieces, annotations,
        };
    }

    public render(): APRenderRep | APRenderRep[] {
        const final = this.renderBoard(this.board, this.results, this.targets);
        if (this.preview || this.results.filter(r => r.type === "place").length < 2) {
            return final;
        }
        // Rewind the turn for replay. Restore each victim only after undoing any
        // later placement on its cell. Each frame shows the instant before capture.
        const board = new Map(this.board);
        const frames: APRenderRep[] = [];
        let target: string | undefined;
        for (const r of [...this.results].reverse()) {
            if (r.type === "capture") {
                target = r.where!;
                board.set(target, this.currplayer);
            } else if (r.type === "place") {
                frames.push(this.renderBoard(board, [r], target === undefined ? [] : [target]));
                board.delete(r.where!);
                target = undefined;
            }
        }
        return [...frames.reverse(), final];
    }
}

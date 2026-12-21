import {
    GameBase,
    IAPGameState,
    IClickResult,
    ICustomButton,
    IIndividualState,
    IRenderOpts,
    IValidationResult,
    type ChatLogCollectContext,
    type ChatLogLine,
} from "./_base.js";
import type { APGamesInformation } from "../schemas/gameinfo.js";
import { APRenderRep, BoardBasic } from "@abstractplay/renderer/build/schemas/schema";
import type { APMoveResult } from "../schemas/moveresults.js";
import { HexTriGraph, randomInt, reviver, shuffle, UserFacingError } from "../common/index.js";
import { Glyph } from "@abstractplay/renderer";
import i18next from "i18next";
import {
    cellCount,
    hexRenderDims,
    hexSide,
    makeHexGraph,
    isSquareEdgeCell,
    onOppositeSquareEdges,
    rulesMode,
    squareAlgebraic2coords,
    squareCoords2algebraic,
    squareEdges,
    squareSize,
    type playerid,
    type RulesMode,
} from "./anda/layout.js";
import {
    countGroupsHex,
    groupRepFromCells,
    hexGraphDistance,
    placedHexGroupContains,
    placedSquareGroupContains,
} from "./anda/smother.js";
import { simulatePlacementTurn } from "./anda/simulate.js";

/** Cancel hex-of-tri board 0.85 inset so stones nearly touch (effective ≈ 1). */
const HEX_BOARD_PIECE_SCALE = 1 / 0.85;

export const gameApgamesEn = {
    validation: {
        BAD_KOMI: "The first move of the game must be an integer for prison komi (player 1 pieces). You may not offer more than the number of cells on the board plus one.",
        BAD_PASS: "You must remove an enemy piece from the prison to pass.",
        BAD_PIE: "You may not accept pie at this point in the game.",
        INITIAL_INSTRUCTIONS_komi: "Enter the number of player 1 pieces to place in the starting prison. Player 2 will then choose a seat.",
        INITIAL_INSTRUCTIONS_pie:
            "Pass to accept komi and play second, or place two opening stones on the board to take player 1.",
        INITIAL_INSTRUCTIONS_play: "Place on an empty point, or pass to take an enemy piece from the prison (when available).",
        "INITIAL_INSTRUCTIONS_play2": "Place two stones separated by at least two empty cells.",
        "INITIAL_INSTRUCTIONS_square2": "Place two stones on opposite edges of the board.",
        SUICIDE:
            "You may not place so that the stone you placed is the only one of your colour smothered at the end of your turn.",
        NEW_GROUP: "You may not create a new group unless the board changes.",
        BLOCKED_SMOTHER: "You may not smother a group that eliminated all of your groups on the previous turn.",
        TOO_CLOSE: "Opening stones must be at least two empty cells apart.",
        NOT_OPPOSITE: "Opening stones must be on opposite board edges.",
        NOT_EDGE: "Opening stones must be placed on a board edge.",
        NEGATIVE_KOMI: "Are you sure? Negative komi is only for handicaps.",
    },
    variants: {
        "#rules": { name: "Anda" },
        anadil: { name: "Anadil", description: "Square board; breaths connect orthogonally and diagonally." },
        eneda: { name: "Eneda", description: "Square board; breaths connect orthogonally only." },
        "hex-5": { name: "Hex size 5" },
        "#board": { name: "Hex size 7" },
        "hex-9": { name: "Hex size 9" },
        "size-11": { name: "11×11 board" },
        "size-13": { name: "13×13 board" },
        "size-15": { name: "15×15 board" },
        "size-17": { name: "17×17 board" },
        "size-19": { name: "19×19 board" },
    },
    displays: {
        "swap-prison": {
            description: "Swap the colour of the pieces in the prison.",
            name: "Swap prison colours",
        },
    },
};

export const gameApresultsEn = {
    CAPTURE: {
        default: "{{player}} smothered stones at {{where}}.",
    },
    PASS: {
        default: "{{player}} took an opposing piece from the prison and passed.",
        pie: "{{player}} accepted the komi offer and plays second.",
    },
    /** Reason only — winner is shown separately via the standard `winners` result. */
    EOG: {
        annihilate: "All opposing groups have been removed.",
        immobilize: "The opponent has no legal turn.",
    },
};

export interface IMoveState extends IIndividualState {
    currplayer: playerid;
    board: Map<string, playerid>;
    lastmove?: string;
    prison: [number, number];
    komi: number;
    blockedEnemyReps: string[];
};

export interface IAndaState extends IAPGameState {
    winner: playerid[];
    stack: Array<IMoveState>;
}

export class AndaGame extends GameBase {
    public static readonly gameinfo: APGamesInformation = {
        name: "Anda",
        uid: "anda",
        playercounts: [2],
        version: "20261220",
        dateAdded: "2026-12-20",
        experimental: true,
        description:
            "Smother captures, komi pie, and prison stones on hex (Anda) or square (Anadil, Eneda) boards. Pass to spend opponent stones from the prison when available.",
        urls: [
            "https://boardgamegeek.com/boardgame/400788/anda",
            "https://boardgamegeek.com/boardgame/417602/anadil",
            "https://boardgamegeek.com/boardgame/436262/eneda",
        ],
        bggid: "400788",
        people: [
            {
                type: "designer",
                name: "Saïd Galdseid",
                urls: ["https://boardgamegeek.com/boardgamedesigner/1645282/said-galdseid"],
            },
            {
                type: "coder",
                name: "Aaron Dalton (Perlkönig)",
                urls: [],
                apid: "124dd3ce-b309-4d14-9c8e-856e56241dfe",
            },
        ],
        variants: [
            { uid: "#rules", group: "rules" },
            { uid: "anadil", group: "rules", implies: ["size-15"] },
            { uid: "eneda", group: "rules", implies: ["size-15"] },
            { uid: "hex-5", group: "board", enabledWhen: { rules: ["#rules"] } },
            { uid: "#board", enabledWhen: { rules: ["#rules"] } },
            { uid: "hex-9", group: "board", enabledWhen: { rules: ["#rules"] } },
            { uid: "size-11", group: "board", enabledWhen: { rules: ["anadil", "eneda"] } },
            { uid: "size-13", group: "board", enabledWhen: { rules: ["anadil", "eneda"] } },
            { uid: "size-15", group: "board", default: true, enabledWhen: { rules: ["anadil", "eneda"] } },
            { uid: "size-17", group: "board", enabledWhen: { rules: ["anadil", "eneda"] } },
            { uid: "size-19", group: "board", enabledWhen: { rules: ["anadil", "eneda"] } },
        ],
        categories: [
            "goal>annihilate",
            "goal>immobilize",
            "mechanic>place",
            "mechanic>capture",
            "board>shape>hex",
            "board>shape>rect",
            "board>connect>hex",
            "board>connect>rect",
            "components>simple>1per",
        ],
        flags: ["custom-buttons", "pie", "custom-randomization", "custom-colours"],
        displays: [{ uid: "swap-prison" }],
    };

    public numplayers = 2;
    public currplayer: playerid = 1;
    public board!: Map<string, playerid>;
    public gameover = false;
    public winner: playerid[] = [];
    public variants: string[] = [];
    public stack!: Array<IMoveState>;
    public results: Array<APMoveResult> = [];
    public prison: [number, number] = [0, 0];
    public komi = 0;
    public blockedEnemyReps: string[] = [];
    public mode: RulesMode = "anda";
    public hexGraph!: HexTriGraph;
    public squareBoardSize = 15;

    constructor(state?: IAndaState | string, variants?: string[]) {
        super();
        if (state === undefined) {
            if (variants !== undefined) {
                this.variants = this.applyVariantConstraints(variants);
            }
            this.applyLayout();
            const fresh: IMoveState = {
                _version: AndaGame.gameinfo.version,
                _results: [],
                _timestamp: new Date(),
                currplayer: 1,
                board: new Map(),
                prison: [0, 0],
                komi: 0,
                blockedEnemyReps: [],
            };
            this.stack = [fresh];
        } else {
            if (typeof state === "string") {
                if (!state.startsWith("{") && !state.startsWith("[")) {
                    throw new Error("Compressed game state must be decompressed before constructing the engine.");
                }
                state = JSON.parse(state, reviver) as IAndaState;
            }
            if (state.game !== AndaGame.gameinfo.uid) {
                throw new Error(`The Anda engine cannot process a game of '${state.game}'.`);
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
        this.mode = rulesMode(this.variants);
        if (this.mode === "anda") {
            const side = hexSide(this.variants);
            this.hexGraph = makeHexGraph(side);
        } else {
            this.squareBoardSize = squareSize(this.variants);
        }
    }

    public load(idx = -1): AndaGame {
        if (idx < 0) {
            idx += this.stack.length;
        }
        if (idx < 0 || idx >= this.stack.length) {
            throw new Error("Could not load the requested state from the stack.");
        }
        const state = this.stack[idx]!;
        this.results = [...state._results];
        this.currplayer = state.currplayer;
        this.board = new Map(state.board);
        this.lastmove = state.lastmove;
        this.prison = [...state.prison];
        this.komi = state.komi;
        this.blockedEnemyReps = [...state.blockedEnemyReps];
        return this;
    }

    public coords2algebraic(x: number, y: number): string {
        if (this.mode === "anda") {
            return this.hexGraph.coords2algebraic(x, y);
        }
        return squareCoords2algebraic(x, y, this.squareBoardSize);
    }

    public algebraic2coords(cell: string): [number, number] {
        if (this.mode === "anda") {
            return this.hexGraph.algebraic2coords(cell);
        }
        return squareAlgebraic2coords(cell, this.squareBoardSize);
    }

    private stripCaptureMark(m: string): string {
        return m.replace(/\s+x\d+$/i, "").replace(/\*$/, "");
    }

    private isPieTurn(): boolean {
        return this.stack.length === 2;
    }

    private isKomiTurn(): boolean {
        return this.stack.length === 1;
    }

    private inPlay(): boolean {
        return this.stack.length >= 3;
    }

    /** Each player's first main-phase turn is a double placement (after komi/pie). */
    private isTwoStoneTurn(): boolean {
        if (!this.inPlay() || this.isPieTurn()) {
            return false;
        }
        if (this.stack.length === 3 && this.currplayer === 1) {
            return true;
        }
        // P2's double after pie pass; pie takeover already placed two on the pie ply.
        if (this.stack.length === 4 && this.currplayer === 2) {
            return !this.seatsColourSwapped();
        }
        return false;
    }

    /** Pie takeover and each side's first turn both place two stones. */
    private requiresTwoStonePlacement(): boolean {
        return this.isPieTurn() || this.isTwoStoneTurn();
    }

    /** True when P2 took player 1 on the pie ply (board placement, not pass/pie). */
    private seatsColourSwapped(): boolean {
        if (this.stack.length <= 2) {
            return false;
        }
        const piePly = this.stack[2]!;
        const lm = piePly.lastmove;
        return lm !== undefined && lm !== "pass" && lm !== "pie";
    }

    private emptyBoardCells(): string[] {
        if (this.mode === "anda") {
            return (this.hexGraph.listCells(false) as string[]).filter(c => !this.board.has(c));
        }
        const cells: string[] = [];
        for (let y = 0; y < this.squareBoardSize; y++) {
            for (let x = 0; x < this.squareBoardSize; x++) {
                const c = squareCoords2algebraic(x, y, this.squareBoardSize);
                if (!this.board.has(c)) {
                    cells.push(c);
                }
            }
        }
        return cells;
    }

    private parseCells(m: string): string[] {
        const base = this.stripCaptureMark(m).toLowerCase().replace(/\s+/g, "");
        if (base === "" || base === "pass" || base === "pie") {
            return [];
        }
        return base.split(",").filter(Boolean);
    }

    private maxKomi(): number {
        return cellCount(this.mode, this.variants) + 1;
    }

    private reducePrisonInPlace(): void {
        const min = Math.min(this.prison[0], this.prison[1]);
        this.prison[0] -= min;
        this.prison[1] -= min;
    }

    private errorKey(illegal: string | undefined): string | undefined {
        switch (illegal) {
            case "suicide":
                return "apgames:validation.anda.SUICIDE";
            case "newgroup":
                return "apgames:validation.anda.NEW_GROUP";
            case "blockedsmother":
                return "apgames:validation.anda.BLOCKED_SMOTHER";
            default:
                return undefined;
        }
    }

    public validateMove(m: string): IValidationResult {
        const result: IValidationResult = {
            valid: false,
            message: i18next.t("apgames:validation._general.DEFAULT_HANDLER"),
        };
        m = m.toLowerCase().replace(/\s+/g, "");
        m = this.stripCaptureMark(m);

        if (m.length === 0) {
            let context: string = "play";
            if (this.isKomiTurn()) {
                context = "komi";
            } else if (this.isPieTurn()) {
                context = "pie";
            } else if (this.requiresTwoStonePlacement()) {
                context = this.mode === "anda" ? "play2" : "square2";
            }
            result.valid = true;
            result.complete = -1;
            result.message = i18next.t("apgames:validation.anda.INITIAL_INSTRUCTIONS", { context });
            return result;
        }

        if (this.isKomiTurn()) {
            if (!/^-?\d+$/.test(m)) {
                result.message = i18next.t("apgames:validation.anda.BAD_KOMI");
                return result;
            }
            const n = parseInt(m, 10);
            const max = this.maxKomi();
            if (isNaN(n) || n > max || n < -max) {
                result.message = i18next.t("apgames:validation.anda.BAD_KOMI");
                return result;
            }
            result.valid = true;
            result.complete = 0;
            result.message =
                n < 0
                    ? i18next.t("apgames:validation.anda.NEGATIVE_KOMI")
                    : i18next.t("apgames:validation._general.VALID_MOVE");
            return result;
        }

        if (m === "pie" || (m === "pass" && this.isPieTurn())) {
            if (!this.isPieTurn()) {
                result.message = i18next.t("apgames:validation.anda.BAD_PIE");
                return result;
            }
            result.valid = true;
            result.complete = 1;
            result.message = i18next.t("apgames:validation._general.VALID_MOVE");
            return result;
        }

        if (m === "pass") {
            if (!this.inPlay()) {
                result.message = i18next.t("apgames:validation._general.INVALID_MOVE", { move: m });
                return result;
            }
            const enemy = this.currplayer === 1 ? 2 : 1;
            if (this.prison[enemy - 1] === 0) {
                result.message = i18next.t("apgames:validation.anda.BAD_PASS");
                return result;
            }
            result.valid = true;
            result.complete = 1;
            result.message = i18next.t("apgames:validation._general.VALID_MOVE");
            return result;
        }

        if (!this.inPlay() && !this.isPieTurn()) {
            result.message = i18next.t("apgames:validation._general.INVALID_MOVE", { move: m });
            return result;
        }

        const cells = this.parseCells(m);
        if (cells.length === 0) {
            result.valid = true;
            result.complete = -1;
            const ctx = this.requiresTwoStonePlacement()
                ? this.mode === "anda"
                    ? "play2"
                    : "square2"
                : "play";
            result.message = i18next.t("apgames:validation.anda.INITIAL_INSTRUCTIONS", {
                context: ctx,
            });
            return result;
        }

        if (this.requiresTwoStonePlacement()) {
            if (cells.length !== 1 && cells.length !== 2) {
                result.message = i18next.t("apgames:validation._general.INVALID_MOVE", { move: m });
                return result;
            }
            if (cells.length === 2) {
                if (this.mode === "anda") {
                    if (hexGraphDistance(this.hexGraph, cells[0]!, cells[1]!) < 3) {
                        result.message = i18next.t("apgames:validation.anda.TOO_CLOSE");
                        return result;
                    }
                } else if (!onOppositeSquareEdges(cells[0]!, cells[1]!, this.squareBoardSize)) {
                    result.message = i18next.t("apgames:validation.anda.NOT_OPPOSITE");
                    return result;
                }
            }
        } else if (cells.length !== 1) {
            result.message = i18next.t("apgames:validation._general.INVALID_MOVE", { move: m });
            return result;
        }

        for (const cell of cells) {
            try {
                this.algebraic2coords(cell);
            } catch {
                result.message = i18next.t("apgames:validation._general.INVALIDCELL", { cell });
                return result;
            }
            const onBoard = this.mode === "anda" ? this.hexGraph.graph.hasNode(cell) : true;
            if (!onBoard) {
                result.message = i18next.t("apgames:validation._general.INVALIDCELL", { cell });
                return result;
            }
            if (this.board.has(cell)) {
                result.message = i18next.t("apgames:validation._general.OCCUPIED", { where: cell });
                return result;
            }
        }

        if (this.requiresTwoStonePlacement() && this.mode !== "anda") {
            for (const cell of cells) {
                if (!isSquareEdgeCell(cell, this.squareBoardSize)) {
                    result.message = i18next.t("apgames:validation.anda.NOT_EDGE");
                    return result;
                }
            }
        }

        const sim = simulatePlacementTurn({
            mode: this.mode,
            graph: this.mode === "anda" ? this.hexGraph : undefined,
            squareSize: this.mode === "anda" ? undefined : this.squareBoardSize,
            player: this.currplayer,
            placements: cells,
            prison: this.prison,
            board: this.board,
            blockedEnemyReps: this.blockedEnemyReps,
        });
        const err = this.errorKey(sim.illegal);
        if (err) {
            result.message = i18next.t(err);
            return result;
        }

        result.valid = true;
        if (this.requiresTwoStonePlacement() && cells.length === 1) {
            result.complete = -1;
            result.canrender = true;
            result.message = i18next.t("apgames:validation.anda.INITIAL_INSTRUCTIONS", {
                context: this.mode === "anda" ? "play2" : "square2",
            });
            return result;
        }
        result.complete = 1;
        result.message = i18next.t("apgames:validation._general.VALID_MOVE");
        return result;
    }

    public move(m: string, { trusted = false, partial = false } = {}): AndaGame {
        if (this.gameover) {
            throw new UserFacingError("MOVES_GAMEOVER", i18next.t("apgames:validation._general.MOVES_GAMEOVER"));
        }
        m = m.toLowerCase().replace(/\s+/g, "");
        const wireBase = this.stripCaptureMark(m);
        if (!trusted) {
            const v = this.validateMove(wireBase);
            if (!v.valid) {
                throw new UserFacingError("VALIDATION_GENERAL", v.message);
            }
            if (partial) {
                const partialCells = this.parseCells(wireBase);
                if (
                    !(this.requiresTwoStonePlacement() && partialCells.length === 1) &&
                    v.complete !== 1
                ) {
                    return this;
                }
            } else if (
                this.requiresTwoStonePlacement() &&
                wireBase !== "pass" &&
                wireBase !== "pie" &&
                this.parseCells(wireBase).length !== 2
            ) {
                throw new UserFacingError(
                    "VALIDATION_GENERAL",
                    i18next.t("apgames:validation.anda.INITIAL_INSTRUCTIONS", {
                        context: this.mode === "anda" ? "play2" : "square2",
                    }),
                );
            } else if (v.complete === -1) {
                throw new UserFacingError("VALIDATION_GENERAL", v.message);
            }
        }

        const partialCells = this.parseCells(wireBase);
        if (partial && this.requiresTwoStonePlacement() && partialCells.length === 1) {
            this.results = [{ type: "place", where: partialCells[0]! }];
            this.board.set(partialCells[0]!, this.currplayer);
            return this;
        }

        this.results = [];
        const enemy = this.currplayer === 1 ? 2 : 1;

        if (this.isKomiTurn()) {
            const n = parseInt(wireBase, 10);
            this.prison[0] = n;
            this.komi = n;
            this.results.push({ type: "komi", value: n });
            this.lastmove = wireBase;
        } else if (wireBase === "pie" || (wireBase === "pass" && this.isPieTurn())) {
            this.results.push({ type: "pass", why: "pie" });
            this.lastmove = wireBase === "pass" ? "pass" : "pie";
        } else if (wireBase === "pass") {
            this.prison[enemy - 1] -= 1;
            this.reducePrisonInPlace();
            this.results.push({ type: "pass" });
            this.lastmove = "pass";
        } else {
            if (this.isPieTurn()) {
                this.prison = [...this.prison].reverse() as [number, number];
                this.komi = this.komi * -1;
            }

            const mover = this.currplayer;
            const cells = this.parseCells(wireBase);
            const sim = simulatePlacementTurn({
                mode: this.mode,
                graph: this.mode === "anda" ? this.hexGraph : undefined,
                squareSize: this.mode === "anda" ? undefined : this.squareBoardSize,
                player: this.currplayer,
                placements: cells,
                prison: this.prison,
                board: this.board,
                blockedEnemyReps: this.blockedEnemyReps,
            });
            for (const cell of cells) {
                this.results.push({ type: "place", where: cell });
            }
            this.board = sim.board;
            this.prison = sim.prison;
            if (sim.captured.length > 0) {
                this.results.push({
                    type: "capture",
                    where: sim.captured.join(","),
                    count: sim.captured.length,
                });
            }

            let lastmove = cells.join(",");
            if (sim.captured.length > 0) {
                lastmove += ` x${sim.captured.length}`;
            }
            this.lastmove = lastmove;

            if (sim.lastSmotheredAllVictim !== undefined) {
                const reps: string[] = [];
                if (this.mode === "anda") {
                    for (const c of this.board.keys()) {
                        if (this.board.get(c) === mover) {
                            const g = placedHexGroupContains(this.board, this.hexGraph, mover, c);
                            if (g) {
                                const r = groupRepFromCells(g);
                                if (!reps.includes(r)) {
                                    reps.push(r);
                                }
                            }
                        }
                    }
                } else {
                    for (const c of this.board.keys()) {
                        if (this.board.get(c) === mover) {
                            const g = placedSquareGroupContains(this.board, this.squareBoardSize, mover, c);
                            if (g) {
                                const r = groupRepFromCells(g);
                                if (!reps.includes(r)) {
                                    reps.push(r);
                                }
                            }
                        }
                    }
                }
                this.blockedEnemyReps = reps;
            } else {
                this.blockedEnemyReps = [];
            }
        }

        if (this.isKomiTurn()) {
            this.currplayer = 2;
        } else {
            let newplayer = (this.currplayer as number) + 1;
            if (newplayer > this.numplayers) {
                newplayer = 1;
            }
            this.currplayer = newplayer as playerid;
        }

        this.checkEOG();
        this.saveState();
        return this;
    }

    private stoneCountOnBoard(board: Map<string, 1 | 2>, player: playerid): number {
        let n = 0;
        for (const owner of board.values()) {
            if (owner === player) {
                n++;
            }
        }
        return n;
    }

    protected checkEOG(): AndaGame {
        if (this.gameover) {
            return this;
        }
        if (this.mode === "anda" && this.stack.length >= 3) {
            const prevBoard = this.stack[this.stack.length - 1]!.board;
            const g1 = countGroupsHex(this.board, this.hexGraph, 1);
            const g2 = countGroupsHex(this.board, this.hexGraph, 2);
            const hadP1 = this.stoneCountOnBoard(prevBoard, 1) > 0;
            const hadP2 = this.stoneCountOnBoard(prevBoard, 2) > 0;
            if (g1 === 0 && g2 > 0 && hadP1) {
                this.gameover = true;
                this.winner = [2];
            } else if (g2 === 0 && g1 > 0 && hadP2) {
                this.gameover = true;
                this.winner = [1];
            }
        } else if (this.mode !== "anda" && this.stack.length >= 3) {
            const saved = this.currplayer;
            if (this.randomMove() === "") {
                this.gameover = true;
                this.winner = [enemyOf(saved)];
            }
        }

        if (this.gameover) {
            const reason = this.mode === "anda" ? "annihilate" : "immobilize";
            this.results.push({ type: "eog", reason }, { type: "winners", players: [...this.winner] });
        }
        return this;
    }

    public moves(player?: playerid): string[] {
        if (this.gameover) {
            return [];
        }
        const p = player ?? this.currplayer;
        const saved = this.currplayer;
        this.currplayer = p;
        const list: string[] = [];
        try {
            if (this.isKomiTurn()) {
                return [];
            }
            if (this.isPieTurn()) {
                list.push("pass");
            } else if (this.prison[(p === 1 ? 2 : 1) - 1] > 0) {
                list.push("pass");
            }
            if (this.requiresTwoStonePlacement()) {
                if (this.mode !== "anda") {
                    const size = this.squareBoardSize;
                    const { n, s, e, w } = squareEdges(size);
                    const tryPair = (a: string, b: string): void => {
                        const mv = `${a},${b}`;
                        const v = this.validateMove(mv);
                        if (v.valid && v.complete === 1) {
                            list.push(mv);
                        }
                    };
                    for (const a of n) {
                        for (const b of s) {
                            tryPair(a, b);
                        }
                    }
                    for (const a of e) {
                        for (const b of w) {
                            tryPair(a, b);
                        }
                    }
                    return list;
                }
                const empties = this.emptyBoardCells();
                for (let i = 0; i < empties.length; i++) {
                    for (let j = i + 1; j < empties.length; j++) {
                        if (hexGraphDistance(this.hexGraph, empties[i]!, empties[j]!) < 3) {
                            continue;
                        }
                        const mv = `${empties[i]!},${empties[j]!}`;
                        const v = this.validateMove(mv);
                        if (v.valid && v.complete === 1) {
                            list.push(mv);
                        }
                    }
                }
                return list;
            }
            for (const c of this.emptyBoardCells()) {
                const v = this.validateMove(c);
                if (v.valid && v.complete === 1) {
                    list.push(c);
                }
            }
        } finally {
            this.currplayer = saved;
        }
        return list;
    }

    private randomSinglePlacement(): string {
        const empties = shuffle(this.emptyBoardCells()) as string[];
        for (const cell of empties) {
            const v = this.validateMove(cell);
            if (v.valid && v.complete === 1) {
                return cell;
            }
        }
        return "";
    }

    private randomTwoStonePlacement(): string {
        if (this.mode !== "anda") {
            const size = this.squareBoardSize;
            const { n, s, e, w } = squareEdges(size);
            const candidates: string[] = [];
            for (const a of n) {
                for (const b of s) {
                    candidates.push(`${a},${b}`);
                }
            }
            for (const a of e) {
                for (const b of w) {
                    candidates.push(`${a},${b}`);
                }
            }
            for (const mv of shuffle(candidates) as string[]) {
                const v = this.validateMove(mv);
                if (v.valid && v.complete === 1) {
                    return mv;
                }
            }
            return "";
        }
        const empties = this.emptyBoardCells();
        if (empties.length < 2) {
            return "";
        }
        const maxAttempts = Math.min(512, empties.length * empties.length);
        const last = empties.length - 1;
        for (let t = 0; t < maxAttempts; t++) {
            const i = randomInt(last, 0);
            const j = randomInt(last, 0);
            if (i === j) {
                continue;
            }
            const a = empties[i]!;
            const b = empties[j]!;
            if (hexGraphDistance(this.hexGraph, a, b) < 3) {
                continue;
            }
            const mv = `${a},${b}`;
            const v = this.validateMove(mv);
            if (v.valid && v.complete === 1) {
                return mv;
            }
        }
        const sorted = [...empties].sort();
        for (let i = 0; i < sorted.length; i++) {
            for (let j = i + 1; j < sorted.length; j++) {
                if (hexGraphDistance(this.hexGraph, sorted[i]!, sorted[j]!) < 3) {
                    continue;
                }
                const mv = `${sorted[i]!},${sorted[j]!}`;
                const v = this.validateMove(mv);
                if (v.valid && v.complete === 1) {
                    return mv;
                }
            }
        }
        return "";
    }

    public randomMove(): string {
        if (this.isKomiTurn()) {
            const cap = Math.min(10, this.maxKomi());
            return randomInt(cap, 0).toString();
        }
        if (this.requiresTwoStonePlacement()) {
            if (this.isPieTurn() && Math.random() < 0.5) {
                return "pass";
            }
            const pair = this.randomTwoStonePlacement();
            if (pair !== "") {
                return pair;
            }
            return this.isPieTurn() ? "pass" : "";
        }
        const enemy = this.currplayer === 1 ? 2 : 1;
        if (this.prison[enemy - 1] > 0 && Math.random() < 0.1) {
            return "pass";
        }
        const mv = this.randomSinglePlacement();
        if (mv !== "") {
            return mv;
        }
        if (this.prison[enemy - 1] > 0) {
            return "pass";
        }
        return "";
    }

    public getButtons(): ICustomButton[] {
        if (this.isPieTurn()) {
            return [{ label: "apgames:buttons.acceptpie", move: "pass" }];
        }
        if (this.inPlay()) {
            const enemy = this.currplayer === 1 ? 2 : 1;
            if (this.prison[enemy - 1] > 0) {
                return [{ label: "apgames:buttons.pass", move: "pass" }];
            }
        }
        return [];
    }

    public handleClick(move: string, row: number, col: number): IClickResult {
        try {
            const cell = this.coords2algebraic(col, row);
            let newmove = move === "" ? cell : move;
            if (newmove !== "" && !newmove.includes(cell) && move !== "pass") {
                newmove = `${newmove},${cell}`;
            } else if (newmove === "") {
                newmove = cell;
            }
            const result = this.validateMove(newmove === "pass" ? "pass" : newmove) as IClickResult;
            if (!result.valid) {
                result.move = move;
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
                    piece: undefined,
                    emessage: (e as Error).message,
                }),
            };
        }
    }

    public collectChatLogLine(lines: ChatLogLine[], r: APMoveResult, ctx: ChatLogCollectContext): boolean {
        if (r.type === "pass" && r.why === "pie") {
            this.pushSeatChatLine(lines, ctx.defaultSeat, "apresults:anda.PASS.pie", {});
            return true;
        }
        if (r.type === "pass") {
            this.pushSeatChatLine(lines, ctx.defaultSeat, "apresults:anda.PASS.default", {});
            return true;
        }
        if (r.type === "capture") {
            this.pushSeatChatLine(lines, ctx.defaultSeat, "apresults:anda.CAPTURE.default", { where: r.where! });
            return true;
        }
        return super.collectChatLogLine(lines, r, ctx);
    }

    public getPlayerColour(p: playerid): number | string {
        if (this.isKomiTurn()) {
            return "#999";
        }
        if (this.isPieTurn() || this.seatsColourSwapped()) {
            return p === 1 ? 2 : 1;
        }
        return p;
    }

    public getPrisonColour(swapPrison: boolean): number | string {
        const tally = this.capturesTally();
        if (tally[0] === 0 && tally[1] === 0) {
            return "_context_background";
        }
        let swap = swapPrison;
        if (this.stack.length > 2 && this.seatsColourSwapped()) {
            swap = !swap;
        }
        if (tally[1] > 0) {
            swap = !swap;
        }
        return swap ? 2 : 1;
    }

    /** Off-board prison counts shown beside the board (same convention as Asli). */
    private capturesTally(): [number, number] {
        return [...this.prison] as [number, number];
    }

    public render(opts?: IRenderOpts): APRenderRep {
        const swapPrison = this.hasDisplay(opts, "swap-prison");
        const tally = this.capturesTally();
        const hasPrison = tally[0] > 0 || tally[1] > 0;
        const prisonPiece: Glyph[] = hasPrison
            ? [
                {
                    name: "piece",
                    colour: this.getPrisonColour(swapPrison),
                    scale: 0.85,
                },
                {
                    text: tally[0] > 0 ? tally[0].toString() : tally[1].toString(),
                    scale: 0.75,
                    rotate: null,
                },
            ]
            : [{ name: "piece-borderless", opacity: 0, scale: 0.85 }];

        let rep: APRenderRep;
        if (this.mode === "anda") {
            const legend = {
                A: { name: "piece", colour: this.getPlayerColour(1), scale: HEX_BOARD_PIECE_SCALE },
                B: { name: "piece", colour: this.getPlayerColour(2), scale: HEX_BOARD_PIECE_SCALE },
                P: prisonPiece as [Glyph, ...Glyph[]],
            };
            const side = hexSide(this.variants);
            const dims = hexRenderDims(side);
            const rows = this.hexGraph.listCells(true) as string[][];
            const rowStrings = rows.map(row =>
                row
                    .map(cell => {
                        if (!this.board.has(cell)) {
                            return "-";
                        }
                        return this.board.get(cell) === 1 ? "A" : "B";
                    })
                    .join(""),
            );
            rep = {
                board: {
                    style: "hex-of-tri",
                    minWidth: dims.minWidth,
                    maxWidth: dims.maxWidth,
                },
                legend,
                pieces: rowStrings.join("\n"),
                areas: [{ type: "key", height: 1, list: [{ name: "", piece: "P" }] }],
            };
        } else {
            const legend = {
                A: { name: "piece", colour: this.getPlayerColour(1) },
                B: { name: "piece", colour: this.getPlayerColour(2) },
                P: prisonPiece as [Glyph, ...Glyph[]],
            };
            let pstr = "";
            for (let row = 0; row < this.squareBoardSize; row++) {
                if (pstr.length > 0) {
                    pstr += "\n";
                }
                for (let col = 0; col < this.squareBoardSize; col++) {
                    const cell = squareCoords2algebraic(col, row, this.squareBoardSize);
                    pstr += this.board.has(cell) ? (this.board.get(cell) === 1 ? "A" : "B") : "-";
                }
            }
            rep = {
                board: {
                    style: "vertex",
                    width: this.squareBoardSize,
                    height: this.squareBoardSize,
                } as BoardBasic,
                legend,
                pieces: pstr,
                areas: [{ type: "key", height: 1, list: [{ name: "", piece: "P" }] }],
            };
        }

        const last = this.stack[this.stack.length - 1];
        if (last && last._results.length > 0) {
            rep.annotations = [];
            for (const r of last._results) {
                if (r.type === "place" && r.where) {
                    const [x, y] = this.algebraic2coords(r.where);
                    rep.annotations!.push({
                        type: "enter",
                        shape: "circle",
                        targets: [{ row: y, col: x }],
                    });
                } else if (r.type === "capture" && r.where) {
                    for (const cell of r.where.split(",")) {
                        const [x, y] = this.algebraic2coords(cell);
                        rep.annotations!.push({
                            type: "exit",
                            shape: "circle",
                            targets: [{ row: y, col: x }],
                        });
                    }
                }
            }
        }
        return rep;
    }

    public moveState(): IMoveState {
        return {
            _version: AndaGame.gameinfo.version,
            _results: [...this.results],
            _timestamp: new Date(),
            currplayer: this.currplayer,
            lastmove: this.lastmove,
            board: new Map(this.board),
            prison: [...this.prison],
            komi: this.komi,
            blockedEnemyReps: [...this.blockedEnemyReps],
        };
    }

    public state(): IAndaState {
        return {
            game: AndaGame.gameinfo.uid,
            numplayers: this.numplayers,
            variants: this.variants,
            gameover: this.gameover,
            winner: [...this.winner],
            stack: [...this.stack],
        };
    }

    public clone(): AndaGame {
        return new AndaGame(this.state());
    }
}

function enemyOf(p: playerid): playerid {
    return p === 1 ? 2 : 1;
}
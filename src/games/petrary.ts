import { GameBase, IAPGameState, IClickResult, ICustomButton, IIndividualState, IValidationResult, type ChatLogCollectContext, type ChatLogLine } from "./_base.js";
import type { APGamesInformation } from "../schemas/gameinfo.js";
import type { AnnotationBasic, APRenderRep, Glyph, RowCol } from "@abstractplay/renderer/build/schemas/schema";
import type { APMoveResult } from "../schemas/moveresults.js";
import { reviver, UserFacingError, cloneState } from "../common/index.js";
import i18next from "i18next";
import { HexTriGraph, type HexDir } from "../common/graphs/hextri.js";

export const gameApgamesEn = {
    validation: {
        INITIAL_INSTRUCTIONS: "Select one of your pieces or stacks to move it, or a stack to launch its bottom soldier.",
        MUST_PASS: "You have no legal moves and must pass.",
        PARTIAL: "Select an empty space or a friendly lone soldier to step to, or an enemy piece in a straight line to launch at (stacks only).",
        NOT_YOURS: "You can only move your own pieces.",
        BACKWARD: "Pieces and stacks can only step forward or sideways, never backward.",
        NOT_ADJACENT: "Steps are to an adjacent space only.",
        BAD_STACK: "You can only stack a lone piece onto an adjacent lone friendly soldier.",
        LAUNCH_LONE: "Only the bottom soldier of a stack can be launched.",
        LAUNCH_LINE: "A launch must travel in a straight line over empty spaces.",
        LAUNCH_TARGET: "A launch must land on an enemy piece.",
        LAUNCH_GENERAL: "A general, and any stack topped by a general, cannot be hit.",
        CANNOT_PASS: "You may only pass when you have no other legal move.",
    },
};

export const gameApresultsEn = {
    STEP: {
        stack: "{{player}} moved a stack from {{from}} to {{to}}.",
    },
    STACK: {
        default: "{{player}} stacked a {{what}} from {{from}} onto the soldier at {{to}}.",
    },
    LAUNCH: {
        default: "{{player}} launched a soldier from {{from}} and hit the enemy {{what}} at {{to}}.",
    },
    EOG: {
        sovereign: "The game has ended because a sovereign was hit.",
        farrow: "The game has ended because a sovereign began its turn on the far row.",
        consecutive_passes: "The game has ended in a draw because both players passed in a row.",
    },
};

export type playerid = 1|2;
/** S = soldier, G = general, K = sovereign */
export type PieceType = "S"|"G"|"K";
export type Piece = [PieceType, playerid];

const pieceNames: Record<PieceType, string> = { S: "soldier", G: "general", K: "sovereign" };
const allDirs: HexDir[] = ["NE", "E", "SE", "SW", "W", "NW"];

export interface IMoveState extends IIndividualState {
    currplayer: playerid;
    /** each cell holds a stack listed bottom first */
    board: Map<string, Piece[]>;
    lastmove?: string;
};

export interface IPetraryState extends IAPGameState {
    winner: playerid[];
    stack: Array<IMoveState>;
};

export class PetraryGame extends GameBase {
    public static readonly gameinfo: APGamesInformation = {
        name: "Petrary",
        uid: "petrary",
        playercounts: [2],
        version: "20261208",
        dateAdded: "2026-12-25",
        description: "Each side's soldiers, general, and sovereign advance across a hexagonal board. Pair soldiers into stacks and launch the bottom soldier of a stack at an enemy piece in a straight line, removing both. Hit the enemy sovereign, or begin your turn with your own sovereign on the far row, to win.",
        notes: "Red moves first. Forward means the two directions toward the far edge; sideways means along the row. Notation: `c3-d3` steps (or stacks onto a friendly soldier), `c3xf6` launches the bottom soldier of the stack on c3 at the enemy piece on f6. If you have no legal action you must pass; if both players pass in a row, the game is a draw.",
        urls: [
            "https://cjffield.com/petrary/petrary.html",
            "https://boardgamegeek.com/boardgame/485530/petrary"
        ],
        bggid: "485530",
        people: [
            {
                type: "designer",
                name: "Christopher Field",
                urls: ["https://cjffield.com"],
                apid: "a82c4aa8-7d43-4661-b027-17afd1d1586f",
            },
            {
                type: "coder",
                name: "ManaT",
                urls: [],
                apid: "a82c4aa8-7d43-4661-b027-17afd1d1586f",
            }
        ],
        categories: ["goal>royal-capture", "goal>breakthrough", "mechanic>capture", "mechanic>move", "mechanic>stack", "mechanic>differentiate", "board>shape>hex", "board>connect>hex", "components>special"],
        flags: ["custom-buttons", "custom-rotation", "perspective"],
    };

    public numplayers = 2;
    public currplayer: playerid = 1;
    public board!: Map<string, Piece[]>;
    public graph: HexTriGraph = new HexTriGraph(5, 9);
    public gameover = false;
    public winner: playerid[] = [];
    public variants: string[] = [];
    public stack!: Array<IMoveState>;
    public results: Array<APMoveResult> = [];
    /** mid-move selection (render only, never saved) */
    private selected?: string;
    private stepDots: string[] = [];
    private launchDots: string[] = [];

    /** Starting position: three nearest rows (5, 6, 7 spaces), sovereign mid back row, general mid front row. */
    public static initialBoard(): Map<string, Piece[]> {
        const board = new Map<string, Piece[]>();
        const rows: [string, number, playerid][] = [
            ["a", 5, 1], ["b", 6, 1], ["c", 7, 1],
            ["i", 5, 2], ["h", 6, 2], ["g", 7, 2],
        ];
        for (const [row, width, p] of rows) {
            for (let i = 1; i <= width; i++) {
                board.set(`${row}${i}`, [["S", p]]);
            }
        }
        board.set("a3", [["K", 1]]);
        board.set("c4", [["G", 1]]);
        board.set("i3", [["K", 2]]);
        board.set("g4", [["G", 2]]);
        return board;
    }

    constructor(state?: IPetraryState | string) {
        super();
        if (state === undefined) {
            const fresh: IMoveState = {
                _version: PetraryGame.gameinfo.version,
                _results: [],
                _timestamp: new Date(),
                currplayer: 1,
                board: PetraryGame.initialBoard(),
            };
            this.stack = [fresh];
        } else {
            if (typeof state === "string") {
                state = JSON.parse(state, reviver) as IPetraryState;
            }
            if (state.game !== PetraryGame.gameinfo.uid) {
                throw new Error(`The Petrary engine cannot process a game of '${state.game}'.`);
            }
            this.gameover = state.gameover;
            this.winner = [...state.winner];
            this.variants = state.variants;
            this.stack = [...state.stack];
        }
        this.load();
    }

    public load(idx = -1): PetraryGame {
        if (idx < 0) {
            idx += this.stack.length;
        }
        if ( (idx < 0) || (idx >= this.stack.length) ) {
            throw new Error("Could not load the requested state from the stack.");
        }
        const state = this.stack[idx];
        this.currplayer = state.currplayer;
        this.board = cloneState(state.board) as Map<string, Piece[]>;
        this.lastmove = state.lastmove;
        this.results = [...state._results];
        this.selected = undefined;
        this.stepDots = [];
        this.launchDots = [];
        return this;
    }

    private stepDirs(player: playerid): HexDir[] {
        return player === 1 ? ["NW", "NE", "W", "E"] : ["SW", "SE", "W", "E"];
    }

    /** Row letter of the far row for a player (the enemy's back row). */
    private farRow(player: playerid): string {
        return player === 1 ? "i" : "a";
    }

    private neighbour(cell: string, dir: HexDir): string | undefined {
        const [x, y] = this.graph.algebraic2coords(cell);
        const next = this.graph.move(x, y, dir);
        return next === undefined ? undefined : this.graph.coords2algebraic(...next);
    }

    private ray(cell: string, dir: HexDir): string[] {
        const [x, y] = this.graph.algebraic2coords(cell);
        return this.graph.ray(x, y, dir).map(pt => this.graph.coords2algebraic(...pt));
    }

    private owner(cell: string): playerid | undefined {
        const contents = this.board.get(cell);
        return contents === undefined ? undefined : contents[contents.length - 1][1];
    }

    private isLoneSoldier(cell: string, player: playerid): boolean {
        const contents = this.board.get(cell);
        return contents !== undefined && contents.length === 1 && contents[0][0] === "S" && contents[0][1] === player;
    }

    /** The first occupied cell along each line from `from`, if it is a hittable enemy. */
    private launchTargets(from: string, player: playerid): string[] {
        const targets: string[] = [];
        for (const dir of allDirs) {
            for (const cell of this.ray(from, dir)) {
                const contents = this.board.get(cell);
                if (contents === undefined) { continue; }
                const top = contents[contents.length - 1];
                if (top[1] !== player && top[0] !== "G") {
                    targets.push(cell);
                }
                break;
            }
        }
        return targets;
    }

    private realMoves(player: playerid): string[] {
        const moves: string[] = [];
        for (const [cell, contents] of this.board.entries()) {
            if (contents[contents.length - 1][1] !== player) { continue; }
            for (const dir of this.stepDirs(player)) {
                const next = this.neighbour(cell, dir);
                if (next === undefined) { continue; }
                if (!this.board.has(next) || (contents.length === 1 && this.isLoneSoldier(next, player))) {
                    moves.push(`${cell}-${next}`);
                }
            }
            if (contents.length === 2) {
                for (const target of this.launchTargets(cell, player)) {
                    moves.push(`${cell}x${target}`);
                }
            }
        }
        return moves.sort();
    }

    public moves(player?: playerid): string[] {
        if (this.gameover) { return []; }
        if (player === undefined) {
            player = this.currplayer;
        }
        const moves = this.realMoves(player);
        return moves.length > 0 ? moves : ["pass"];
    }

    public getButtons(): ICustomButton[] {
        if (!this.gameover && this.realMoves(this.currplayer).length === 0) {
            return [{ label: "apgames:buttons.pass", move: "pass" }];
        }
        return [];
    }

    public randomMove(): string {
        const moves = this.moves();
        return moves[Math.floor(Math.random() * moves.length)];
    }

    public handleClick(move: string, row: number, col: number, piece?: string): IClickResult {
        try {
            const cell = this.graph.coords2algebraic(col, row);
            let newmove: string;
            if (move === "" || move.includes("-") || move.includes("x")) {
                newmove = cell;
            } else if (cell === move) {
                newmove = "";
            } else if (this.owner(cell) === this.currplayer && !(this.isLoneSoldier(cell, this.currplayer) && this.board.get(move)?.length === 1 && this.graph.neighbours(move).includes(cell))) {
                // reselect a different friendly piece unless this is a legal stacking target
                newmove = cell;
            } else if (this.owner(cell) !== undefined && this.owner(cell) !== this.currplayer) {
                newmove = `${move}x${cell}`;
            } else {
                newmove = `${move}-${cell}`;
            }
            const result = this.validateMove(newmove) as IClickResult;
            result.move = result.valid ? newmove : "";
            return result;
        } catch (e) {
            return {
                move,
                valid: false,
                message: i18next.t("apgames:validation._general.GENERIC", {move, row, col, piece, emessage: (e as Error).message})
            };
        }
    }

    public validateMove(m: string): IValidationResult {
        m = m.toLowerCase().replace(/\s+/g, "");
        const result: IValidationResult = {valid: false, message: i18next.t("apgames:validation._general.DEFAULT_HANDLER")};
        const real = this.realMoves(this.currplayer);

        if (m.length === 0) {
            result.valid = true;
            result.complete = -1;
            result.canrender = true;
            result.message = real.length === 0 ?
                i18next.t("apgames:validation.petrary.MUST_PASS") :
                i18next.t("apgames:validation.petrary.INITIAL_INSTRUCTIONS");
            return result;
        }

        if (m === "pass") {
            if (real.length > 0) {
                result.message = i18next.t("apgames:validation.petrary.CANNOT_PASS");
                return result;
            }
            result.valid = true;
            result.complete = 1;
            result.message = i18next.t("apgames:validation._general.VALID_MOVE");
            return result;
        }

        const cells = m.split(/[-x]/);
        if (cells.length > 2 || (cells.length === 2 && !/^[a-z]+\d+[-x][a-z]+\d+$/.test(m))) {
            result.message = i18next.t("apgames:validation._general.INVALID_MOVE", {move: m});
            return result;
        }
        const allcells = this.graph.listCells() as string[];
        for (const cell of cells) {
            if (!allcells.includes(cell)) {
                result.message = i18next.t("apgames:validation._general.INVALIDCELL", {cell});
                return result;
            }
        }
        const from = cells[0];
        const fromContents = this.board.get(from);
        if (fromContents === undefined) {
            result.message = i18next.t("apgames:validation._general.NONEXISTENT", {where: from});
            return result;
        }
        if (this.owner(from) !== this.currplayer) {
            result.message = i18next.t("apgames:validation.petrary.NOT_YOURS");
            return result;
        }
        if (cells.length === 1) {
            result.valid = true;
            result.complete = -1;
            result.canrender = true;
            result.message = i18next.t("apgames:validation.petrary.PARTIAL");
            return result;
        }

        const to = cells[1];
        if (m.includes("x")) {
            if (fromContents.length !== 2) {
                result.message = i18next.t("apgames:validation.petrary.LAUNCH_LONE");
                return result;
            }
            const dir = this.graph.bearing(from, to);
            if (dir === undefined) {
                result.message = i18next.t("apgames:validation.petrary.LAUNCH_LINE");
                return result;
            }
            for (const cell of this.ray(from, dir)) {
                if (cell === to) { break; }
                if (this.board.has(cell)) {
                    result.message = i18next.t("apgames:validation.petrary.LAUNCH_LINE");
                    return result;
                }
            }
            const target = this.board.get(to);
            if (target === undefined || target[target.length - 1][1] === this.currplayer) {
                result.message = i18next.t("apgames:validation.petrary.LAUNCH_TARGET");
                return result;
            }
            if (target[target.length - 1][0] === "G") {
                result.message = i18next.t("apgames:validation.petrary.LAUNCH_GENERAL");
                return result;
            }
        } else {
            const dir = allDirs.find(d => this.neighbour(from, d) === to);
            if (dir === undefined) {
                result.message = i18next.t("apgames:validation.petrary.NOT_ADJACENT");
                return result;
            }
            if (!this.stepDirs(this.currplayer).includes(dir)) {
                result.message = i18next.t("apgames:validation.petrary.BACKWARD");
                return result;
            }
            if (this.board.has(to) && !(fromContents.length === 1 && this.isLoneSoldier(to, this.currplayer))) {
                result.message = i18next.t("apgames:validation.petrary.BAD_STACK");
                return result;
            }
        }

        result.valid = true;
        result.complete = 1;
        result.message = i18next.t("apgames:validation._general.VALID_MOVE");
        return result;
    }

    public move(m: string, {trusted = false, partial = false} = {}): PetraryGame {
        if (this.gameover) {
            throw new UserFacingError("MOVES_GAMEOVER", i18next.t("apgames:validation._general.MOVES_GAMEOVER"));
        }
        m = m.toLowerCase().replace(/\s+/g, "");
        if (!trusted) {
            const result = this.validateMove(m);
            if (!result.valid) {
                throw new UserFacingError("VALIDATION_GENERAL", result.message);
            }
            if (!partial && !this.moves().includes(m)) {
                throw new UserFacingError("VALIDATION_FAILSAFE", i18next.t("apgames:validation._general.FAILSAFE", {move: m}));
            }
        }

        if (m.length === 0) {
            return this;
        }
        if (partial && !m.includes("-") && !m.includes("x") && m !== "pass") {
            // a lone selected piece: show it and where it can go, keeping the last-move arrows
            this.selected = m;
            const mine = this.realMoves(this.currplayer).filter(mv => mv.startsWith(m) && /[-x]/.test(mv[m.length]));
            this.stepDots = mine.filter(mv => mv.includes("-")).map(mv => mv.split("-")[1]);
            this.launchDots = mine.filter(mv => mv.includes("x")).map(mv => mv.split("x")[1]);
            return this;
        }

        this.results = [];

        let sovereignHit = false;
        if (m === "pass") {
            this.results.push({type: "pass"});
        } else if (m.includes("x")) {
            const [from, to] = m.split("x");
            const launcher = this.board.get(from)!;
            launcher.shift();
            const target = this.board.get(to)!;
            const hit = target.pop()!;
            if (target.length === 0) {
                this.board.delete(to);
            }
            sovereignHit = hit[0] === "K";
            this.results.push({type: "move", from, to, how: "launch", what: pieceNames[hit[0]]});
            this.results.push({type: "capture", where: to, what: pieceNames[hit[0]], whose: hit[1]});
        } else {
            const [from, to] = m.split("-");
            const contents = this.board.get(from)!;
            const target = this.board.get(to);
            this.board.delete(from);
            if (target === undefined) {
                this.board.set(to, contents);
                this.results.push({type: "move", from, to, how: contents.length === 2 ? "stack" : "step", what: pieceNames[contents[0][0]]});
            } else {
                this.board.set(to, [...target, ...contents]);
                this.results.push({type: "move", from, to, how: "join", what: pieceNames[contents[0][0]]});
            }
        }

        const mover = this.currplayer;
        this.lastmove = m;
        this.currplayer = mover === 1 ? 2 : 1;
        this.checkEOG(mover, sovereignHit);
        this.saveState();
        return this;
    }

    private sovereignOnFarRow(player: playerid): boolean {
        const row = this.farRow(player);
        for (const [cell, contents] of this.board.entries()) {
            if (cell.startsWith(row) && /^[a-z]\d+$/.test(cell) && contents.some(p => p[0] === "K" && p[1] === player)) {
                return true;
            }
        }
        return false;
    }

    protected checkEOG(mover: playerid, sovereignHit: boolean): PetraryGame {
        let reason: string | undefined;
        if (sovereignHit) {
            this.gameover = true;
            this.winner = [mover];
            reason = "sovereign";
        } else if (this.sovereignOnFarRow(this.currplayer)) {
            // the player about to begin their turn has survived a full enemy turn on the far row
            this.gameover = true;
            this.winner = [this.currplayer];
            reason = "farrow";
        } else if (this.lastmove === "pass" && this.stack[this.stack.length - 1].lastmove === "pass") {
            this.gameover = true;
            this.winner = [1, 2];
            reason = "consecutive_passes";
        }
        if (this.gameover) {
            this.results.push(
                {type: "eog", reason},
                {type: "winners", players: [...this.winner]}
            );
        }
        return this;
    }

    public state(): IPetraryState {
        return {
            game: PetraryGame.gameinfo.uid,
            numplayers: this.numplayers,
            variants: this.variants,
            gameover: this.gameover,
            winner: [...this.winner],
            stack: [...this.stack]
        };
    }

    public moveState(): IMoveState {
        return {
            _version: PetraryGame.gameinfo.version,
            _results: [...this.results],
            _timestamp: new Date(),
            currplayer: this.currplayer,
            lastmove: this.lastmove,
            board: cloneState(this.board) as Map<string, Piece[]>,
        };
    }

    private static glyph(type: PieceType, player: playerid): Glyph | [Glyph, ...Glyph[]] {
        const base: Glyph = { name: "piece", colour: player };
        if (type === "S") {
            return base;
        }
        return [
            base,
            {
                name: type === "K" ? "chess-king-outline-traditional" : "star-solid",
                colour: {
                    func: "bestContrast",
                    bg: player,
                    fg: ["#ffffff", "#000000"],
                },
                scale: 0.6,
                orientation: "vertical",
            },
        ];
    }

    private rowCol(cell: string): RowCol {
        const [col, row] = this.graph.algebraic2coords(cell);
        return {row, col};
    }

    private rowPoints(y: number): [RowCol, ...RowCol[]] {
        return (this.graph.listCells(true) as string[][])[y].map(c => this.rowCol(c)) as [RowCol, ...RowCol[]];
    }

    public render(): APRenderRep {
        const pstr: string[][][] = [];
        for (const row of this.graph.listCells(true) as string[][]) {
            pstr.push(row.map(cell => (this.board.get(cell) ?? []).map(([t, p]) => `${t}${p}`)));
        }

        const legend: Record<string, Glyph | [Glyph, ...Glyph[]]> = {};
        for (const t of ["S", "G", "K"] as PieceType[]) {
            for (const p of [1, 2] as playerid[]) {
                legend[`${t}${p}`] = PetraryGame.glyph(t, p);
            }
        }

        const rep: APRenderRep = {
            renderer: "stacking-offset",
            board: {
                style: "hex-of-hex",
                minWidth: 5,
                maxWidth: 9,
                markers: [
                    // each far row is tinted in the colour of the player racing to it
                    {type: "flood", belowGrid: true, colour: 1, opacity: 0.3, points: this.rowPoints(0)},
                    {type: "flood", belowGrid: true, colour: 2, opacity: 0.3, points: this.rowPoints(8)},
                ],
            },
            legend,
            pieces: pstr as [string[][], ...string[][][]],
        };

        const annotations: AnnotationBasic[] = [];
        for (const r of this.results) {
            if (r.type === "move") {
                annotations.push({type: "move", targets: [this.rowCol(r.from), this.rowCol(r.to)]});
            } else if (r.type === "capture") {
                annotations.push({type: "exit", targets: [this.rowCol(r.where!)]});
            }
        }
        if (this.selected !== undefined) {
            annotations.push({type: "enter", targets: [this.rowCol(this.selected)]});
        }
        if (this.stepDots.length > 0) {
            annotations.push({type: "dots", targets: this.stepDots.map(c => this.rowCol(c)) as [RowCol, ...RowCol[]]});
        }
        if (this.launchDots.length > 0) {
            annotations.push({type: "dots", dotShape: "explosion", targets: this.launchDots.map(c => this.rowCol(c)) as [RowCol, ...RowCol[]]});
        }
        if (annotations.length > 0) {
            rep.annotations = annotations;
        }
        return rep;
    }

    public collectChatLogLine(lines: ChatLogLine[], r: APMoveResult, ctx: ChatLogCollectContext): boolean {
        if (r.type === "move") {
            const params = { what: r.what, from: r.from, to: r.to };
            if (r.how === "launch") {
                this.pushSeatChatLine(lines, ctx.defaultSeat, "apresults:petrary.LAUNCH.default", params);
            } else if (r.how === "join") {
                this.pushSeatChatLine(lines, ctx.defaultSeat, "apresults:petrary.STACK.default", params);
            } else if (r.how === "stack") {
                this.pushSeatChatLine(lines, ctx.defaultSeat, "apresults:petrary.STEP.stack", params);
            } else {
                this.pushSeatChatLine(lines, ctx.defaultSeat, "apresults:_general.MOVE.complete_what", params);
            }
            return true;
        }
        if (r.type === "capture") {
            // already described by the launch line
            return true;
        }
        return super.collectChatLogLine(lines, r, ctx);
    }

    public getCustomRotation(): number | undefined {
        return 180;
    }

    public clone(): PetraryGame {
        return new PetraryGame(this.serialize());
    }
}

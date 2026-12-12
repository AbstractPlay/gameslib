import {  GameBase, IAPGameState, IClickResult, IIndividualState, IValidationResult, type ChatLogCollectContext, type ChatLogLine } from "./_base.js";
import type { APGamesInformation } from "../schemas/gameinfo.js";
import { APRenderRep } from "@abstractplay/renderer/build/schemas/schema";
import type { APMoveResult } from "../schemas/moveresults.js";
import { HexTriGraph, reviver, UserFacingError, cloneState } from "../common/index.js";
import i18next from "i18next";
export const gameApgamesEn = {
    validation: {
        BAD_DISTANCE: "Stacks must move the exact distance of their height.",
        INITIAL_INSTRUCTIONS: "Click a stack you control to move or sow it.",
        PARTIAL: "To move the stack, click directly on the target cell. To sow the stack, click the cell adjacent to the stack in the direction you wish to travel.",
    },
    variants: {
        wider: {
            name: "Wider board",
        },
    },
};
export const gameApresultsEn = {
    UNFURL: {
        default: "{{player}} sowed {{count}} pieces from {{from}} to {{to}}.",
    },
};




export type playerid = 1|2;
export type Piece = "kernel"|"piece";

export interface IMoveState extends IIndividualState {
    currplayer: playerid;
    board: Map<string, [playerid, Piece][]>;
    lastmove?: string;
};

export interface IAmoebaState extends IAPGameState {
    winner: playerid[];
    stack: Array<IMoveState>;
};

export class AmoebaGame extends GameBase {
    public static readonly gameinfo: APGamesInformation = {
        name: "Amoeba",
        uid: "amoeba",
        playercounts: [2],
        version: "20250112",
        dateAdded: "2025-02-01",
        description: "Manipulate stacks of pieces to entrap your opponent's kernel or leave them with no legal moves.",
        urls: ["https://boardgamegeek.com/boardgame/143387/amoeba"],
        bggid: "143387",
        people: [
            {
                type: "designer",
                name: "Masahiro Nakajima",
                urls: ["https://boardgamegeek.com/boardgamedesigner/68359/masahiro-nakajima"],
            },
            {
                type: "coder",
                name: "Aaron Dalton (Perlkönig)",
                urls: [],
                apid: "124dd3ce-b309-4d14-9c8e-856e56241dfe",
            },
        ],
        variants: [
            { uid: "wider", fans: true, experimental: true },
        ],
        categories: ["goal>royal-capture", "goal>immobilize", "mechanic>move", "mechanic>coopt", "mechanic>stack", "mechanic>move>sow", "board>shape>hex", "board>connect>hex", "components>simple>1per"],
        flags: ["pie", "automove"]
    };

    public numplayers = 2;
    public currplayer: playerid = 1;
    public board!: Map<string, [playerid, Piece][]>;
    public gameover = false;
    public winner: playerid[] = [];
    public variants: string[] = [];
    public stack!: Array<IMoveState>;
    public results: Array<APMoveResult> = [];

    constructor(state?: IAmoebaState | string, variants?: string[]) {
        super();
        if (state === undefined) {
            if (variants !== undefined) {
                this.variants = [...variants];
            }
            const board = AmoebaGame.initialBoard(this.variants.includes("wider"));
            const fresh: IMoveState = {
                _version: AmoebaGame.gameinfo.version,
                _results: [],
                _timestamp: new Date(),
                currplayer: 1,
                board,
            };
            this.stack = [fresh];
        } else {
            if (typeof state === "string") {
                state = JSON.parse(state, reviver) as IAmoebaState;
            }
            if (state.game !== AmoebaGame.gameinfo.uid) {
                throw new Error(`The Amoeba engine cannot process a game of '${state.game}'.`);
            }
            this.gameover = state.gameover;
            this.winner = [...state.winner];
            this.variants = state.variants;
            this.stack = [...state.stack];
        }
        this.load();
    }

    private static initialBoard(wider: boolean): Map<string, [playerid, Piece][]> {
        const g = wider ? new HexTriGraph(6, 9) : new HexTriGraph(4, 7);
        const rows = g.listCells(true) as string[][];
        const board = new Map<string, [playerid, Piece][]>();
        // Player 2 (top): outer row, kernel row, next row in
        for (const cell of rows[0]) {
            board.set(cell, [[2, "piece"]]);
        }
        const p2KernelRow = rows[1];
        board.set(p2KernelRow[Math.floor(p2KernelRow.length / 2)], [[2, "kernel"]]);
        for (const cell of rows[2]) {
            board.set(cell, [[2, "piece"]]);
        }
        // Player 1 (bottom)
        for (const cell of rows[rows.length - 1]) {
            board.set(cell, [[1, "piece"]]);
        }
        const p1KernelRow = rows[rows.length - 2];
        board.set(p1KernelRow[Math.floor(p1KernelRow.length / 2)], [[1, "kernel"]]);
        for (const cell of rows[rows.length - 3]) {
            board.set(cell, [[1, "piece"]]);
        }
        if (wider) {
            board.set(p1KernelRow[0], [[1, "piece"]]);
            board.set(p1KernelRow[p1KernelRow.length - 1], [[1, "piece"]]);
            board.set(p2KernelRow[0], [[2, "piece"]]);
            board.set(p2KernelRow[p2KernelRow.length - 1], [[2, "piece"]]);
        }
        return board;
    }

    private get graph(): HexTriGraph {
        return this.variants.includes("wider") ? new HexTriGraph(6, 9) : new HexTriGraph(4, 7);
    }

    public load(idx = -1): AmoebaGame {
        if (idx < 0) {
            idx += this.stack.length;
        }
        if ( (idx < 0) || (idx >= this.stack.length) ) {
            throw new Error("Could not load the requested state from the stack.");
        }

        const state = this.stack[idx];
        this.currplayer = state.currplayer;
        this.board = cloneState(state.board) as Map<string, [playerid, Piece][]>;
        this.lastmove = state.lastmove;
        return this;
    }

    public moves(): string[] {
        if (this.gameover) { return []; }

        const moves: string[] = [];

        const g = this.graph;
        const mine = [...this.board.entries()].filter(([,stack]) => stack[stack.length - 1][0] === this.currplayer);
        for (const [from, stack] of mine) {
            const [fx, fy] = g.algebraic2coords(from);
            for (const dir of HexTriGraph.directions) {
                const ray = g.ray(fx, fy, dir);
                if (ray.length >= stack.length) {
                    const to = g.coords2algebraic(...ray[stack.length - 1]);
                    moves.push(`${from}-${to}`);
                    if (stack.length > 1) {
                        moves.push(`${from}>${to}`);
                    }
                }
            }
        }

        return moves.sort((a,b) => a.localeCompare(b));
    }

    public handleClick(move: string, row: number, col: number, piece?: string): IClickResult {
        const g = this.graph;
        try {
            const cell = g.coords2algebraic(col, row);
            let newmove: string;
            if (move === "") {
                newmove = cell;
            } else {
                // we need to do some processing to determine if it's a move a sow
                // if the stack height is > 1 but we're clicking right next to the
                // other cell, then it's a sow; otherwise it's a move
                const [left,] = move.split(/[->]/);
                const fstack = this.board.get(left);
                if (fstack === undefined) {
                    newmove = cell;
                } else {
                    const [fx, fy] = g.algebraic2coords(left);
                    let isAdj = false;
                    if (g.neighbours(left).includes(cell)) {
                        isAdj = true;
                    }
                    // this is a sowing move
                    if (isAdj && fstack.length > 1) {
                        const bearing = g.bearing(left, cell);
                        if (bearing === undefined) {
                            newmove = cell;
                        } else {
                            const ray = g.ray(fx, fy, bearing).map(c => g.coords2algebraic(...c));
                            if (ray.length < fstack.length) {
                                newmove = cell;
                            } else {
                                newmove = `${left}>${ray[fstack.length - 1]}`;
                            }
                        }
                    }
                    // direct move
                    else {
                        newmove = `${left}-${cell}`;
                    }
                }
            }

            const result = this.validateMove(newmove) as IClickResult;
            if (! result.valid) {
                result.move = "";
            } else {
                result.move = newmove;
            }
            return result;
        } catch (e) {
            return {
                move,
                valid: false,
                message: i18next.t("apgames:validation._general.GENERIC", {move, row, col, piece, emessage: (e as Error).message})
            }
        }
    }

    public validateMove(m: string): IValidationResult {
        const result: IValidationResult = {valid: false, message: i18next.t("apgames:validation._general.DEFAULT_HANDLER")};

        if (m.length === 0) {
            result.valid = true;
            result.complete = -1;
            result.message = i18next.t("apgames:validation.amoeba.INITIAL_INSTRUCTIONS")
            return result;
        }

        const g = this.graph;
        const allmoves = this.moves();
        const [from, to] = m.split(/[->]/);

        // from must be a valid cell
        if (!g.graph.hasNode(from)) {
            result.valid = false;
            result.message = i18next.t("apgames:validation._general.INVALIDCELL", {cell: from});
            return result;
        }
        // it must be occupied
        if (!this.board.has(from)) {
            result.valid = false;
            result.message = i18next.t("apgames:validation._general.NONEXISTENT", {where: from});
            return result;
        }
        // must be controlled by you
        const fstack = this.board.get(from)!;
        if (fstack[fstack.length - 1][0] !== this.currplayer) {
            result.valid = false;
            result.message = i18next.t("apgames:validation._general.UNCONTROLLED");
            return result;
        }
        // the selected piece must have at least one move
        if (allmoves.filter(mv => mv.startsWith(from)).length === 0) {
            result.valid = false;
            result.message = i18next.t("apgames:validation._general.NO_MOVES", {where: from});
            return result;
        }

        // validate to if present
        if (to === undefined || to === "") {
            result.valid = true;
            result.complete = -1;
            result.message = i18next.t("apgames:validation.amoeba.PARTIAL");
            return result;
        } else {
            // must be a valid cell
            if (!g.graph.hasNode(to)) {
                result.valid = false;
                result.message = i18next.t("apgames:validation._general.INVALIDCELL", {cell: to});
                return result;
            }
            // must be the correct distance
            const path = g.path(from, to);
            if (path === null || fstack.length !== path.length - 1) {
                result.valid = false;
                result.message = i18next.t("apgames:validation.amoeba.BAD_DISTANCE");
                return result;
            }

            // TODO: If we ever make immobile stacks illegal, this is where we'd check that

            // Looks good
            result.valid = true;
            result.complete = 1;
            result.message = i18next.t("apgames:validation._general.VALID_MOVE");
            return result;
        }
    }

    public move(m: string, {trusted = false} = {}): AmoebaGame {
        if (this.gameover) {
            throw new UserFacingError("MOVES_GAMEOVER", i18next.t("apgames:validation._general.MOVES_GAMEOVER"));
        }

        m = m.toLowerCase();
        m = m.replace(/\s+/g, "");
        if (! trusted) {
            const result = this.validateMove(m);
            if (! result.valid) {
                throw new UserFacingError("VALIDATION_GENERAL", result.message)
            }
            if (! this.moves().includes(m)) {
                throw new UserFacingError("VALIDATION_FAILSAFE", i18next.t("apgames:validation._general.FAILSAFE", {move: m}))
            }
        }

        this.results = [];
        const g = this.graph;
        const [from, to] = m.split(/[->]/);
        const fstack = this.board.get(from)!;
        // direct movement
        if (m.includes("-")) {
            const tstack = this.board.get(to);
            if (tstack === undefined) {
                this.board.set(to, [...fstack]);
            } else {
                this.board.set(to, [...tstack, ...fstack]);
            }
            this.board.delete(from);
            this.results.push({type: "move", from, to, count: fstack.length});
        }
        // sowing
        else {
            const bearing = g.bearing(from, to)!;
            const [fx, fy] = g.algebraic2coords(from);
            const ray = g.ray(fx, fy, bearing).map(c => g.coords2algebraic(...c));
            for (let i = 0; i < fstack.length; i++) {
                const next = ray[i];
                const nstack = this.board.get(next);
                if (nstack === undefined) {
                    this.board.set(next, [fstack[i]]);
                } else {
                    this.board.set(next, [...nstack, fstack[i]]);
                }
            }
            this.board.delete(from);
            this.results.push({type: "unfurl", from, to, count: fstack.length});
        }

        // update currplayer
        this.lastmove = m;
        let newplayer = (this.currplayer as number) + 1;
        if (newplayer > this.numplayers) {
            newplayer = 1;
        }
        this.currplayer = newplayer as playerid;

        this.checkEOG();
        this.saveState();
        return this;
    }

    protected checkEOG(): AmoebaGame {
        const prevPlayer = this.currplayer === 1 ? 2 : 1;

        // kernel control
        const owned = [...this.board.values()].filter(stack => stack[stack.length - 1][0] === prevPlayer);
        for (const stack of owned) {
            const kernel = stack.find(pc => pc[0] === this.currplayer && pc[1] === "kernel");
            if (kernel !== undefined) {
                this.gameover = true;
                this.winner = [prevPlayer];
                break;
            }
        }
        // no moves
        if (!this.gameover) {
            if (this.moves().length === 0) {
                this.gameover = true;
                this.winner = [prevPlayer];
            }
        }

        if (this.gameover) {
            this.results.push(
                {type: "eog"},
                {type: "winners", players: [...this.winner]}
            );
        }
        return this;
    }

    public state(): IAmoebaState {
        return {
            game: AmoebaGame.gameinfo.uid,
            numplayers: this.numplayers,
            variants: this.variants,
            gameover: this.gameover,
            winner: [...this.winner],
            stack: [...this.stack]
        };
    }

    public moveState(): IMoveState {
        return {
            _version: AmoebaGame.gameinfo.version,
            _results: [...this.results],
            _timestamp: new Date(),
            currplayer: this.currplayer,
            lastmove: this.lastmove,
            board: cloneState(this.board) as Map<string, [playerid, Piece][]>,
        };
    }

    public render(): APRenderRep {
        const g = this.graph;
        // Build piece string
        let pstr = "";
        for (const row of g.listCells(true) as string[][]) {
            if (pstr.length > 0) {
                pstr += "\n";
            }
            const pieces: string[] = [];
            for (const cell of row) {
                const stack = this.board.get(cell);
                if (stack === undefined) {
                    pieces.push("-");
                } else {
                    pieces.push(stack.map(pc => pc[1] === "kernel" ? pc[0] === 1 ? "X" : "Y" : pc[0] === 1 ? "A" : "B").join(""));
                }
            }
            pstr += pieces.join(",");
        }

        // Build rep
        const rep: APRenderRep =  {
            renderer: "stacking-offset",
            board: {
                style: "hex-of-tri",
                minWidth: g.minwidth,
                maxWidth: g.maxwidth,
            },
            legend: {
                A: {
                    name: "piece",
                    colour: 1
                },
                B: {
                    name: "piece",
                    colour: 2
                },
                X: {
                    name: "piece-cog",
                    colour: 1,
                },
                Y: {
                    name: "piece-cog",
                    colour: 2,
                }
            },
            pieces: pstr
        };

        // Add annotations
        if (this.stack[this.stack.length - 1]._results.length > 0) {
            rep.annotations = [];
            for (const move of this.stack[this.stack.length - 1]._results) {
                if (move.type === "move" || move.type === "unfurl") {
                    const [fromX, fromY] = g.algebraic2coords(move.from);
                    const [toX, toY] = g.algebraic2coords(move.to);
                    rep.annotations.push({type: "move", targets: [{row: fromY, col: fromX}, {row: toY, col: toX}]});
                }
            }
        }

        return rep;
    }


    public collectChatLogLine(lines: ChatLogLine[], r: APMoveResult, ctx: ChatLogCollectContext): boolean {
        switch (r.type) {
            case "unfurl":
                this.pushSeatChatLine(lines, ctx.defaultSeat, "apresults:amoeba.UNFURL.default", {from: r.from!, to: r.to!, count: r.count!});
                return true;
            case "move":
                this.pushSeatChatLine(lines, ctx.defaultSeat, "apresults:_general.MOVE.complete", {from: r.from!, to: r.to!, count: r.count!});
                return true;
            default:
                return super.collectChatLogLine(lines, r, ctx);
        }
    }


    public clone(): AmoebaGame {
        return Object.assign(new AmoebaGame(), cloneState(this) as AmoebaGame);
    }
}


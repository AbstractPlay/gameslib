import { GameBase, IAPGameState, IClickResult, IIndividualState, IValidationResult } from "./_base.js";
import type { APGamesInformation } from "../schemas/gameinfo.js";
import type { APRenderRep } from "@abstractplay/renderer/build/schemas/schema";
import type { APMoveResult } from "../schemas/moveresults.js";
import { HexTriGraph, reviver, UserFacingError } from "../common/index.js";
import i18next from "i18next";

export const gameApgamesEn = {
    variants: {
        "#mode": {name: "Classic"},
        go: {name: "Go Start", description: "Alternate placing Supports, Strikes and finally Cores."},
        cards: {name: "Cards", description: "Draw for actions. Connect all six Strikes with at least three beside the opposing Core."},
        same: {name: "Same type", description: "Only friendly pieces of the same type extend movement."},
    },
    validation: {
        SUPPORT: "Place a round Support.",
        STRIKE: "Place a triangular Strike.",
        CORE: "Place your square Core.",
        SELECT: "Select a Support or Strike. Actions remaining — {{left}}.",
        TARGET: "Select a highlighted destination or exchange.",
        PASS: "No actions remain. Enter pass.",
        BAD: "That action is illegal in the current position.",
    },
};

type Board = Map<string, string>;
interface IMoveState extends IIndividualState {
    board: Board;
    currplayer: number;
    lastmove?: string;
    turn: number;
    piles: number[][];
    card: number;
}
export interface IFibonacciState extends IAPGameState {
    stack: IMoveState[];
}
const graph = new HexTriGraph(6, 11);
const rows = graph.listCells(true) as string[][];
const cells = new Set(graph.listCells() as string[]);

export class FibonacciGame extends GameBase {
    public static readonly gameinfo: APGamesInformation = {
        name: "Fibonacci", uid: "fibonacci", playercounts: [2],
        version: "20261231", dateAdded: "2026-12-31",
        description: "Move through friendly groups and exchange pieces to surround the opposing Core with six Strikes. Each adjacent enemy Strike costs you an action.",
        urls: ["https://boardgamegeek.com/boardgame/695/fibonacci"], bggid: "695",
        people: [{type: "designer", name: "Thomas Naylor", urls: []}],
        categories: ["goal>arrange", "board>shape>hex", "board>connect>hex"],
        variants: [{uid: "#mode"}, {uid: "go", group: "mode"}, {uid: "cards", group: "mode"}, {uid: "same"}],
        flags: ["experimental", "no-moves"],
    };
    public numplayers = 2;
    public currplayer = 1;
    public board: Board = new Map();
    public gameover = false;
    public winner: number[] = [];
    public variants: string[] = [];
    public stack: IMoveState[] = [];
    public results: APMoveResult[] = [];
    private dots: string[] = [];
    private turn = 1;
    private piles: number[][] = [[], []];
    private card = 0;

    constructor(state?: IFibonacciState | string, variants: string[] = []) {
        super();
        if (state !== undefined) {
            const s = typeof state === "string" ? JSON.parse(state, reviver) as IFibonacciState : state;
            if (s.game !== "fibonacci") { throw new Error("Expected Fibonacci state"); }
            this.stack = [...s.stack];
            this.variants = [...s.variants];
            this.winner = [...s.winner];
            this.gameover = s.gameover;
            this.load();
            return;
        }
        this.variants = [...variants];
        if (variants.includes("go") && variants.includes("cards")) { throw new Error("Conflicting game modes"); }
        if (!variants.includes("go")) {
            const put = (x: number, y: number, kind: string) => {
                this.board.set(rows[y][x], "2" + kind);
                this.board.set(rows[10-y][rows[y].length-1-x], "1" + kind);
            };
            put(0, 0, "C");
            for (let i = 1; i <= 5; i++) { put(i, 0, "X"); }
            put(1, 1, "X");
            for (const [x,y] of [[2,4],[3,5],[1,6],[2,6],[3,6],[0,7]]) { put(x,y,"S"); }
        }
        if (variants.includes("cards")) { this.drawCard(); }
        this.stack.push(this.moveState());
    }

    // Sample without replacement only when a turn begins. No future order is serialized.
    private drawCard(): void {
        const pile = this.piles[this.currplayer-1];
        if (!pile.length) { pile.push(1,1,2,2,3,3,4,4,5,5,6,6); }
        this.card = pile.splice(Math.floor(Math.random()*pile.length), 1)[0];
    }

    public state(): IFibonacciState {
        return {game: "fibonacci", numplayers: 2, variants: [...this.variants], stack: [...this.stack],
            gameover: this.gameover, winner: [...this.winner]};
    }

    public moveState(): IMoveState {
        return {_version: FibonacciGame.gameinfo.version, _timestamp: new Date(), _results: [...this.results],
            board: new Map(this.board), currplayer: this.currplayer, lastmove: this.lastmove,
            turn: this.turn, piles: this.piles.map(p => [...p]), card: this.card};
    }

    public load(idx = -1): this {
        const s = this.stack[idx < 0 ? this.stack.length + idx : idx];
        if (!s) { throw new Error("Invalid Fibonacci history index"); }
        this.board = new Map(s.board);
        this.currplayer = s.currplayer;
        this.results = [...s._results];
        this.lastmove = s.lastmove;
        this.turn = s.turn;
        this.piles = s.piles.map(p => [...p]);
        this.card = s.card;
        this.dots = [];
        return this;
    }

    public clone(): FibonacciGame { return new FibonacciGame(this.serialize()); }

    private pressure(b: Board, player: number): number {
        const core = [...b].find(([,v]) => v === player+"C");
        return core ? graph.neighbours(core[0]).filter(k => b.get(k) === (3-player)+"X").length : 0;
    }

    public allowance(): number {
        return this.card || Math.max(0, Math.min(6,this.turn)-this.pressure(this.board,this.currplayer));
    }

    private group(b: Board, from: string, same: boolean): Set<string> {
        const piece = b.get(from)!;
        const group = new Set([from]);
        for (const cell of group) {
            for (const n of graph.neighbours(cell)) {
                const p = b.get(n);
                if (p && p[0] === piece[0] && p[1] !== "C" && (!same || p === piece)) { group.add(n); }
            }
        }
        return group;
    }

    private won(b: Board, player: number): boolean {
        const hits = this.pressure(b,3-player);
        if (!this.card) { return hits === 6; }
        const first = [...b].find(([,p]) => p === player+"X");
        return hits >= 3 && first !== undefined && this.group(b,first[0],true).size === 6;
    }

    private placing(): boolean { return this.variants.includes("go") && this.board.size < 26; }

    private preview(m: string) {
        const board = new Map(this.board);
        const results: APMoveResult[] = [];
        let dots: string[] = [];
        let winner: number | undefined;
        const finish = (valid: boolean, complete: -1|1, message: string) =>
            ({board, results, dots, winner, validation: {valid, complete, message, canrender: valid}});
        const bad = () => finish(false,-1,i18next.t("apgames:validation.fibonacci.BAD"));
        const done = () => finish(true,1,i18next.t("apgames:validation._general.VALID_MOVE"));
        const check = () => {
            winner = [this.currplayer,3-this.currplayer].find(p => this.won(board,p));
        };
        if (this.gameover) { return bad(); }
        if (this.placing()) {
            const kind = board.size < 12 ? "S" : board.size < 24 ? "X" : "C";
            if (!m) {
                return finish(true,-1,kind === "S" ? i18next.t("apgames:validation.fibonacci.SUPPORT") :
                    kind === "X" ? i18next.t("apgames:validation.fibonacci.STRIKE") : i18next.t("apgames:validation.fibonacci.CORE"));
            }
            if (!cells.has(m) || board.has(m)) { return bad(); }
            board.set(m,this.currplayer+kind);
            results.push({type: "place", where: m, what: kind});
            if (board.size === 26) { check(); }
            return done();
        }
        const limit = this.allowance();
        if (!limit) {
            if (!m) { return finish(true,-1,i18next.t("apgames:validation.fibonacci.PASS")); }
            if (m !== "pass") { return bad(); }
            results.push({type: "pass"});
            return done();
        }
        const actions = m ? m.split(",") : [];
        if (actions.length > limit) { return bad(); }
        for (const [i,action] of actions.entries()) {
            const parts = action.split("-");
            const [from,to] = parts;
            const piece = board.get(from);
            if (winner || parts.length > 2 || !piece || piece[0] !== String(this.currplayer) || piece[1] === "C") { return bad(); }
            const group = this.group(board,from,this.variants.includes("same"));
            const targets = new Set<string>();
            for (const cell of group) {
                for (const n of graph.neighbours(cell)) {
                    if (board.get(n) !== piece) { targets.add(n); }
                }
            }
            if (parts.length === 1 && i === actions.length-1) {
                dots = [...targets];
                return finish(true,-1,i18next.t("apgames:validation.fibonacci.TARGET"));
            }
            if (!targets.has(to)) { return bad(); }
            const other = board.get(to);
            board.set(to,piece);
            results.push({type: "move", from, to});
            if (other) {
                board.set(from,other);
                results.push({type: "move", from: to, to: from});
            } else { board.delete(from); }
            check();
        }
        return winner || actions.length === limit ? done() :
            finish(true,-1,i18next.t("apgames:validation.fibonacci.SELECT", {left: limit-actions.length}));
    }

    public validateMove(m: string): IValidationResult { return this.preview(m.toLowerCase().trim()).validation; }

    public handleClick(move: string, row: number, col: number): IClickResult {
        const cell = rows[row]?.[col];
        if (!cell) { return {...this.validateMove(move),move}; }
        const tail = move.split(",").pop()!;
        const next = this.placing() ? cell : !this.allowance() ? "pass" : !move ? cell :
            tail.includes("-") ? move+","+cell : tail === cell ? move.split(",").slice(0,-1).join(",") : move+"-"+cell;
        const v = this.validateMove(next);
        return {...v,move: v.valid ? next : move};
    }

    public move(m: string, {partial = false} = {}): this {
        m = m.toLowerCase().trim();
        const p = this.preview(m);
        if (!p.validation.valid || (!partial && p.validation.complete !== 1)) {
            throw new UserFacingError("VALIDATION_GENERAL",p.validation.message);
        }
        const placing = this.placing();
        this.board = p.board;
        this.dots = p.dots;
        this.results = p.results;
        if (partial) { return this; }
        this.lastmove = m;
        this.currplayer = 3-this.currplayer;
        if (!placing) { this.turn++; }
        if (p.winner) {
            this.gameover = true;
            this.winner = [p.winner];
            this.results.push({type: "eog"}, {type: "winners", players: this.winner});
        } else if (this.card) {
            this.drawCard();
            this.results.push({type: "roll", values: [this.card]});
        }
        this.saveState();
        return this;
    }

    public render(): APRenderRep {
        const glyphs = new Map([["1S","A"],["1X","B"],["1C","C"],["2S","D"],["2X","E"],["2C","F"]]);
        const point = (cell: string) => {
            const [col,row] = graph.algebraic2coords(cell);
            return {row,col};
        };
        const rep: APRenderRep = {
            board: {style: "hex-of-tri",minWidth: 6,maxWidth: 11},
            legend: {
                A: {name: "piece",colour: 1}, B: {name: "piece-triangle",colour: 1}, C: {name: "piece-square",colour: 1},
                D: {name: "piece",colour: 2}, E: {name: "piece-triangle",colour: 2}, F: {name: "piece-square",colour: 2},
            },
            pieces: rows.map(row => row.map(k => glyphs.get(this.board.get(k) ?? "") ?? "-").join("")).join("\n"),
            annotations: [],
        };
        for (const r of this.results) {
            if (r.type === "move") { rep.annotations!.push({type: "move",targets: [point(r.from),point(r.to)]}); }
            if (r.type === "place" && r.where) { rep.annotations!.push({type: "enter",targets: [point(r.where)]}); }
        }
        if (this.dots.length) { rep.annotations!.push({type: "dots",targets: [point(this.dots[0]), ...this.dots.slice(1).map(point)]}); }
        return rep;
    }
}

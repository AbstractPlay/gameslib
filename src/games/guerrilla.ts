import {  GameBase, IAPGameState, IClickResult, IIndividualState, IStatus, IValidationResult, type ChatLogCollectContext, type ChatLogEntry, type ChatLogLine } from "./_base.js";
import type { IGamePly, IGameRound, TurnModel } from "./_turn-model.js";
import { defaultShouldCloseRound } from "./_turn-plies.js";
import { sequencedShouldCloseRound } from "./_turn-sequenced.js";
import type { APGamesInformation } from "../schemas/gameinfo.js";
import { APRenderRep, RowCol } from "@abstractplay/renderer/build/schemas/schema";
import type { APMoveResult } from "../schemas/moveresults.js";
import { diagDirections, reviver, UserFacingError } from "../common/index.js";
import i18next from "i18next";
import { SquareDiagGraph, SquareDiamondsDirectedGraph, SquareOrthGraph } from "../common/graphs/index.js";
export const gameApgamesEn = {
    validation: {
        INITIAL_INSTRUCTIONS_p1: "Select where to place your first insurgent.",
        INITIAL_INSTRUCTIONS_p2: "Select a piece to move.",
        PARTIAL_p1second: "Select where to place your second insurgent.",
        PARTIAL_p2move: "Select a destination.",
        PARTIAL_p2cap: "Select a destination. You must continue capturing.",
    },
    variants: {
        "#length": {
            description: "One game only; no role swap or match scoring.",
            name: "Single game",
        },
        match: {
            description: "Play two games with roles reversed. When both players win as insurgents, lower stone count (`66 − remaining`) wins; equal scores draw.",
            name: "Two-game match",
        },
    },
    status: {
        G1_SCORE: "Game 1 insurgent score",
        GAME1: "Game 1",
        GAME2: "Game 2",
        INSURGENTS: "Insurgents remaining",
    },
};
export const gameApresultsEn = {
    RESET: {
        default: "{{player}} won the first game. The second game has begun, with roles reversed.",
    },
};



export type playerid = 1|2;

export interface IMoveState extends IIndividualState {
    currplayer: playerid;
    board: Map<string, playerid>;
    insurgents: number;
    rolesSwapped?: boolean;
    g1insurgentScore?: number;
    lastmove?: string;
};

export interface IGuerrillaState extends IAPGameState {
    winner: playerid[];
    stack: Array<IMoveState>;
};

export class GuerrillaGame extends GameBase {
    private static readonly BOARD_SIZE = 8;
    private static readonly DIAMOND_SIZE = 7;
    private static readonly INSURGENT_POOL = 66;
    private static readonly SECURITY_WIN_SCORE = 67;
    private static readonly squareGraph = new SquareDiagGraph(GuerrillaGame.BOARD_SIZE, GuerrillaGame.BOARD_SIZE);
    private static readonly diamondGraph = new SquareOrthGraph(GuerrillaGame.DIAMOND_SIZE, GuerrillaGame.DIAMOND_SIZE);
    private static readonly boardGraph = new SquareDiamondsDirectedGraph(GuerrillaGame.BOARD_SIZE, GuerrillaGame.BOARD_SIZE);
    private static _diamondIds: string[] | undefined;
    private static _diamondIndex: Map<string, number> | undefined;

    public static readonly gameinfo: APGamesInformation = {
        name: "Guerrilla Checkers",
        uid: "guerrilla",
        playercounts: [2],
        version: "20260807",
        dateAdded: "2026-08-25",
        description: "An asymmetric game of guerrilla warfare. Both players are trying to eliminate all the other's pieces from the board, but they have to rely on very different tactics to do so.",
        notes: "Either player wins by removing all of the opponent's pieces. The security player also wins if they survive long enough that the insurgents run out of stones to place.\n\nBy default, a match consists of two games with roles reversed. Each player plays one game as insurgents and one as security. When both players win as insurgents, the match goes to whoever used fewer stones (`66 − remaining` at the end of that game; lower score wins). Equal insurgent scores are the only draw in that case. A security win in a game scores 67. If one player sweeps both games (wins as insurgents in one and security in the other), they win the match outright. If both players only win as security, the match is drawn.",
        urls: [
            "https://brtrain.wordpress.com/wp-content/uploads/2018/03/gcheck-2sided.docx",
            "https://boardgamegeek.com/boardgame/71035/guerrilla-checkers",
        ],
        bggid: "71035",
        people: [
            {
                type: "designer",
                name: "Brian Train",
                urls: ["https://brtrain.wordpress.com/free-games/"],
            },
            {
                type: "coder",
                name: "Aaron Dalton (Perlkönig)",
                urls: [],
                apid: "124dd3ce-b309-4d14-9c8e-856e56241dfe",
            },
        ],
        categories: ["goal>annihilate", "mechanic>place", "mechanic>move", "mechanic>capture", "board>shape>rect", "board>connect>rect", "components>simple>1per"],
        flags: [],
        variants: [
            { uid: "match", group: "length", default: true },
            { uid: "#length" },
        ],
    };

    public numplayers = 2;
    public currplayer: playerid = 1;
    public board!: Map<string, playerid>;
    public gameover = false;
    public winner: playerid[] = [];
    public variants: string[] = [];
    public stack!: Array<IMoveState>;
    public results: Array<APMoveResult> = [];
    public insurgents = GuerrillaGame.INSURGENT_POOL;
    public rolesSwapped = false;
    public g1insurgentScore?: number;
    private dots: string[] = [];
    private partialPlacement?: string;
    /** Invalidated when the board or turn changes (`load` / completed `move`). */
    private _legalMovesCache: string[] | undefined;

    constructor(state?: IGuerrillaState | string, variants?: string[]) {
        super();
        if (state === undefined) {
            this.variants = variants === undefined ? ["match"] : [...variants];
            const fresh: IMoveState = {
                _version: GuerrillaGame.gameinfo.version,
                _results: [],
                _timestamp: new Date(),
                currplayer: 1,
                insurgents: GuerrillaGame.INSURGENT_POOL,
                board: GuerrillaGame.startingBoard(),
            };
            this.stack = [fresh];
        } else {
            if (typeof state === "string") {
                state = JSON.parse(state, reviver) as IGuerrillaState;
            }
            if (state.game !== GuerrillaGame.gameinfo.uid) {
                throw new Error(`The Guerrilla Checkers engine cannot process a game of '${state.game}'.`);
            }
            this.gameover = state.gameover;
            this.winner = [...state.winner];
            this.variants = state.variants;
            this.stack = [...state.stack];
        }
        this.load();
    }

    public load(idx = -1): GuerrillaGame {
        if (idx < 0) {
            idx += this.stack.length;
        }
        if ( (idx < 0) || (idx >= this.stack.length) ) {
            throw new Error("Could not load the requested state from the stack.");
        }

        const state = this.stack[idx];
        this.results = [...state._results];
        this.currplayer = state.currplayer;
        this.board = new Map(state.board);
        this.lastmove = state.lastmove;
        this.insurgents = state.insurgents;
        this.rolesSwapped = state.rolesSwapped ?? false;
        this.g1insurgentScore = state.g1insurgentScore;
        this.dots = [];
        this.partialPlacement = undefined;
        this.invalidateLegalMovesCache();
        return this;
    }

    private invalidateLegalMovesCache(): void {
        this._legalMovesCache = undefined;
    }

    private computeMoves(): string[] {
        if (this.gameover) {
            return [];
        }
        if (this.isInsurgentTurn()) {
            return this.movesP1();
        }
        return this.movesP2();
    }

    public isMatch(): boolean {
        return this.variants.includes("match");
    }

    private insurgentSeat(): playerid {
        return this.rolesSwapped ? 2 : 1;
    }

    private securitySeat(): playerid {
        return this.rolesSwapped ? 1 : 2;
    }

    private isInsurgentTurn(): boolean {
        return this.currplayer === this.insurgentSeat();
    }

    private insurgentColour(): playerid {
        return this.insurgentSeat();
    }

    private securityColour(): playerid {
        return this.securitySeat();
    }

    private insurgentGameScore(insurgentsWon: boolean): number {
        return insurgentsWon
            ? GuerrillaGame.INSURGENT_POOL - this.insurgents
            : GuerrillaGame.SECURITY_WIN_SCORE;
    }

    private static startingBoard(): Map<string, playerid> {
        return new Map<string, playerid>([
            ["f4", 2],
            ["e3", 2], ["e5", 2],
            ["d4", 2], ["d6", 2],
            ["c5", 2],
        ]);
    }

    private resetForG2(): void {
        this.board = GuerrillaGame.startingBoard();
        this.insurgents = GuerrillaGame.INSURGENT_POOL;
        this.rolesSwapped = true;
        this.currplayer = this.insurgentSeat();
        this.gameover = false;
        this.winner = [];
        this.lastmove = undefined;
    }

    public get graph(): SquareDiamondsDirectedGraph {
        return GuerrillaGame.boardGraph;
    }

    private static diamondIds(): string[] {
        if (GuerrillaGame._diamondIds === undefined) {
            GuerrillaGame._diamondIds = GuerrillaGame.allDiamonds();
            GuerrillaGame._diamondIndex = new Map();
            for (let i = 0; i < GuerrillaGame._diamondIds.length; i++) {
                GuerrillaGame._diamondIndex.set(GuerrillaGame._diamondIds[i]!, i);
            }
        }
        return GuerrillaGame._diamondIds;
    }

    private static squareIndex(col: number, row: number): number {
        return row * GuerrillaGame.BOARD_SIZE + col;
    }

    private static insurgentBitsFromBoard(board: Map<string, playerid>): bigint {
        GuerrillaGame.diamondIds();
        let bits = BigInt(0);
        for (const [cell, owner] of board) {
            if (owner !== 1 || !GuerrillaGame.isDiamond(cell)) {
                continue;
            }
            const idx = GuerrillaGame._diamondIndex!.get(cell);
            if (idx !== undefined) {
                bits |= BigInt(1) << BigInt(idx);
            }
        }
        return bits;
    }

    private static securityMaskFromBoard(board: Map<string, playerid>): bigint {
        let mask = BigInt(0);
        const g = GuerrillaGame.squareGraph;
        for (const [cell, owner] of board) {
            if (owner === 2 && !GuerrillaGame.isDiamond(cell)) {
                const [x, y] = g.algebraic2coords(cell);
                mask |= BigInt(1) << BigInt(GuerrillaGame.squareIndex(x, y));
            }
        }
        return mask;
    }

    private static securityOnSquare(secMask: bigint, square: string): boolean {
        const [x, y] = GuerrillaGame.squareGraph.algebraic2coords(square);
        const idx = GuerrillaGame.squareIndex(x, y);
        return ((secMask >> BigInt(idx)) & BigInt(1)) !== BigInt(0);
    }

    private static insurgentOnDiamond(insurgentBits: bigint, diamond: string): boolean {
        GuerrillaGame.diamondIds();
        const idx = GuerrillaGame._diamondIndex!.get(diamond);
        if (idx === undefined) {
            return false;
        }
        return ((insurgentBits >> BigInt(idx)) & BigInt(1)) !== BigInt(0);
    }

    private static clearInsurgentDiamond(insurgentBits: bigint, diamond: string): bigint {
        const idx = GuerrillaGame._diamondIndex!.get(diamond)!;
        return insurgentBits & ~(BigInt(1) << BigInt(idx));
    }

    private static moveSecurityOnMask(secMask: bigint, from: string, to: string): bigint {
        const g = GuerrillaGame.squareGraph;
        const [fx, fy] = g.algebraic2coords(from);
        const [tx, ty] = g.algebraic2coords(to);
        const fi = GuerrillaGame.squareIndex(fx, fy);
        const ti = GuerrillaGame.squareIndex(tx, ty);
        return (secMask & ~(BigInt(1) << BigInt(fi))) | (BigInt(1) << BigInt(ti));
    }

    /** Internal diamond at orth-grid (col, row) → `{topLeft}|{bottomRight}` square ids. */
    private static diamondAt(col: number, row: number): string {
        const g = GuerrillaGame.squareGraph;
        const tl = g.coords2algebraic(col, row);
        const br = g.coords2algebraic(col + 1, row + 1);
        return `${tl}|${br}`;
    }

    private static diamondOrthCoords(diamond: string): [number, number] {
        const [tl] = diamond.split("|");
        return GuerrillaGame.squareGraph.algebraic2coords(tl);
    }

    private static orthNodeToDiamond(node: string): string {
        const [col, row] = GuerrillaGame.diamondGraph.algebraic2coords(node);
        return GuerrillaGame.diamondAt(col, row);
    }

    private static diamondToOrthNode(diamond: string): string {
        const [col, row] = GuerrillaGame.diamondOrthCoords(diamond);
        return GuerrillaGame.diamondGraph.coords2algebraic(col, row);
    }

    private static orthNeighbours(diamond: string): string[] {
        const orth = GuerrillaGame.diamondToOrthNode(diamond);
        return GuerrillaGame.diamondGraph.neighbours(orth).map(n => GuerrillaGame.orthNodeToDiamond(n));
    }

    private static allDiamonds(): string[] {
        const diamonds: string[] = [];
        for (let row = 0; row < GuerrillaGame.DIAMOND_SIZE; row++) {
            for (let col = 0; col < GuerrillaGame.DIAMOND_SIZE; col++) {
                diamonds.push(GuerrillaGame.diamondAt(col, row));
            }
        }
        return diamonds;
    }

    private static isDiamond(cell: string): boolean {
        return cell.includes("|");
    }

    private pieceCount(player: playerid): number {
        return [...this.board.values()].filter(v => v === player).length;
    }

    private insurgentCells(): string[] {
        return [...this.board.entries()].filter(([, owner]) => owner === 1).map(([cell]) => cell);
    }

    private static parseP2Squares(m: string): string[] {
        const squares = m.match(/[a-h][1-8]/g);
        if (squares === null) {
            return [];
        }
        return squares;
    }

    private adjacentDiamonds(square: string): string[] {
        return this.graph.neighbours(square).filter(n => GuerrillaGame.isDiamond(n));
    }

    private isP2Surrounded(square: string, board: Map<string, playerid> = this.board): boolean {
        const diamonds = this.adjacentDiamonds(square);
        if (diamonds.length === 0) {
            return false;
        }
        return diamonds.every(d => GuerrillaGame.isInsurgent(board, d));
    }

    private captureSurroundedP2(): void {
        const captured = [...this.board.entries()]
            .filter(([cell, owner]) => owner === 2 && this.isP2Surrounded(cell))
            .map(([cell]) => cell);

        for (const cell of captured) {
            this.board.delete(cell);
            this.results.push({type: "capture", where: cell});
        }
    }

    private static crossedDiamond(from: string, to: string): string | undefined {
        const g = GuerrillaGame.squareGraph;
        const [fx, fy] = g.algebraic2coords(from);
        const [tx, ty] = g.algebraic2coords(to);
        const dx = tx - fx;
        const dy = ty - fy;
        if (Math.abs(dx) !== 1 || Math.abs(dy) !== 1) {
            return undefined;
        }
        if (dx === 1 && dy === 1) {
            return GuerrillaGame.diamondAt(fx, fy);
        }
        if (dx === 1 && dy === -1) {
            return GuerrillaGame.diamondAt(fx, fy - 1);
        }
        if (dx === -1 && dy === 1) {
            return GuerrillaGame.diamondAt(fx - 1, fy);
        }
        return GuerrillaGame.diamondAt(fx - 1, fy - 1);
    }

    private static isInsurgent(board: Map<string, playerid>, diamond: string): boolean {
        return board.get(diamond) === 1;
    }

    private static isEmptySquare(board: Map<string, playerid>, square: string): boolean {
        return !board.has(square);
    }

    private movesP1(): string[] {
        if (this.insurgents < 2) {
            return [];
        }

        const insurgents = this.insurgentCells();
        const firstMove = insurgents.length === 0;
        const emptyDiamonds = new Set(
            GuerrillaGame.allDiamonds().filter(d => !this.board.has(d))
        );

        const firstCandidates = new Set<string>();
        if (firstMove) {
            for (const d of emptyDiamonds) {
                firstCandidates.add(d);
            }
        } else {
            for (const insurgent of insurgents) {
                for (const n of GuerrillaGame.orthNeighbours(insurgent)) {
                    if (emptyDiamonds.has(n)) {
                        firstCandidates.add(n);
                    }
                }
            }
        }

        const moves: string[] = [];
        for (const first of firstCandidates) {
            for (const second of GuerrillaGame.orthNeighbours(first)) {
                if (emptyDiamonds.has(second)) {
                    moves.push(`${first},${second}`);
                }
            }
        }
        return moves.sort((a, b) => a.localeCompare(b));
    }

    private movesForP2(cell: string, board: Map<string, playerid>): string[] {
        if (board.get(cell) !== 2) {
            return [];
        }

        const g = GuerrillaGame.squareGraph;
        const moves: string[] = [];
        const [fx, fy] = g.algebraic2coords(cell);

        for (const dir of diagDirections) {
            const dest = g.move(fx, fy, dir);
            if (dest === undefined) {
                continue;
            }
            const to = g.coords2algebraic(...dest);
            if (!GuerrillaGame.isEmptySquare(board, to)) {
                continue;
            }
            const diamond = GuerrillaGame.crossedDiamond(cell, to);
            if (diamond === undefined) {
                continue;
            }
            if (GuerrillaGame.isInsurgent(board, diamond)) {
                moves.push(`${cell}x${to}`);
            } else if (!board.has(diamond)) {
                moves.push(`${cell}-${to}`);
            }
        }
        return moves;
    }

    private p2CaptureTargets(cell: string, insurgentBits: bigint, secMask: bigint): string[] {
        const g = GuerrillaGame.squareGraph;
        const targets: string[] = [];
        const [fx, fy] = g.algebraic2coords(cell);

        for (const dir of diagDirections) {
            const dest = g.move(fx, fy, dir);
            if (dest === undefined) {
                continue;
            }
            const to = g.coords2algebraic(...dest);
            if (GuerrillaGame.securityOnSquare(secMask, to)) {
                continue;
            }
            const diamond = GuerrillaGame.crossedDiamond(cell, to);
            if (diamond === undefined) {
                continue;
            }
            if (GuerrillaGame.insurgentOnDiamond(insurgentBits, diamond)) {
                targets.push(to);
            }
        }
        return targets;
    }

    private enumerateCaptureTails(
        last: string,
        insurgentBits: bigint,
        secMask: bigint,
        memo: Map<string, string[]>,
    ): string[] {
        const key = `${last}:${insurgentBits}:${secMask}`;
        const cached = memo.get(key);
        if (cached !== undefined) {
            return cached;
        }

        const caps = this.p2CaptureTargets(last, insurgentBits, secMask);
        const tails: string[] = [];
        if (caps.length === 0) {
            tails.push("");
        } else {
            for (const to of caps) {
                const diamond = GuerrillaGame.crossedDiamond(last, to)!;
                const bits2 = GuerrillaGame.clearInsurgentDiamond(insurgentBits, diamond);
                const sec2 = GuerrillaGame.moveSecurityOnMask(secMask, last, to);
                for (const sub of this.enumerateCaptureTails(to, bits2, sec2, memo)) {
                    tails.push(`x${to}${sub}`);
                }
            }
        }
        memo.set(key, tails);
        return tails;
    }

    private movesP2(): string[] {
        const board = this.board;
        const pieces = [...board.entries()]
            .filter(([cell, owner]) => owner === 2 && !GuerrillaGame.isDiamond(cell))
            .map(([cell]) => cell);
        const insurgentBits = GuerrillaGame.insurgentBitsFromBoard(board);
        const secMask = GuerrillaGame.securityMaskFromBoard(board);
        const memo = new Map<string, string[]>();
        const moves: string[] = [];

        for (const cell of pieces) {
            const cellMoves = this.movesForP2(cell, board);
            for (const mv of cellMoves) {
                if (mv.includes("-")) {
                    moves.push(mv);
                } else {
                    const to = mv.split("x")[1]!;
                    const diamond = GuerrillaGame.crossedDiamond(cell, to)!;
                    const bits2 = GuerrillaGame.clearInsurgentDiamond(insurgentBits, diamond);
                    const sec2 = GuerrillaGame.moveSecurityOnMask(secMask, cell, to);
                    for (const tail of this.enumerateCaptureTails(to, bits2, sec2, memo)) {
                        moves.push(`${mv}${tail}`);
                    }
                }
            }
        }

        return [...new Set(moves)].sort((a, b) => a.localeCompare(b));
    }

    public moves(): string[] {
        if (this._legalMovesCache === undefined) {
            this._legalMovesCache = this.computeMoves();
        }
        return this._legalMovesCache;
    }

    private matchingMoves(m: string, allMoves: string[]): string[] {
        if (this.isInsurgentTurn() && !m.includes(",")) {
            return allMoves.filter(mv => mv.startsWith(`${m},`));
        }
        return allMoves.filter(mv => mv.startsWith(m) && (mv.length === m.length || "-x".includes(mv[m.length]!)));
    }

    private findPoints(partial: string, legalIn?: string[]): string[] {
        const moves = this.matchingMoves(partial, legalIn ?? this.moves());
        if (this.isInsurgentTurn()) {
            return [...new Set(moves.map(mv => mv.split(",")[1]!))];
        }

        const points: string[] = [];
        for (const mv of moves) {
            if (mv.length <= partial.length) {
                continue;
            }
            const sep = mv[partial.length];
            if (sep !== "-" && sep !== "x") {
                continue;
            }
            const next = mv.substring(partial.length + 1).match(/^[a-h][1-8]/)?.[0];
            if (next !== undefined) {
                points.push(next);
            }
        }
        return [...new Set(points)];
    }

    private extendPartialMove(partial: string, cell: string, legalIn?: string[]): string | undefined {
        for (const mv of this.matchingMoves(partial, legalIn ?? this.moves())) {
            if (mv.length <= partial.length) {
                continue;
            }
            const sep = mv[partial.length];
            if (sep !== "-" && sep !== "x") {
                continue;
            }
            const next = mv.substring(partial.length + 1).match(/^[a-h][1-8]/)?.[0];
            if (next === cell) {
                return `${partial}${sep}${cell}`;
            }
        }
        return undefined;
    }

    public handleClick(move: string, row: number, col: number, piece?: string): IClickResult {
        try {
            const g = this.graph;
            const cell = g.coords2algebraic(col, row);
            const legal = this.moves();
            let newmove = "";

            if (this.isInsurgentTurn()) {
                if (!GuerrillaGame.isDiamond(cell)) {
                    newmove = move;
                } else if (move.length === 0 || move.includes(",")) {
                    newmove = cell;
                } else {
                    newmove = `${move},${cell}`;
                }
            } else {
                if (move.length === 0) {
                    if (this.board.get(cell) === 2) {
                        newmove = cell;
                    }
                } else if (this.board.get(cell) === 2) {
                    const extended = this.extendPartialMove(move, cell, legal);
                    newmove = extended ?? cell;
                } else {
                    const extended = this.extendPartialMove(move, cell, legal);
                    newmove = extended ?? move;
                }
            }

            const matches = this.matchingMoves(newmove, legal);
            if (matches.length === 1) {
                newmove = matches[0]!;
            }

            const result = this.validateMove(newmove, {legal}) as IClickResult;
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
                message: i18next.t("apgames:validation._general.GENERIC", {move, row, col, piece, emessage: (e as Error).message})
            }
        }
    }

    public validateMove(m: string, {legal: legalIn}: {legal?: string[]} = {}): IValidationResult {
        const result: IValidationResult = {valid: false, message: i18next.t("apgames:validation._general.DEFAULT_HANDLER")};

        m = m.toLowerCase();
        m = m.replace(/\s+/g, "");

        if (m.length === 0) {
            result.valid = true;
            result.complete = -1;
            result.message = i18next.t("apgames:validation.guerrilla.INITIAL_INSTRUCTIONS", {
                context: this.isInsurgentTurn() ? "p1" : "p2",
            });
            return result;
        }

        const allMoves = legalIn ?? this.moves();
        if (allMoves.includes(m)) {
            result.valid = true;
            result.complete = 1;
            result.message = i18next.t("apgames:validation._general.VALID_MOVE");
            return result;
        }

        const matches = this.matchingMoves(m, allMoves);
        if (matches.length > 0) {
            const cancap = matches.some(mv => mv.includes("x"));
            result.valid = true;
            result.complete = -1;
            result.canrender = true;
            if (this.isInsurgentTurn()) {
                result.message = i18next.t("apgames:validation.guerrilla.PARTIAL", {context: "p1second"});
            } else {
                result.message = i18next.t("apgames:validation.guerrilla.PARTIAL", {context: cancap ? "p2cap" : "p2move"});
            }
            return result;
        }

        result.valid = false;
        result.message = i18next.t("apgames:validation._general.INVALID_MOVE", {move: m});
        return result;
    }

    public move(m: string, {trusted = false, partial = false} = {}): GuerrillaGame {
        if (this.gameover) {
            throw new UserFacingError("MOVES_GAMEOVER", i18next.t("apgames:validation._general.MOVES_GAMEOVER"));
        }

        m = m.toLowerCase();
        m = m.replace(/\s+/g, "");
        const allMoves = this.moves();
        if (!trusted) {
            const result = this.validateMove(m, {legal: allMoves});
            if (!result.valid) {
                throw new UserFacingError("VALIDATION_GENERAL", result.message)
            }
            if (!partial && !allMoves.includes(m)) {
                throw new UserFacingError("VALIDATION_FAILSAFE", i18next.t("apgames:validation._general.FAILSAFE", {move: m}))
            }
        }

        this.results = [];
        this.dots = [];
        this.partialPlacement = undefined;

        if (partial) {
            this.dots = this.findPoints(m, allMoves);
            if (this.isInsurgentTurn() && !m.includes(",")) {
                this.partialPlacement = m;
            }
            return this;
        }

        if (this.isInsurgentTurn()) {
            const [first, second] = m.split(",");
            this.board.set(first, 1);
            this.board.set(second, 1);
            this.insurgents -= 2;
            this.results.push({type: "place", where: first});
            this.results.push({type: "place", where: second});
            this.captureSurroundedP2();
        } else {
            const squares = GuerrillaGame.parseP2Squares(m);
            for (let i = 1; i < squares.length; i++) {
                const from = squares[i - 1]!;
                const to = squares[i]!;
                const diamond = GuerrillaGame.crossedDiamond(from, to);
                const isCap = m.includes(`${from}x${to}`);
                this.board.delete(from);
                if (isCap && diamond !== undefined) {
                    this.board.delete(diamond);
                    this.results.push({type: "capture", where: diamond});
                }
                this.board.set(to, 2);
                this.results.push({type: "move", from, to});
            }
        }

        this.lastmove = m;
        let newplayer = (this.currplayer as number) + 1;
        if (newplayer > this.numplayers) {
            newplayer = 1;
        }
        this.currplayer = newplayer as playerid;
        this.invalidateLegalMovesCache();

        if (!this.checkEOG()) {
            this.saveState();
        }
        return this;
    }

    /** @returns true when this turn already pushed stack state (match G1→G2 transition). */
    protected checkEOG(): boolean {
        const insurgentPieces = this.pieceCount(1);
        const securityPieces = this.pieceCount(2);

        let gameWinner: playerid | undefined;
        let insurgentsWon: boolean | undefined;

        if (insurgentPieces === 0) {
            gameWinner = this.securitySeat();
            insurgentsWon = false;
        } else if (securityPieces === 0) {
            gameWinner = this.insurgentSeat();
            insurgentsWon = true;
        } else if (this.isInsurgentTurn() && this.moves().length === 0) {
            gameWinner = this.securitySeat();
            insurgentsWon = false;
        }

        if (gameWinner === undefined) {
            return false;
        }

        if (!this.isMatch()) {
            this.gameover = true;
            this.winner = [gameWinner];
            this.results.push(
                {type: "eog"},
                {type: "winners", players: [...this.winner]}
            );
            return false;
        }

        const score = this.insurgentGameScore(insurgentsWon!);

        if (this.g1insurgentScore === undefined && !this.rolesSwapped) {
            this.g1insurgentScore = score;
            this.results.push({type: "winners", players: [gameWinner]});
            this.saveState();
            this.results = [];
            this.results.push({type: "reset"});
            this.resetForG2();
            this.saveState();
            return true;
        }

        const g2Score = score;
        const g1I = this.g1insurgentScore! < GuerrillaGame.SECURITY_WIN_SCORE;
        const g2I = g2Score < GuerrillaGame.SECURITY_WIN_SCORE;

        this.gameover = true;
        if (g1I && g2I) {
            if (this.g1insurgentScore! < g2Score) {
                this.winner = [1];
            } else if (g2Score < this.g1insurgentScore!) {
                this.winner = [2];
            } else {
                this.winner = [1, 2];
            }
        } else if (g1I && !g2I) {
            this.winner = [1];
        } else if (!g1I && g2I) {
            this.winner = [2];
        } else {
            this.winner = [1, 2];
        }

        this.results.push(
            {type: "eog"},
            {type: "winners", players: [...this.winner]}
        );
        return false;
    }

    public turnModel(): TurnModel {
        return this.isMatch() ? "sequenced" : "sequential";
    }

    public getPlies(): IGamePly[] {
        if (!this.isMatch()) {
            return super.getPlies();
        }
        const host = {
            stack: this.stack,
            numplayers: this.numplayers,
            plyFromStack: (stackIndex: number) => this.plyFromStack(stackIndex),
            shouldCloseRound: (roundPlies: IGamePly[], stackIndex: number) =>
                this.shouldCloseRound(roundPlies, stackIndex),
        };
        const plies: IGamePly[] = [];
        let round = 0;
        let playOrderInRound = 0;
        let roundPlies: IGamePly[] = [];
        for (let stackIndex = 1; stackIndex < this.stack.length; stackIndex++) {
            if (!Object.prototype.hasOwnProperty.call(this.stack[stackIndex], "lastmove")) {
                continue;
            }
            const ply = host.plyFromStack(stackIndex);
            playOrderInRound += 1;
            ply.round = round;
            ply.playOrder = playOrderInRound;
            roundPlies.push(ply);
            plies.push(ply);
            if (host.shouldCloseRound(roundPlies, stackIndex)) {
                round += 1;
                playOrderInRound = 0;
                roundPlies = [];
            }
        }
        return plies;
    }

    protected shouldCloseRound(roundPlies: IGamePly[], stackIndex: number): boolean {
        if (!this.isMatch()) {
            return defaultShouldCloseRound(this, roundPlies);
        }
        return sequencedShouldCloseRound(this, roundPlies, stackIndex);
    }

    public getRounds(): IGameRound[] {
        if (!this.isMatch()) {
            return super.getRounds();
        }
        return this.getPlies().map((ply) => this.buildRoundRow([ply]));
    }

    protected compactExportRounds(rounds: IGameRound[]): IGameRound[] {
        if (!this.isMatch()) {
            return super.compactExportRounds(rounds);
        }
        return rounds;
    }

    public sidebarStatuses(): IStatus[] {
        const statuses: IStatus[] = [];
        if (this.isMatch()) {
            statuses.push({
                key: this.neutralAreaLabel("apgames:status.PHASE"),
                value: [this.neutralAreaLabel(this.rolesSwapped
                    ? "apgames:status.guerrilla.GAME2"
                    : "apgames:status.guerrilla.GAME1")],
            });
            if (this.g1insurgentScore !== undefined) {
                statuses.push({
                    key: this.neutralAreaLabel("apgames:status.guerrilla.G1_SCORE"),
                    value: [this.g1insurgentScore.toString()],
                });
            }
        }
        statuses.push({
            key: this.neutralAreaLabel("apgames:status.guerrilla.INSURGENTS"),
            value: [this.insurgents.toString()],
        });
        return statuses;
    }

    public state(): IGuerrillaState {
        return {
            game: GuerrillaGame.gameinfo.uid,
            numplayers: this.numplayers,
            variants: this.variants,
            gameover: this.gameover,
            winner: [...this.winner],
            stack: [...this.stack]
        };
    }

    public moveState(): IMoveState {
        const state: IMoveState = {
            _version: GuerrillaGame.gameinfo.version,
            _results: [...this.results],
            _timestamp: new Date(),
            currplayer: this.currplayer,
            board: new Map(this.board),
            insurgents: this.insurgents,
            rolesSwapped: this.rolesSwapped,
            g1insurgentScore: this.g1insurgentScore,
        };
        if (this.lastmove !== undefined) {
            state.lastmove = this.lastmove;
        }
        return state;
    }

    public render(): APRenderRep {
        const g = this.graph;
        const insurgentColour = this.insurgentColour();
        const securityColour = this.securityColour();
        let pstr = "";
        for (const row of g.listCells(true) as string[][]) {
            if (pstr.length > 0) {
                pstr += "\n";
            }
            const pieces: string[] = [];
            for (const cell of row) {
                if (this.board.has(cell)) {
                    const contents = this.board.get(cell)!;
                    pieces.push(contents === 1 ? "A" : "B");
                } else if (cell === this.partialPlacement) {
                    pieces.push("A");
                } else {
                    pieces.push("-");
                }
            }
            pstr += pieces.join("");
        }

        const rep: APRenderRep = {
            board: {
                style: "squares-diamonds-checkered",
                width: GuerrillaGame.BOARD_SIZE,
                height: GuerrillaGame.BOARD_SIZE,
            },
            legend: {
                A: {
                    name: "piece",
                    colour: insurgentColour,
                    scale: 0.4,
                },
                B: {
                    name: "piece",
                    colour: securityColour,
                    scale: 0.95,
                },
            },
            pieces: pstr,
        };

        if (this.results.length > 0) {
            rep.annotations = [];
            for (const r of this.results) {
                if (r.type === "move") {
                    const [fromX, fromY] = g.algebraic2coords(r.from);
                    const [toX, toY] = g.algebraic2coords(r.to);
                    rep.annotations.push({type: "move", targets: [{row: fromY, col: fromX}, {row: toY, col: toX}]});
                } else if (r.type === "place") {
                    const [x, y] = g.algebraic2coords(r.where!);
                    rep.annotations.push({type: "enter", targets: [{row: y, col: x}]});
                } else if (r.type === "capture") {
                    const [x, y] = g.algebraic2coords(r.where!);
                    rep.annotations.push({type: "exit", targets: [{row: y, col: x}]});
                }
            }
        }

        if (this.partialPlacement !== undefined) {
            if (!("annotations" in rep)) {
                rep.annotations = [];
            }
            const [x, y] = g.algebraic2coords(this.partialPlacement);
            rep.annotations!.push({type: "enter", targets: [{row: y, col: x}]});
        }

        if (this.dots.length > 0) {
            if (!("annotations" in rep)) {
                rep.annotations = [];
            }
            const coords: RowCol[] = [];
            for (const dot of this.dots) {
                const [x, y] = g.algebraic2coords(dot);
                coords.push({row: y, col: x});
            }
            rep.annotations!.push({type: "dots", targets: coords as [RowCol, ...RowCol[]]});
        }

        return rep;
    }


    public chatLogEntries(players: string[] = []): ChatLogEntry[] {
        const entries: ChatLogEntry[] = [];
        for (let si = 0; si < this.stack.length; si++) {
            const state = this.stack[si];
            if (state._results === undefined || state._results.length === 0) {
                continue;
            }
            const nextState = this.stack[si + 1];
            const nextFrameHasReset = nextState?._results?.some((res) => res.type === "reset") ?? false;
            const priorFrameWinners = si > 0
                ? this.stack[si - 1]._results?.find((res) => res.type === "winners")
                : undefined;
            const lines: ChatLogLine[] = [];
            const currplayer = state.currplayer as number;
            const defaultSeat = this.resolveChatSeat(state._results[0], currplayer);
            const ctx: ChatLogCollectContext & {
                nextFrameHasReset?: boolean;
                priorFrameWinners?: APMoveResult;
            } = {
                results: state._results,
                currplayer,
                defaultSeat,
                players,
                nextFrameHasReset,
                priorFrameWinners,
            };
            for (const r of state._results) {
                this.collectChatLogLine(lines, r, ctx);
            }
            if (state._results.find((res) => res.type === "deltaScore") !== undefined) {
                if ("scores" in state && !this.getFlags().includes("simultaneous")) {
                    this.pushSeatChatLine(lines, defaultSeat, "apresults:_general.SCORE_REPORT.default", {
                        score: (state.scores as number[])[defaultSeat - 1],
                    });
                }
            }
            entries.push({
                timestamp: (state._timestamp && new Date(state._timestamp).toISOString()) || "unknown",
                lines,
            });
        }
        return entries;
    }

    public collectChatLogLine(lines: ChatLogLine[], r: APMoveResult, ctx: ChatLogCollectContext): boolean {
        const gCtx = ctx as ChatLogCollectContext & {
            nextFrameHasReset?: boolean;
            priorFrameWinners?: APMoveResult;
        };
        switch (r.type) {
            case "winners": {
                const idx = ctx.results.indexOf(r);
                if (idx >= 0 && ctx.results[idx + 1]?.type === "reset") {
                    return true;
                }
                if (gCtx.nextFrameHasReset) {
                    return true;
                }
                return super.collectChatLogLine(lines, r, ctx);
            }
            case "reset": {
                const idx = ctx.results.indexOf(r);
                let prev = idx > 0 ? ctx.results[idx - 1] : undefined;
                if (prev?.type !== "winners" && gCtx.priorFrameWinners?.type === "winners") {
                    prev = gCtx.priorFrameWinners;
                }
                if (prev?.type === "winners" && prev.players.length > 0) {
                    const names = prev.players.map(w => this.resolveChatPlayerName(w, ctx.players));
                    this.pushNeutralChatLine(lines, "apresults:guerrilla.RESET.default", {
                        player: names.join(", "),
                    });
                    return true;
                }
                this.pushNeutralChatLine(lines, "apresults:guerrilla.RESET.default");
                return true;
            }
            case "place":
                this.pushSeatChatLine(lines, ctx.defaultSeat, "apresults:_general.PLACE.nowhat", {where: r.where!});
                return true;
            case "capture":
                this.pushSeatChatLine(lines, ctx.defaultSeat, "apresults:_general.CAPTURE.nowhat", {where: r.where!});
                return true;
            default:
                return super.collectChatLogLine(lines, r, ctx);
        }
    }


    public clone(): GuerrillaGame {
        return new GuerrillaGame(this.serialize());
    }
}


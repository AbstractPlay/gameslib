import {
    GameBase,
    IAPGameState,
    IClickResult,
    IIndividualState,
    IScores,
    IValidationResult,
} from "./_base.js";
import type { APGamesInformation } from "../schemas/gameinfo.js";
import type {
    AnnotationBasic,
    APRenderRep,
    AreaTrack,
    Colourfuncs,
    MarkerGlyph,
    RowCol,
} from "@abstractplay/renderer/build/schemas/schema";
import type { APMoveResult } from "../schemas/moveresults.js";
import { cloneState, reviver, UserFacingError } from "../common/index.js";
import { HexTriGraph, type HexDir } from "../common/graphs/hextri.js";
import { connectedComponents } from "graphology-components";
import i18next from "i18next";

export const gameApgamesEn = {
    validation: {
        INITIAL_INSTRUCTIONS: "Select one of your pawns then a destination in a legal direction.",
        PARTIAL: "Select the destination for this pawn, or select a different pawn.",
        NOT_YOURS: "You can only move your own pawns.",
        GAMEOVER: "The game is already over.",
        BAD_MOVE: "That move is not legal.",
        BACKWARD: "Pawns cannot move backward.",
        SIDEWAYS: "Sideways moves are only allowed when they reduce your number of objects.",
        FRIENDLY_DEST: "You cannot land on a friendly pawn.",
    },
    status: {
        OBJECTS: "Objects",
    },
};

export type playerid = 1 | 2;

const ALL_DIRS: HexDir[] = ["NE", "E", "SE", "SW", "W", "NW"];

/** P1 starts on rows a/b toward i; P2 starts on rows i/h toward a. */
const FORWARD: Record<playerid, ReadonlySet<HexDir>> = {
    1: new Set(["NE", "NW"]),
    2: new Set(["SW", "SE"]),
};
const SIDEWAYS: Record<playerid, ReadonlySet<HexDir>> = {
    1: new Set(["E", "W"]),
    2: new Set(["E", "W"]),
};
const BACKWARD: Record<playerid, ReadonlySet<HexDir>> = {
    1: new Set(["SW", "SE"]),
    2: new Set(["NE", "NW"]),
};

export const LAG_GRAPH = new HexTriGraph(5, 9);

function lagStartRows(): [string[], string[]] {
    const rows = LAG_GRAPH.listCells(true) as string[][];
    const p1 = [...rows[rows.length - 2]!, ...rows[rows.length - 1]!];
    const p2 = [...rows[0]!, ...rows[1]!];
    return [p1, p2];
}

const [LAG_P1_ROWS, LAG_P2_ROWS] = lagStartRows();
export const LAG_P1_START = LAG_P1_ROWS;
export const LAG_P2_START = LAG_P2_ROWS;

const TRACK_MIN = 9;

const TRACK_NUMBER_COLOUR: Colourfuncs = {
    func: "bestContrast",
    bg: "_context_background",
    fg: ["#000000", "#ffffff"],
};

/** When both seats share a track row, nudge glyphs vertically (nudges are 1/500 of a cell). */
const TRACK_TIE_STACK_NUDGE = 72;

function ensureTrackNumberLegend(value: number, legend: NonNullable<APRenderRep["legend"]>): string {
    const key = value <= 9 ? `N${value}` : `N${value}p`;
    if (legend[key] !== undefined) {
        return key;
    }
    if (value >= 1 && value <= 9) {
        legend[key] = {
            name: `piecepack-number-${value}`,
            colour: TRACK_NUMBER_COLOUR,
        };
    } else {
        legend[key] = [
            { name: "piecepack-number-void", colour: TRACK_NUMBER_COLOUR },
            { text: String(value), colour: TRACK_NUMBER_COLOUR, scale: 0.55 },
        ];
    }
    return key;
}

function ensureTrackTieStackLegend(legend: NonNullable<APRenderRep["legend"]>): void {
    if (legend.AT === undefined) {
        legend.AT = {
            name: "piece",
            colour: 1,
            nudge: { dx: 0, dy: TRACK_TIE_STACK_NUDGE },
        };
    }
    if (legend.BT === undefined) {
        legend.BT = {
            name: "piece",
            colour: 2,
            nudge: { dx: 0, dy: -TRACK_TIE_STACK_NUDGE },
        };
    }
}

export function objectCount(player: playerid, board: Map<string, playerid>, graph: HexTriGraph = LAG_GRAPH): number {
    const owned = new Set(
        [...board.entries()].filter(([, o]) => o === player).map(([c]) => c),
    );
    if (owned.size === 0) {
        return 0;
    }
    const g = graph.graph.copy();
    for (const node of [...g.nodes()]) {
        if (!owned.has(node)) {
            g.dropNode(node);
        }
    }
    return connectedComponents(g).length;
}

function syncObjects(board: Map<string, playerid>): [number, number] {
    return [objectCount(1, board), objectCount(2, board)];
}

export interface IMoveState extends IIndividualState {
    currplayer: playerid;
    board: Map<string, playerid>;
    objects: [number, number];
    lastmove?: string;
}

export interface ILagState extends IAPGameState {
    winner: playerid[];
    stack: Array<IMoveState>;
}

export class LagGame extends GameBase {
    public static readonly gameinfo: APGamesInformation = {
        name: "Lag",
        uid: "lag",
        playercounts: [2],
        version: "20261226",
        dateAdded: "2026-12-26",
        description:
            "On a hexagonal board, move a pawn as many cells as the number of your connected groups. Fewest groups when your opponent cannot move wins.",
        notes:
            "Designed by Takuro Kawasaki. Each player begins with eleven pawns on the two rows nearest their side. A set of adjacent friendly pawns is one **object**; your movement distance equals your object count on the meter. You may jump over any pawns along a straight line, capture on the destination, and never land on a friend. Moves are forward by default; sideways only when they reduce your object count; never backward. After each move both players update their object counts. If the player to move has no legal move, the game ends; fewer objects wins, with ties going to the player who could not move.",
        urls: [
            "https://kanare-abstract.com/en-ca/products/lag",
            "https://boardgamegeek.com/boardgame/418440/lag",
        ],
        bggid: "418440",
        people: [
            {
                type: "designer",
                name: "Takuro Kawasaki",
                urls: [],
            },
            {
                type: "publisher",
                name: "Kanare Kato",
                urls: ["https://kanare-abstract.com"],
                apid: "0998417b-d2b5-4a3f-8f5d-965e67b290b8",
            },
            {
                type: "coder",
                name: "Aaron Dalton (Perlkönig)",
                urls: [],
                apid: "124dd3ce-b309-4d14-9c8e-856e56241dfe",
            },
        ],
        categories: [
            "goal>score>eog",
            "mechanic>move",
            "mechanic>capture",
            "board>shape>hex",
            "board>connect>hex",
            "components>simple>1per",
        ],
        flags: ["experimental", "scores", "perspective"],
    };

    public readonly graph = LAG_GRAPH;
    public numplayers = 2;
    public currplayer: playerid = 1;
    public board!: Map<string, playerid>;
    public objects: [number, number] = [1, 1];
    public gameover = false;
    public winner: playerid[] = [];
    public variants: string[] = [];
    public stack!: Array<IMoveState>;
    public results: Array<APMoveResult> = [];

    private selected?: string;
    private destDots: string[] = [];

    public static initialBoard(): Map<string, playerid> {
        const board = new Map<string, playerid>();
        for (const cell of LAG_P1_START) {
            board.set(cell, 1);
        }
        for (const cell of LAG_P2_START) {
            board.set(cell, 2);
        }
        return board;
    }

    constructor(state?: ILagState | string, variants?: string[]) {
        super();
        if (state === undefined) {
            if (variants !== undefined) {
                this.variants = [...variants];
            }
            const board = LagGame.initialBoard();
            const fresh: IMoveState = {
                _version: LagGame.gameinfo.version,
                _results: [],
                _timestamp: new Date(),
                currplayer: 1,
                board,
                objects: syncObjects(board),
            };
            this.stack = [fresh];
        } else {
            if (typeof state === "string") {
                state = JSON.parse(state, reviver) as ILagState;
            }
            if (state.game !== LagGame.gameinfo.uid) {
                throw new Error(`The Lag engine cannot process a game of '${state.game}'.`);
            }
            this.gameover = state.gameover;
            this.winner = [...state.winner];
            this.variants = [...state.variants];
            this.stack = [...state.stack];
        }
        this.load();
    }

    public load(idx = -1): LagGame {
        if (idx < 0) {
            idx += this.stack.length;
        }
        if (idx < 0 || idx >= this.stack.length) {
            throw new Error("Could not load the requested state from the stack.");
        }
        const state = this.stack[idx]!;
        this.currplayer = state.currplayer;
        this.board = new Map(state.board);
        this.objects = [...state.objects];
        this.lastmove = state.lastmove;
        this.results = [...state._results];
        this.selected = undefined;
        this.destDots = [];
        return this;
    }

    private rowCol(cell: string): RowCol {
        const [col, row] = this.graph.algebraic2coords(cell);
        return { row, col };
    }

    private rayCells(from: string, dir: HexDir): string[] {
        const [x, y] = this.graph.algebraic2coords(from);
        return this.graph.ray(x, y, dir).map(c => this.graph.coords2algebraic(...c));
    }

    private destination(from: string, dir: HexDir, steps: number): string | undefined {
        const ray = this.rayCells(from, dir);
        if (ray.length < steps) {
            return undefined;
        }
        return ray[steps - 1];
    }

    private applyToBoard(
        board: Map<string, playerid>,
        from: string,
        to: string,
        player: playerid,
    ): Map<string, playerid> {
        const next = new Map(board);
        next.delete(from);
        const victim = next.get(to);
        if (victim !== undefined && victim !== player) {
            next.delete(to);
        }
        next.set(to, player);
        return next;
    }

    private isLegalMove(
        from: string,
        to: string,
        player: playerid,
        board: Map<string, playerid>,
    ): boolean {
        if (board.get(from) !== player) {
            return false;
        }
        const steps = objectCount(player, board);
        if (steps === 0) {
            return false;
        }
        const bearing = this.graph.bearing(from, to);
        if (bearing === undefined) {
            return false;
        }
        if (BACKWARD[player].has(bearing) || (!FORWARD[player].has(bearing) && !SIDEWAYS[player].has(bearing))) {
            return false;
        }
        const dest = this.destination(from, bearing, steps);
        if (dest !== to) {
            return false;
        }
        if (board.get(to) === player) {
            return false;
        }
        if (SIDEWAYS[player].has(bearing)) {
            const before = objectCount(player, board);
            const afterBoard = this.applyToBoard(board, from, to, player);
            const after = objectCount(player, afterBoard);
            if (after >= before) {
                return false;
            }
        }
        return true;
    }

    public legalMovesFrom(from: string, player?: playerid): string[] {
        if (player === undefined) {
            player = this.currplayer;
        }
        const moves: string[] = [];
        for (const dir of ALL_DIRS) {
            if (BACKWARD[player].has(dir)) {
                continue;
            }
            const steps = objectCount(player, this.board);
            const to = this.destination(from, dir, steps);
            if (to === undefined) {
                continue;
            }
            if (this.isLegalMove(from, to, player, this.board)) {
                moves.push(`${from}-${to}`);
            }
        }
        return moves.sort((a, b) => a.localeCompare(b));
    }

    public moves(player?: playerid): string[] {
        if (this.gameover) {
            return [];
        }
        if (player === undefined) {
            player = this.currplayer;
        }
        const all: string[] = [];
        for (const [cell, owner] of this.board.entries()) {
            if (owner !== player) {
                continue;
            }
            all.push(...this.legalMovesFrom(cell, player));
        }
        return all.sort((a, b) => a.localeCompare(b));
    }

    public handleClick(move: string, row: number, col: number, piece?: string): IClickResult {
        try {
            const cell = this.graph.coords2algebraic(col, row);
            const from = move.includes("-") ? move.split("-")[0]! : move;
            let newmove: string;
            if (cell === move || cell === from) {
                newmove = "";
            } else if (this.board.get(cell) === this.currplayer) {
                newmove = cell;
            } else if (move !== "" && !move.includes("-")) {
                newmove = `${move}-${cell}`;
            } else {
                newmove = cell;
            }
            const result = this.validateMove(newmove) as IClickResult;
            if (!result.valid) {
                result.move = from;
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
            result.message = i18next.t("apgames:validation.lag.GAMEOVER");
            return result;
        }

        if (m.length === 0) {
            this.selected = undefined;
            this.destDots = [];
            result.valid = true;
            result.complete = -1;
            result.canrender = true;
            result.message = i18next.t("apgames:validation.lag.INITIAL_INSTRUCTIONS");
            return result;
        }

        if (!m.includes("-")) {
            if (this.board.get(m) !== this.currplayer) {
                result.message = i18next.t("apgames:validation.lag.NOT_YOURS");
                return result;
            }
            if (this.legalMovesFrom(m).length < 1) {
                result.message = i18next.t("apgames:validation._general.NO_MOVES", { where: m });
                return result;
            }
            result.valid = true;
            result.complete = 0;
            result.canrender = true;
            result.message = i18next.t("apgames:validation.lag.PARTIAL");
            this.selected = m;
            this.destDots = this.legalMovesFrom(m).map(mv => mv.split("-")[1]!);
            return result;
        }

        if (!legal.includes(m)) {
            const [from, to] = m.split("-");
            if (this.board.get(from) !== this.currplayer) {
                result.message = i18next.t("apgames:validation.lag.NOT_YOURS");
            } else if (this.graph.bearing(from, to) !== undefined && BACKWARD[this.currplayer].has(this.graph.bearing(from, to)!)) {
                result.message = i18next.t("apgames:validation.lag.BACKWARD");
            } else if (this.board.get(to) === this.currplayer) {
                result.message = i18next.t("apgames:validation.lag.FRIENDLY_DEST");
            } else if (
                this.graph.bearing(from, to) !== undefined &&
                SIDEWAYS[this.currplayer].has(this.graph.bearing(from, to)!)
            ) {
                result.message = i18next.t("apgames:validation.lag.SIDEWAYS");
            } else {
                result.message = i18next.t("apgames:validation.lag.BAD_MOVE");
            }
            return result;
        }

        result.valid = true;
        result.complete = 1;
        result.canrender = true;
        result.message = i18next.t("apgames:validation._general.VALID_MOVE");
        return result;
    }

    public move(m: string, { trusted = false, partial = false } = {}): LagGame {
        if (this.gameover) {
            throw new UserFacingError("MOVES_GAMEOVER", i18next.t("apgames:validation._general.MOVES_GAMEOVER"));
        }
        m = m.toLowerCase().replace(/\s+/g, "");
        if (!trusted) {
            const result = this.validateMove(m);
            if (!result.valid) {
                throw new UserFacingError("VALIDATION_GENERAL", result.message);
            }
            if (!partial && m.includes("-") && !this.moves().includes(m)) {
                throw new UserFacingError("VALIDATION_FAILSAFE", i18next.t("apgames:validation._general.FAILSAFE", { move: m }));
            }
        }

        if (m.length === 0) {
            this.selected = undefined;
            this.destDots = [];
            return this;
        }

        if (partial && !m.includes("-")) {
            this.selected = m;
            this.destDots = this.legalMovesFrom(m).map(mv => mv.split("-")[1]!);
            return this;
        }

        this.selected = undefined;
        this.destDots = [];
        this.results = [];
        if (m.includes("-")) {
            const [from, to] = m.split("-");
            const captured = this.board.has(to) && this.board.get(to) !== this.currplayer;
            this.board = this.applyToBoard(this.board, from, to, this.currplayer);
            this.objects = syncObjects(this.board);
            this.results.push({
                type: "move",
                from,
                to,
            });
            if (captured) {
                this.results.push({ type: "capture", where: to });
            }
        }

        this.lastmove = m;
        this.currplayer = (this.currplayer % 2 + 1) as playerid;
        this.checkEOG();
        this.saveState();
        return this;
    }

    protected checkEOG(): LagGame {
        if (this.gameover) {
            return this;
        }
        if (this.moves().length > 0) {
            return this;
        }
        this.gameover = true;
        const [o1, o2] = this.objects;
        if (o1 === o2) {
            this.winner = [this.currplayer];
        } else if (o1 < o2) {
            this.winner = [1];
        } else {
            this.winner = [2];
        }
        this.results.push({ type: "eog", reason: "stalemate" });
        this.results.push({ type: "winners", players: [...this.winner] });
        return this;
    }

    public state(): ILagState {
        return {
            game: LagGame.gameinfo.uid,
            numplayers: this.numplayers,
            variants: [...this.variants],
            gameover: this.gameover,
            winner: [...this.winner],
            stack: [...this.stack],
        };
    }

    public moveState(): IMoveState {
        return {
            _version: LagGame.gameinfo.version,
            _results: [...this.results],
            _timestamp: new Date(),
            currplayer: this.currplayer,
            lastmove: this.lastmove,
            board: cloneState(this.board) as Map<string, playerid>,
            objects: [...this.objects],
        };
    }

    public sidebarScores(): IScores[] {
        return [
            {
                name: this.neutralAreaLabel("apgames:status.lag.OBJECTS"),
                scores: [this.objects[0], this.objects[1]],
            },
        ];
    }

    private trackLen(): number {
        return Math.max(TRACK_MIN, this.objects[0], this.objects[1]);
    }

  /**
   * Shared object-count track: row labels are `board.markers`; seat discs are normal legend pieces
   * (`A` / `B`, or `AT` / `BT` when tied on a row — vertical nudge because track areas do not
   * apply the main board's stacking-offset pass).
   */
    private buildTrack(legend: NonNullable<APRenderRep["legend"]>): AreaTrack {
        const trackLen = this.trackLen();
        const grid: string[][][] = [];
        const markers: MarkerGlyph[] = [];
        let tieStack = false;
        for (let r = 0; r < trackLen; r++) {
            const value = trackLen - r;
            const numKey = ensureTrackNumberLegend(value, legend);
            markers.push({
                type: "glyph",
                glyph: numKey,
                belowGrid: true,
                points: [{ row: r, col: 0 }] as [RowCol, ...RowCol[]],
            });
            const on1 = this.objects[0] === value;
            const on2 = this.objects[1] === value;
            const cell: string[] = [];
            if (on1 && on2) {
                cell.push("AT", "BT");
                tieStack = true;
            } else if (on1) {
                cell.push("A");
            } else if (on2) {
                cell.push("B");
            }
            grid.push([cell]);
        }
        if (tieStack) {
            ensureTrackTieStackLegend(legend);
        }
        return {
            type: "track",
            position: "left",
            board: {
                style: "squares",
                width: 1,
                height: trackLen,
                markers,
            },
            pieces: grid as NonNullable<AreaTrack["pieces"]>,
        };
    }

    public render(): APRenderRep {
        const pstr = (this.graph.listCells(true) as string[][])
            .map(row =>
                row
                    .map(cell => {
                        const o = this.board.get(cell);
                        return o === 1 ? "A" : o === 2 ? "B" : "-";
                    })
                    .join(","),
            )
            .join("\n");

        const legend: APRenderRep["legend"] = {
            A: { name: "piece", colour: 1 },
            B: { name: "piece", colour: 2 },
        };

        const rep: APRenderRep = {
            renderer: "stacking-offset",
            board: {
                style: "hex-of-hex",
                minWidth: 5,
                maxWidth: 9,
            },
            legend,
            pieces: pstr,
            areas: [this.buildTrack(legend)],
        };

        const annotations: AnnotationBasic[] = [];
        for (const r of this.results) {
            if (r.type === "move" && r.from !== undefined && r.to !== undefined) {
                annotations.push({
                    type: "move",
                    targets: [this.rowCol(r.from), this.rowCol(r.to)],
                    arrow: true,
                });
            } else if (r.type === "capture" && r.where !== undefined) {
                annotations.push({ type: "exit", targets: [this.rowCol(r.where)] });
            }
        }
        if (this.selected !== undefined) {
            annotations.push({ type: "enter", targets: [this.rowCol(this.selected)] });
        }
        const dotCells =
            this.destDots.length > 0
                ? this.destDots
                : this.selected !== undefined
                  ? this.legalMovesFrom(this.selected).map(mv => mv.split("-")[1]!)
                  : [];
        if (dotCells.length > 0) {
            annotations.push({
                type: "dots",
                targets: dotCells.map(c => this.rowCol(c)) as [RowCol, ...RowCol[]],
            });
        }
        if (annotations.length > 0) {
            rep.annotations = annotations;
        }

        return rep;
    }

    public clone(): LagGame {
        return new LagGame(this.serialize());
    }
}
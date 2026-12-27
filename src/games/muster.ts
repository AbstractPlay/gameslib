import {
    GameBase,
    IAPGameState,
    IClickResult,
    IIndividualState,
    IScores,
    IValidationResult,
    type ChatLogCollectContext,
    type ChatLogLine,
} from "./_base.js";
import type { APGamesInformation } from "../schemas/gameinfo.js";
import type { AnnotationBasic, APRenderRep, RowCol } from "@abstractplay/renderer/build/schemas/schema";
import type { APMoveResult } from "../schemas/moveresults.js";
import { cloneState, reviver, UserFacingError } from "../common/index.js";
import type { SquareGraph } from "../common/graphs/square.js";
import i18next from "i18next";
import {
    type MusterBoardConfig,
    type playerid,
    MUSTER_RESERVE_PER_PLAYER,
    musterBoardConfig,
    musterFriendlyNeighbours,
    musterGraph,
    musterHasLegalPlacement,
    musterIsPlayable,
    musterMoveDestinations,
    musterOpponentTrapped,
    musterPlacementCells,
    musterUpInitialBoard,
    musterUpInitialReserve,
    musterUnifyWin,
} from "./muster/rules.js";

export const gameApgamesEn = {
    validation: {
        INITIAL_INSTRUCTIONS_PLACE: "You must place a disc on an empty cell that is not adjacent to any of your other discs.",
        INITIAL_INSTRUCTIONS_MOVE: "Select one of your discs, then click an empty adjacent cell to move it.",
        INITIAL_INSTRUCTIONS_MUSTER_UP: "Select one of your discs, then click an empty cell to move or jump to.",
        PARTIAL_MOVE: "Select the destination for your disc, or select a different disc.",
        MUST_PLACE: "You must place a disc when a legal placement is available.",
        PLACE_REQUIRED_NO_MOVE: "You may not move when a valid placement is possible.",
        PLACE_ADJACENT_TO_OWN: "You may not place a piece adjacent to any of your other pieces.",
        NOT_PLACEMENT: "{{where}} is not a legal placement.",
        NOT_MOVE: "That is not a legal move for the selected disc.",
        NO_RESERVE: "You have no discs left in reserve.",
        GAMEOVER: "The game is already over.",
    },
    variants: {
        "size-7": {
            name: "7×7 board",
        },
        "#board": {
            name: "10×10 board",
        },
        "muster-up": {
            name: "Muster Up",
            description: "Pieces start on predetermined cells; moves may jump over lines of pieces to the first empty cell beyond.",
        },
    },
};

export const gameApresultsEn = {
    PLACE: {
        default: "{{player}} placed a disc at {{where}}.",
    },
    MOVE: {
        jump: "{{player}} jumped from {{from}} to {{to}}.",
    },
    EOG: {
        unify: "{{player}} united all discs on the board and cannot place another.",
        trap: "{{player}} trapped part of the opponent's army.",
    },
};

export interface IMoveState extends IIndividualState {
    currplayer: playerid;
    board: Map<string, playerid>;
    reserve: [number, number];
    lastmove?: string;
}

export interface IMusterState extends IAPGameState {
    winner: playerid[];
    stack: Array<IMoveState>;
}

export class MusterGame extends GameBase {
    public static readonly gameinfo: APGamesInformation = {
        name: "Make Muster",
        uid: "muster",
        playercounts: [2],
        version: "20261225",
        dateAdded: "2026-12-25",
        description:
            "Deploy discs without touching your own, or move when you cannot place. Unite your on-board army and block further placement, or trap part of the opponent's force.",
        notes:
            "Player 1 moves first. Passing is not allowed. If the same board position occurs twice, the game is drawn. **Muster Up** uses a preset checkerboard and allows jumps over lines of pieces. The boxed game uses two disc colours; AP uses the default seat palettes.",
        urls: [
            "https://kanare-abstract.com/en/products/make-muster",
            "https://boardgamegeek.com/boardgame/310122/make-muster",
        ],
        bggid: "310122",
        people: [
            {
                type: "designer",
                name: "Dale Walton",
                urls: ["https://boardgamegeek.com/boardgamedesigner/1988/dale-walton"],
                apid: "1f26a119-d9a4-4ff1-bbc7-ec599c07ea1e",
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
        variants: [
            { uid: "size-7", group: "board" },
            { uid: "#board" },
            { uid: "muster-up" },
        ],
        categories: [
            "goal>unify",
            "mechanic>place",
            "mechanic>move",
            "mechanic>enclose",
            "board>shape>rect",
            "board>connect>rect",
            "components>simple",
        ],
        flags: ["experimental", "automove"],
    };

    public numplayers = 2;
    public currplayer: playerid = 1;
    public board!: Map<string, playerid>;
    public reserve: [number, number] = [MUSTER_RESERVE_PER_PLAYER, MUSTER_RESERVE_PER_PLAYER];
    public gameover = false;
    public winner: playerid[] = [];
    public variants: string[] = [];
    public stack!: Array<IMoveState>;
    public results: Array<APMoveResult> = [];

    public boardConfig!: MusterBoardConfig;
    public graph!: SquareGraph;

    private selected?: string;
    private dots: string[] = [];

    constructor(state?: IMusterState | string, variants?: string[]) {
        super();
        if (state === undefined) {
            if (variants !== undefined) {
                this.variants = [...variants];
            }
            this.boardConfig = musterBoardConfig(this.variants);
            this.graph = musterGraph(this.boardConfig);
            let board: Map<string, playerid>;
            let reserve: [number, number];
            if (this.isMusterUp()) {
                board = musterUpInitialBoard(this.boardConfig, this.graph);
                reserve = musterUpInitialReserve(this.boardConfig, board);
            } else {
                board = new Map();
                reserve = [MUSTER_RESERVE_PER_PLAYER, MUSTER_RESERVE_PER_PLAYER];
            }
            const fresh: IMoveState = {
                _version: MusterGame.gameinfo.version,
                _results: [],
                _timestamp: new Date(),
                currplayer: 1,
                board,
                reserve,
            };
            this.stack = [fresh];
        } else {
            if (typeof state === "string") {
                state = JSON.parse(state, reviver) as IMusterState;
            }
            if (state.game !== MusterGame.gameinfo.uid) {
                throw new Error(`The Make Muster engine cannot process a game of '${state.game}'.`);
            }
            this.gameover = state.gameover;
            this.winner = [...state.winner];
            this.variants = [...state.variants];
            this.stack = [...state.stack];
        }
        this.load();
    }

    public isMusterUp(): boolean {
        return this.variants.includes("muster-up");
    }

    public load(idx = -1): MusterGame {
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
        this.reserve = [...state.reserve] as [number, number];
        this.lastmove = state.lastmove;
        this.boardConfig = musterBoardConfig(this.variants);
        this.graph = musterGraph(this.boardConfig);
        return this;
    }

    private mustPlace(player: playerid = this.currplayer): boolean {
        if (this.isMusterUp()) {
            return false;
        }
        return musterHasLegalPlacement(this.board, this.reserve, this.boardConfig, this.graph, player);
    }

    public moves(player?: playerid): string[] {
        if (this.gameover) {
            return [];
        }
        if (player === undefined) {
            player = this.currplayer;
        }
        if (this.mustPlace(player)) {
            return musterPlacementCells(this.board, this.boardConfig, this.graph, player);
        }
        const out: string[] = [];
        for (const [cell, owner] of this.board) {
            if (owner !== player) {
                continue;
            }
            for (const to of musterMoveDestinations(this.board, this.boardConfig, this.graph, cell, this.isMusterUp())) {
                out.push(`${cell}-${to}`);
            }
        }
        return out.sort((a, b) => a.localeCompare(b));
    }

    public handleClick(move: string, row: number, col: number, piece?: string): IClickResult {
        try {
            const cell = this.graph.coords2algebraic(col, row);
            let newmove = move;
            if (this.mustPlace()) {
                if (move.length === 0) {
                    newmove = cell;
                } else if (move === cell) {
                    newmove = "";
                } else {
                    newmove = cell;
                }
            } else {
                if (move.length === 0) {
                    if (this.board.get(cell) === this.currplayer) {
                        newmove = cell;
                    } else {
                        newmove = "";
                    }
                } else if (!move.includes("-")) {
                    if (move === cell) {
                        newmove = "";
                    } else if (this.board.get(cell) === this.currplayer) {
                        newmove = cell;
                    } else {
                        newmove = `${move}-${cell}`;
                    }
                } else if (move.startsWith(`${cell}-`) || move.endsWith(`-${cell}`)) {
                    const parts = move.split("-");
                    newmove = parts[0] === cell ? "" : parts[0] ?? "";
                } else if (this.board.get(cell) === this.currplayer) {
                    newmove = cell;
                }
            }
            const result = this.validateMove(newmove) as IClickResult;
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

        if (this.gameover) {
            result.message = i18next.t("apgames:validation.muster.GAMEOVER");
            return result;
        }

        if (m.length === 0) {
            result.valid = true;
            result.complete = -1;
            result.canrender = true;
            if (this.isMusterUp()) {
                result.message = i18next.t("apgames:validation.muster.INITIAL_INSTRUCTIONS_MUSTER_UP");
            } else if (this.mustPlace()) {
                result.message = i18next.t("apgames:validation.muster.INITIAL_INSTRUCTIONS_PLACE");
            } else {
                result.message = i18next.t("apgames:validation.muster.INITIAL_INSTRUCTIONS_MOVE");
            }
            return result;
        }

        const legal = this.moves();

        if (!m.includes("-")) {
            if (this.mustPlace()) {
                if (!legal.includes(m)) {
                    if (
                        musterIsPlayable(this.boardConfig, this.graph, m)
                        && !this.board.has(m)
                        && musterFriendlyNeighbours(this.board, this.boardConfig, this.graph, m, this.currplayer).length > 0
                    ) {
                        result.message = i18next.t("apgames:validation.muster.PLACE_ADJACENT_TO_OWN");
                    } else if (this.board.has(m)) {
                        result.message = i18next.t("apgames:validation.muster.PLACE_REQUIRED_NO_MOVE");
                    } else {
                        result.message = i18next.t("apgames:validation.muster.NOT_PLACEMENT", { where: m });
                    }
                    return result;
                }
                result.valid = true;
                result.complete = 1;
                result.message = i18next.t("apgames:validation._general.VALID_MOVE");
                return result;
            }
            if (this.board.get(m) !== this.currplayer) {
                result.message = i18next.t("apgames:validation._general.UNCONTROLLED", { where: m });
                return result;
            }
            result.valid = true;
            result.complete = 0;
            result.canrender = true;
            result.message = i18next.t("apgames:validation.muster.PARTIAL_MOVE");
            return result;
        }

        if (this.mustPlace()) {
            result.message = i18next.t("apgames:validation.muster.MUST_PLACE");
            return result;
        }

        if (!legal.includes(m)) {
            result.message = i18next.t("apgames:validation.muster.NOT_MOVE");
            return result;
        }

        result.valid = true;
        result.complete = 1;
        result.message = i18next.t("apgames:validation._general.VALID_MOVE");
        return result;
    }

    public move(m: string, { trusted = false, partial = false } = {}): MusterGame {
        if (this.gameover) {
            throw new UserFacingError("MOVES_GAMEOVER", i18next.t("apgames:validation._general.MOVES_GAMEOVER"));
        }
        if (m.length === 0) {
            this.selected = undefined;
            this.dots = [];
            return this;
        }
        m = m.toLowerCase().replace(/\s+/g, "");
        this.results = [];

        if (!m.includes("-")) {
            if (partial && !this.mustPlace()) {
                this.selected = m;
                this.dots = musterMoveDestinations(
                    this.board,
                    this.boardConfig,
                    this.graph,
                    m,
                    this.isMusterUp(),
                );
                return this;
            }
        }

        if (!trusted) {
            const v = this.validateMove(m);
            if (!v.valid) {
                throw new UserFacingError("VALIDATION_GENERAL", v.message);
            }
            if (partial && v.complete !== 1) {
                if (!m.includes("-") && this.board.get(m) === this.currplayer) {
                    this.selected = m;
                    this.dots = musterMoveDestinations(
                        this.board,
                        this.boardConfig,
                        this.graph,
                        m,
                        this.isMusterUp(),
                    );
                }
                return this;
            }
        }

        if (!m.includes("-")) {
            if (this.reserve[this.currplayer - 1] <= 0) {
                throw new UserFacingError("VALIDATION_GENERAL", i18next.t("apgames:validation.muster.NO_RESERVE"));
            }
            this.board.set(m, this.currplayer);
            this.reserve[this.currplayer - 1] -= 1;
            this.results.push({ type: "place", where: m });
            this.lastmove = m;
        } else {
            const [from, to] = m.split("-");
            if (from === undefined || to === undefined) {
                throw new UserFacingError("VALIDATION_GENERAL", i18next.t("apgames:validation._general.INVALID_MOVE", { move: m }));
            }
            const steps = musterMoveDestinations(
                this.board,
                this.boardConfig,
                this.graph,
                from,
                false,
            );
            const how = steps.includes(to) ? "step" : "jump";
            this.board.delete(from);
            this.board.set(to, this.currplayer);
            this.results.push({
                type: "move",
                from,
                to,
                how,
            });
            this.lastmove = m;
        }

        this.selected = undefined;
        this.dots = [];
        this.currplayer = this.currplayer === 1 ? 2 : 1;
        this.checkEOG();
        this.saveState();
        return this;
    }

    protected checkEOG(): MusterGame {
        if (this.gameover) {
            return this;
        }
        const mover: playerid = this.currplayer === 1 ? 2 : 1;
        const opponent: playerid = this.currplayer;

        if (musterUnifyWin(this.board, this.reserve, this.boardConfig, this.graph, mover)) {
            this.gameover = true;
            this.winner = [mover];
            this.results.push({ type: "eog", reason: "unify" });
        } else if (musterOpponentTrapped(this.board, this.boardConfig, this.graph, opponent)) {
            this.gameover = true;
            this.winner = [mover];
            this.results.push({ type: "eog", reason: "trap" });
        } else {
            const repetitions = this.stateCount(
                new Map<string, unknown>([
                    ["board", this.board],
                    ["reserve", this.reserve],
                    ["currplayer", this.currplayer],
                ]),
            );
            if (repetitions >= 2) {
                this.gameover = true;
                this.winner = [1, 2];
                this.results.push({ type: "eog", reason: "repetition" });
            } else if (this.moves().length === 0) {
                throw new Error("Make Muster: no legal moves for active player (passing is not allowed).");
            }
        }

        if (this.gameover) {
            this.results.push({ type: "winners", players: [...this.winner] });
        }
        return this;
    }

    public state(): IMusterState {
        return {
            game: MusterGame.gameinfo.uid,
            numplayers: this.numplayers,
            variants: [...this.variants],
            gameover: this.gameover,
            winner: [...this.winner],
            stack: [...this.stack],
        };
    }

    public moveState(): IMoveState {
        return {
            _version: MusterGame.gameinfo.version,
            _results: [...this.results],
            _timestamp: new Date(),
            currplayer: this.currplayer,
            board: cloneState(this.board) as Map<string, playerid>,
            reserve: [...this.reserve] as [number, number],
            lastmove: this.lastmove,
        };
    }

    public sidebarScores(): IScores[] {
        return [
            {
                name: this.neutralAreaLabel("apgames:status.PIECESINHAND"),
                scores: [this.reserve[0], this.reserve[1]],
            },
        ];
    }

    private cellRowCol(cell: string): RowCol {
        const [col, row] = this.graph.algebraic2coords(cell);
        return { row, col };
    }

    public render(): APRenderRep {
        const rows = this.graph.listCells(true) as string[][];
        const pstr = rows
            .map(row =>
                row
                    .map(cell => {
                        const owner = this.board.get(cell);
                        return owner === 1 ? "A" : owner === 2 ? "B" : "-";
                    })
                    .join(","),
            )
            .join("\n");

        const blocked = [...this.boardConfig.blocked] as [RowCol, ...RowCol[]];

        const rep: APRenderRep = {
            renderer: "default",
            board: {
                style: "squares",
                width: this.boardConfig.width,
                height: this.boardConfig.height,
                blocked,
                rotate: 0,
            },
            legend: {
                A: { name: "piece", colour: 1, rotate: 0 },
                B: { name: "piece", colour: 2, rotate: 0 },
            },
            pieces: pstr,
        };

        const annotations: AnnotationBasic[] = [];
        for (const r of this.results) {
            if (r.type === "place" && r.where !== undefined) {
                annotations.push({ type: "enter", targets: [this.cellRowCol(r.where)] });
            }
            if (r.type === "move" && r.from !== undefined && r.to !== undefined) {
                annotations.push({ type: "move", targets: [this.cellRowCol(r.from), this.cellRowCol(r.to)] });
            }
        }
        if (this.selected !== undefined) {
            annotations.push({ type: "enter", targets: [this.cellRowCol(this.selected)] });
        }
        if (this.dots.length > 0) {
            annotations.push({
                type: "dots",
                targets: this.dots.map(c => this.cellRowCol(c)) as [RowCol, ...RowCol[]],
            });
        }
        if (annotations.length > 0) {
            rep.annotations = annotations;
        }
        return rep;
    }

    public collectChatLogLine(lines: ChatLogLine[], r: APMoveResult, ctx: ChatLogCollectContext): boolean {
        if (r.type === "place" && r.where !== undefined) {
            this.pushSeatChatLine(lines, ctx.defaultSeat, "apresults:muster.PLACE.default", { where: r.where });
            return true;
        }
        if (r.type === "move" && r.from !== undefined && r.to !== undefined) {
            if (r.how === "jump") {
                this.pushSeatChatLine(lines, ctx.defaultSeat, "apresults:muster.MOVE.jump", {
                    from: r.from,
                    to: r.to,
                });
            } else {
                this.pushSeatChatLine(lines, ctx.defaultSeat, "apresults:_general.MOVE.nowhat", {
                    from: r.from,
                    to: r.to,
                });
            }
            return true;
        }
        if (r.type === "eog" && r.reason === "unify") {
            this.pushNeutralChatLine(lines, "apresults:muster.EOG.unify", {
                player: this.resolveChatPlayerName(this.winner[0] ?? ctx.currplayer, ctx.players),
            });
            return true;
        }
        if (r.type === "eog" && r.reason === "trap") {
            this.pushNeutralChatLine(lines, "apresults:muster.EOG.trap", {
                player: this.resolveChatPlayerName(this.winner[0] ?? ctx.currplayer, ctx.players),
            });
            return true;
        }
        if (r.type === "eog" && r.reason === "repetition") {
            this.pushNeutralChatLine(lines, "apresults:_general.EOG.repetition", { count: 1 });
            return true;
        }
        return super.collectChatLogLine(lines, r, ctx);
    }

    public clone(): MusterGame {
        return new MusterGame(this.serialize());
    }
}
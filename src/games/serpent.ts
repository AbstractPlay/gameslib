import {
    GameBase,
    IAPGameState,
    IClickResult,
    IIndividualState,
    IValidationResult,
    type ChatLogCollectContext,
    type ChatLogLine,
} from "./_base.js";
import type { APGamesInformation } from "../schemas/gameinfo.js";
import type { APMoveResult } from "../schemas/moveresults.js";
import { cloneState, reviver, UserFacingError } from "../common/index.js";
import type { HexTriGraph } from "../common/graphs/hextri.js";
import i18next from "i18next";
import { hexSide, makeGraph, type playerid } from "./serpent/layout.js";
import { parseWire } from "./serpent/notation.js";
import {
    allLegalMoves,
    applyTailDrag,
    boardSuperkoKey,
    canonicalTail,
    committedPlacementAt,
    committedSlideWire,
    groupsWithHeadPreference,
    isLegalPlacement,
    legalCommittedNewHeads,
    onlyPlacedStoneRemoved,
    opponentBoardKeysAfterTheirTurn,
    pickRandomLegalMove,
    simulatePlace,
    simulateSlide,
} from "./serpent/moves.js";
import { resolveRemovals } from "./serpent/resolve.js";
import { survivalPathMarkersForGroup } from "./serpent/survival.js";
import type { Board } from "./serpent/types.js";
import { buildSerpentRender } from "./serpent/render.js";
import type { IRenderOpts } from "./_base.js";

export const gameApgamesEn = {
    validation: {
        INITIAL_INSTRUCTIONS:
            "Place a stone away from your own groups, or click your serpent and then a highlighted cell to move.",
        INITIAL_PLACE: "Place on an empty cell that is not adjacent to any of your stones.",
        INITIAL_MOVE: "Click one of your serpents or eggs, then choose a destination.",
        PARTIAL_MOVE: "Select a highlighted destination, or click a different serpent to move instead.",
        NOT_YOURS: "{{where}} is not one of your pieces.",
        NO_DESTINATIONS: "That serpent has no legal move.",
        ILLEGAL_PLACE: "You may not place at {{where}}.",
        NO_PLACE_AFTER_CAPTURE:
            "You may no longer place after making the first capture. Move one of your serpents instead.",
        ILLEGAL_MOVE: "That move is not legal.",
        MUST_PLACE_OR_MOVE: "You must place or move when able.",
        SUPERKO: "You may not repeat a board position from one of your earlier turns.",
        SUICIDE_PLACE: "That placement would leave only your new stone removed.",
        GAMEOVER: "The game is already over.",
    },
    variants: {
        "hex-4": { name: "Hex size 4", group: "board" },
        "#board": { name: "Hex size 5", group: "board" },
        "hex-6": { name: "Hex size 6", group: "board" },
    },
    displays: {
        "hide-survival-paths": {
            name: "Hide survival paths",
            description: "Show move destinations only, without survival-path line markers.",
        },
    },
};

export const gameApresultsEn = {
    PLACE: {
        default: "{{player}} placed at {{where}}.",
    },
    EOG: {
        annihilate: "All opposing serpents were removed.",
    },
};

interface IMoveState extends IIndividualState {
    currplayer: playerid;
    board: Board;
    canPlace: [boolean, boolean];
    splitSeat: [boolean, boolean];
    lastmove?: string;
    /** Cached for superko; optional on older saves. */
    _superkoKey?: string;
}

export interface ISerpentState extends IAPGameState {
    winner: playerid[];
    stack: Array<IMoveState>;
}

export class SerpentGame extends GameBase {
    public static readonly gameinfo: APGamesInformation = {
        name: "Serpent",
        uid: "serpent",
        playercounts: [2],
        version: "20261229",
        dateAdded: "2026-12-29",
        description:
            "Drawless annihilation on a hexagonal board: place isolated stones or slide serpents along survival paths to capture dead enemy groups.",
        notes:
            "Serpent groups are linear chains (or single eggs). After each move, dead groups are removed. Once you capture enemy stones you may no longer place; your opponent may still place until they capture.",
        urls: [
            "https://boardgamegeek.com/boardgame/446586/serpent",
            "https://serpentboardgame.netlify.app/",
        ],
        bggid: "446586",
        people: [
            {
                type: "designer",
                name: "Serpent designer",
                urls: ["https://boardgamegeek.com/boardgame/446586/serpent"],
            },
            {
                type: "coder",
                name: "Aaron Dalton (Perlkönig)",
                urls: [],
                apid: "124dd3ce-b309-4d14-9c8e-856e56241dfe",
            },
        ],
        variants: [
            { uid: "hex-4", group: "board" },
            { uid: "#board", default: true },
            { uid: "hex-6", group: "board" },
        ],
        displays: [{ uid: "hide-survival-paths" }],
        categories: [
            "goal>annihilate",
            "mechanic>place",
            "mechanic>move",
            "mechanic>capture",
            "board>shape>hex",
            "board>connect>hex",
            "components>simple>1per",
        ],
        flags: ["experimental", "automove"],
    };

    public numplayers = 2;
    public currplayer: playerid = 1;
    public board!: Board;
    public canPlace: [boolean, boolean] = [true, true];
    public splitSeat: [boolean, boolean] = [false, false];
    public graph!: HexTriGraph;
    public gameover = false;
    public winner: playerid[] = [];
    public variants: string[] = [];
    public stack!: Array<IMoveState>;
    public results: Array<APMoveResult> = [];

    private side = 5;
    private newHeadDots: string[] = [];
    private survivalMarkerLines: string[][] = [];
    private superkoForbiddenCache?: { stackLen: number; player: playerid; forbidden: Set<string> };
    private legalMovesCache?: { key: string; moves: string[] };

    constructor(state?: ISerpentState | string, variants?: string[]) {
        super();
        if (state === undefined) {
            if (variants !== undefined) {
                this.variants = [...variants];
            }
            const fresh: IMoveState = {
                _version: SerpentGame.gameinfo.version,
                _results: [],
                _timestamp: new Date(),
                currplayer: 1,
                board: new Map(),
                canPlace: [true, true],
                splitSeat: [false, false],
            };
            this.stack = [fresh];
        } else {
            if (typeof state === "string") {
                state = JSON.parse(state, reviver) as ISerpentState;
            }
            if (state.game !== SerpentGame.gameinfo.uid) {
                throw new Error(`The Serpent engine cannot process a game of '${state.game}'.`);
            }
            this.gameover = state.gameover;
            this.winner = [...state.winner];
            this.variants = state.variants;
            this.stack = [...state.stack];
        }
        this.side = hexSide(this.variants);
        this.graph = makeGraph(this.side);
        this.load();
    }

    private clearUi(): void {
        this.newHeadDots = [];
        this.survivalMarkerLines = [];
    }

    private superkoForbiddenFor(player: playerid): Set<string> {
        const cached = this.superkoForbiddenCache;
        if (cached !== undefined && cached.stackLen === this.stack.length && cached.player === player) {
            return cached.forbidden;
        }
        const forbidden = opponentBoardKeysAfterTheirTurn(player, this.stack);
        this.superkoForbiddenCache = { stackLen: this.stack.length, player, forbidden };
        return forbidden;
    }

    private legalMovesCacheKey(player: playerid): string {
        return [
            this.stack.length,
            player,
            boardSuperkoKey(this.board),
            this.canPlace[0],
            this.canPlace[1],
            this.splitSeat[0],
            this.splitSeat[1],
        ].join("\0");
    }

    private invalidateMoveGenCaches(): void {
        this.superkoForbiddenCache = undefined;
        this.legalMovesCache = undefined;
    }

    protected override saveState(): void {
        this.invalidateMoveGenCaches();
        super.saveState();
    }

    private updateSplitFlags(): void {
        for (const player of [1, 2] as playerid[]) {
            const groups = groupsWithHeadPreference(this.board, this.graph, player, this.splitSeat);
            if (groups.length > 1) {
                this.splitSeat[player - 1] = true;
            }
        }
    }

    /** Restore partial-slide highlights when a committed wire is illegal but `tail-` is still active. */
    private trySyncPartialSlideUi(tail: string): boolean {
        const groups = groupsWithHeadPreference(this.board, this.graph, this.currplayer, this.splitSeat);
        const g = groups.find(x => x.tail === tail);
        if (g === undefined || g.player !== this.currplayer) {
            return false;
        }
        const dests = legalCommittedNewHeads(
            this.board,
            this.graph,
            this.currplayer,
            tail,
            this.splitSeat,
            this.stack,
        );
        if (dests.length === 0) {
            return false;
        }
        this.syncUiFromWire(`${tail}-`);
        return true;
    }

    private syncUiFromWire(m: string): void {
        this.clearUi();
        const p = parseWire(m);
        if (p.kind !== "slide_partial_from") {
            return;
        }
        const player = this.currplayer;
        const groups = groupsWithHeadPreference(this.board, this.graph, player, this.splitSeat);
        const g = groups.find(x => x.tail === p.tail);
        if (g === undefined) {
            return;
        }
        this.newHeadDots = legalCommittedNewHeads(
            this.board,
            this.graph,
            player,
            p.tail,
            this.splitSeat,
            this.stack,
        );
        this.survivalMarkerLines = survivalPathMarkersForGroup(
            this.board,
            this.graph,
            player,
            g.head,
            g.cells,
            groups,
        );
    }

    public load(idx = -1): SerpentGame {
        if (idx < 0) {
            idx += this.stack.length;
        }
        if (idx < 0 || idx >= this.stack.length) {
            throw new Error("Could not load the requested state from the stack.");
        }
        const state = this.stack[idx]!;
        this.currplayer = state.currplayer;
        this.board = new Map(state.board);
        this.canPlace = [...state.canPlace] as [boolean, boolean];
        this.splitSeat = [...state.splitSeat] as [boolean, boolean];
        this.results = [...state._results];
        this.lastmove = state.lastmove;
        this.invalidateMoveGenCaches();
        this.clearUi();
        return this;
    }

    public moves(player?: playerid): string[] {
        if (this.gameover) {
            return [];
        }
        const p = player ?? this.currplayer;
        const key = this.legalMovesCacheKey(p);
        const cached = this.legalMovesCache;
        if (cached !== undefined && cached.key === key) {
            return cached.moves;
        }
        const list = allLegalMoves(this.board, this.graph, p, this.canPlace, this.splitSeat, this.stack, {
            sorted: true,
            forbidden: this.superkoForbiddenFor(p),
        });
        this.legalMovesCache = { key, moves: list };
        return list;
    }

    public randomMove(): string {
        return pickRandomLegalMove(
            this.board,
            this.graph,
            this.currplayer,
            this.canPlace,
            this.splitSeat,
            this.stack,
        );
    }

    /** Complete `tail-` to the sole legal committed slide for that group (egg or chain), if any. */
    private autocompleteSlideSelection(partial: string): string {
        const m = partial.toLowerCase().replace(/\s+/g, "");
        const fromPartial = /^([a-z]+\d+)-$/.exec(m);
        if (fromPartial === null) {
            return partial;
        }
        const tail = fromPartial[1]!;
        const prefix = `${tail}-`;
        const matches = this.moves().filter(
            wire => wire.startsWith(prefix) && wire.length > prefix.length,
        );
        if (matches.length === 1) {
            return matches[0]!;
        }
        return partial;
    }

    public handleClick(move: string, row: number, col: number): IClickResult {
        try {
            const cell = this.graph.coords2algebraic(col, row);
            let newmove = move.toLowerCase().replace(/\s+/g, "");
            const player = this.currplayer;
            let parsed;
            try {
                parsed = newmove.length > 0 ? parseWire(newmove) : { kind: "empty" as const };
            } catch {
                parsed = { kind: "empty" as const };
            }

            if (parsed.kind === "empty" || parsed.kind === "placement") {
                if (!this.board.has(cell)) {
                    newmove = cell;
                } else if (this.board.get(cell) === player) {
                    const groups = groupsWithHeadPreference(this.board, this.graph, player, this.splitSeat);
                    const tail = canonicalTail(groups, cell);
                    if (tail !== undefined) {
                        newmove = `${tail}-`;
                    }
                }
            } else if (parsed.kind === "slide_partial_from") {
                if (this.board.get(cell) === player) {
                    const groups = groupsWithHeadPreference(this.board, this.graph, player, this.splitSeat);
                    const tail = canonicalTail(groups, cell);
                    if (tail !== undefined) {
                        newmove = `${tail}-`;
                    }
                } else if (!this.board.has(cell)) {
                    newmove = `${parsed.tail}-${cell}`;
                }
            }

            if (/^[a-z]+\d+-$/.test(newmove)) {
                newmove = this.autocompleteSlideSelection(newmove);
            }

            const result = this.validateMove(newmove) as IClickResult;
            if (result.valid) {
                result.move = newmove;
            } else {
                result.move = move;
                if (move.length > 0) {
                    try {
                        const priorWire = parseWire(move);
                        if (priorWire.kind === "slide_partial_from") {
                            const prior = this.validateMove(move);
                            if (prior.valid && prior.canrender) {
                                result.canrender = true;
                                result.complete = prior.complete;
                            } else if (this.newHeadDots.length > 0) {
                                result.canrender = true;
                                result.complete = -1;
                            }
                        }
                    } catch {
                        // keep invalid click result
                    }
                }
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
            result.message = i18next.t("apgames:validation.serpent.GAMEOVER");
            return result;
        }
        m = m.toLowerCase().replace(/\s+/g, "");

        if (m.length === 0) {
            this.clearUi();
            result.valid = true;
            result.complete = -1;
            result.canrender = true;
            const legal = this.moves();
            const canPlace = this.canPlace[this.currplayer - 1]!;
            const hasSlide = legal.some(wire => wire.includes("-"));
            if (legal.length === 0) {
                result.message = i18next.t("apgames:validation.serpent.MUST_PLACE_OR_MOVE");
            } else if (!canPlace && hasSlide) {
                result.message = i18next.t("apgames:validation.serpent.INITIAL_MOVE");
            } else if (canPlace && !legal.some(wire => !wire.includes("-"))) {
                result.message = i18next.t("apgames:validation.serpent.INITIAL_PLACE");
            } else {
                result.message = i18next.t("apgames:validation.serpent.INITIAL_INSTRUCTIONS");
            }
            return result;
        }

        let parsed;
        try {
            parsed = parseWire(m);
        } catch {
            this.clearUi();
            result.message = i18next.t("apgames:validation._general.INVALID_MOVE", { move: m });
            return result;
        }

        if (parsed.kind === "slide_partial_from") {
            const groups = groupsWithHeadPreference(this.board, this.graph, this.currplayer, this.splitSeat);
            const g = groups.find(x => x.tail === parsed.tail);
            if (g === undefined || g.player !== this.currplayer) {
                this.clearUi();
                result.message = i18next.t("apgames:validation.serpent.NOT_YOURS", { where: parsed.tail });
                return result;
            }
            const dests = legalCommittedNewHeads(
                this.board,
                this.graph,
                this.currplayer,
                parsed.tail,
                this.splitSeat,
                this.stack,
            );
            if (dests.length === 0) {
                this.clearUi();
                result.message = i18next.t("apgames:validation.serpent.NO_DESTINATIONS");
                return result;
            }
            result.valid = true;
            result.complete = -1;
            result.canrender = true;
            result.message = i18next.t("apgames:validation.serpent.PARTIAL_MOVE");
            if (dests.length === 1) {
                result.autocomplete = `${parsed.tail}-${dests[0]!}`;
            }
            this.syncUiFromWire(m);
            return result;
        }

        const player = this.currplayer;
        const forbidden = this.superkoForbiddenFor(player);
        const moveOpts = { forbidden };
        if (parsed.kind === "placement") {
            const cell = parsed.cell;
            if (!this.canPlace[player - 1]) {
                this.clearUi();
                result.message = i18next.t("apgames:validation.serpent.NO_PLACE_AFTER_CAPTURE");
                return result;
            }
            if (
                committedPlacementAt(
                    this.board,
                    this.graph,
                    player,
                    this.canPlace,
                    this.splitSeat,
                    this.stack,
                    cell,
                    moveOpts,
                ) === undefined
            ) {
                this.clearUi();
                if (isLegalPlacement(this.board, this.graph, player, cell)) {
                    const sim = simulatePlace(this.board, this.graph, player, cell, this.splitSeat);
                    if (onlyPlacedStoneRemoved(this.board, sim.board, cell)) {
                        result.message = i18next.t("apgames:validation.serpent.SUICIDE_PLACE");
                        return result;
                    }
                    if (forbidden.has(boardSuperkoKey(sim.board))) {
                        result.message = i18next.t("apgames:validation.serpent.SUPERKO");
                        return result;
                    }
                }
                result.message = i18next.t("apgames:validation.serpent.ILLEGAL_PLACE", { where: cell });
                return result;
            }
        } else if (parsed.kind === "slide") {
            if (
                committedSlideWire(
                    this.board,
                    this.graph,
                    player,
                    this.splitSeat,
                    this.stack,
                    parsed.tail,
                    parsed.newHead,
                    moveOpts,
                ) === undefined
            ) {
                const keptPartial = this.trySyncPartialSlideUi(parsed.tail);
                if (!keptPartial) {
                    this.clearUi();
                } else {
                    result.canrender = true;
                    result.complete = -1;
                }
                const sim = simulateSlide(
                    this.board,
                    this.graph,
                    this.currplayer,
                    parsed.tail,
                    parsed.newHead,
                    this.splitSeat,
                );
                if (sim !== undefined && forbidden.has(boardSuperkoKey(sim.board))) {
                    result.message = i18next.t("apgames:validation.serpent.SUPERKO");
                    return result;
                }
                result.message = i18next.t("apgames:validation.serpent.ILLEGAL_MOVE");
                return result;
            }
        } else {
            this.clearUi();
            result.message = i18next.t("apgames:validation._general.INVALID_MOVE", { move: m });
            return result;
        }

        this.clearUi();
        result.valid = true;
        result.complete = 1;
        result.canrender = true;
        result.message = i18next.t("apgames:validation._general.VALID_MOVE");
        return result;
    }

    public move(m: string, { trusted = false, partial = false } = {}): SerpentGame {
        if (this.gameover) {
            throw new UserFacingError("MOVES_GAMEOVER", i18next.t("apgames:validation._general.MOVES_GAMEOVER"));
        }
        m = m.toLowerCase().replace(/\s+/g, "");
        if (m.length === 0) {
            if (partial) {
                this.clearUi();
            }
            return this;
        }

        const validation = this.validateMove(m);
        if (!validation.valid) {
            throw new UserFacingError("VALIDATION_GENERAL", validation.message);
        }
        if (!partial && validation.complete !== 1) {
            throw new UserFacingError("VALIDATION_GENERAL", validation.message);
        }
        if (partial && validation.complete === -1) {
            this.syncUiFromWire(m);
            return this;
        }

        this.results = [];
        const player = this.currplayer;
        const parsed = parseWire(m);
        let trial: Board;
        let removedEnemy: string[] = [];

        if (parsed.kind === "placement") {
            if (trusted) {
                const sim = simulatePlace(this.board, this.graph, player, parsed.cell, this.splitSeat);
                if (onlyPlacedStoneRemoved(this.board, sim.board, parsed.cell)) {
                    throw new UserFacingError(
                        "VALIDATION_GENERAL",
                        i18next.t("apgames:validation.serpent.SUICIDE_PLACE"),
                    );
                }
            }
            trial = new Map(this.board);
            trial.set(parsed.cell, player);
            this.results.push({ type: "place", where: parsed.cell });
            const resolved = resolveRemovals(trial, this.graph, player, this.splitSeat);
            trial = resolved.board;
            removedEnemy = resolved.removedEnemy;
            this.lastmove = parsed.cell;
            if (resolved.removedEnemy.length > 0) {
                this.results.push({
                    type: "capture",
                    where: resolved.removedEnemy.join(","),
                    count: resolved.removedEnemy.length,
                });
            }
            if (resolved.removedFriendly.length > 0) {
                this.results.push({
                    type: "capture",
                    where: resolved.removedFriendly.join(","),
                    count: resolved.removedFriendly.length,
                });
            }
        } else if (parsed.kind === "slide") {
            const groups = groupsWithHeadPreference(this.board, this.graph, player, this.splitSeat);
            const g = groups.find(x => x.tail === parsed.tail);
            if (g === undefined) {
                throw new UserFacingError("VALIDATION_GENERAL", i18next.t("apgames:validation.serpent.ILLEGAL_MOVE"));
            }
            trial = applyTailDrag(this.board, g, parsed.newHead, player);
            this.lastmove = `${parsed.tail}-${parsed.newHead}`;
            this.results.push({ type: "move", from: parsed.tail, to: parsed.newHead });
            const resolved = resolveRemovals(trial, this.graph, player, this.splitSeat);
            trial = resolved.board;
            removedEnemy = resolved.removedEnemy;
            if (resolved.removedEnemy.length > 0) {
                this.results.push({
                    type: "capture",
                    where: resolved.removedEnemy.join(","),
                    count: resolved.removedEnemy.length,
                });
            }
            if (resolved.removedFriendly.length > 0) {
                this.results.push({
                    type: "capture",
                    where: resolved.removedFriendly.join(","),
                    count: resolved.removedFriendly.length,
                });
            }
        } else {
            return this;
        }

        this.board = trial;
        if (removedEnemy.length > 0) {
            this.canPlace[player - 1] = false;
        }
        this.updateSplitFlags();

        this.currplayer = player === 1 ? 2 : 1;
        this.clearUi();
        this.checkEOG();
        this.saveState();
        return this;
    }

    /** True if `seat` currently has stones or any saved position in the stack did. */
    private seatEverHadStones(seat: playerid): boolean {
        if ([...this.board.values()].some(o => o === seat)) {
            return true;
        }
        return this.stack.some(s => [...s.board.values()].some(o => o === seat));
    }

    protected checkEOG(): SerpentGame {
        if (this.gameover) {
            return this;
        }
        for (const seat of [1, 2] as playerid[]) {
            const onBoard = [...this.board.values()].filter(o => o === seat).length;
            if (onBoard > 0) {
                continue;
            }
            if (!this.seatEverHadStones(seat)) {
                continue;
            }
            const winner = (3 - seat) as playerid;
            this.gameover = true;
            this.winner = [winner];
            this.results.push({ type: "eog", reason: "annihilate" });
            this.results.push({ type: "winners", players: [winner] });
            break;
        }
        return this;
    }

    public moveState(): IMoveState {
        const board = cloneState(this.board) as Board;
        return {
            _version: SerpentGame.gameinfo.version,
            _results: [...this.results],
            _timestamp: new Date(),
            currplayer: this.currplayer,
            board,
            canPlace: [...this.canPlace] as [boolean, boolean],
            splitSeat: [...this.splitSeat] as [boolean, boolean],
            lastmove: this.lastmove,
            _superkoKey: boardSuperkoKey(board),
        };
    }

    public state(): ISerpentState {
        return {
            game: SerpentGame.gameinfo.uid,
            numplayers: this.numplayers,
            variants: [...this.variants],
            gameover: this.gameover,
            winner: [...this.winner],
            stack: [...this.stack],
        };
    }

    public render(opts: IRenderOpts = {}): import("@abstractplay/renderer/build/schemas/schema").APRenderRep {
        const groups = groupsWithHeadPreference(this.board, this.graph, undefined, this.splitSeat);
        return buildSerpentRender(
            this.graph,
            groups,
            {
                newHeadDots: this.newHeadDots,
                survivalMarkerLines: this.survivalMarkerLines,
                side: this.side,
            },
            this.results,
            opts,
            (o, uid) => this.hasDisplay(o, uid),
        );
    }

    public collectChatLogLine(lines: ChatLogLine[], r: APMoveResult, ctx: ChatLogCollectContext): boolean {
        if (r.type === "place" && r.where !== undefined) {
            this.pushSeatChatLine(lines, ctx.defaultSeat, "apresults:serpent.PLACE.default", {
                player: this.resolveChatPlayerName(ctx.defaultSeat, ctx.players),
                where: r.where,
            });
            return true;
        }
        if (r.type === "move" && r.from !== undefined && r.to !== undefined) {
            this.pushSeatChatLine(lines, ctx.defaultSeat, "apresults:_general.MOVE.nowhat", {
                player: this.resolveChatPlayerName(ctx.defaultSeat, ctx.players),
                from: r.from,
                to: r.to,
            });
            return true;
        }
        if (r.type === "eog" && r.reason === "annihilate") {
            this.pushNeutralChatLine(lines, "apresults:serpent.EOG.annihilate");
            return true;
        }
        return false;
    }

    public clone(): SerpentGame {
        return new SerpentGame(this.serialize());
    }
}
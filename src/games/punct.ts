import {
    GameBase,
    IAPGameState,
    IClickResult,
    IIndividualState,
    IRenderOpts,
    IValidationResult,
    chatPlayerToken,
    type ChatLogCollectContext,
    type ChatLogLine,
} from "./_base.js";
import type { APGamesInformation } from "../schemas/gameinfo.js";
import type { APRenderRep } from "@abstractplay/renderer/build/schemas/schema";
import type { PolymatrixHex } from "../common/polymatrixHexTypes.js";
import type { APMoveResult } from "../schemas/moveresults.js";
import { reviver, UserFacingError } from "../common/index.js";
import i18next from "i18next";
import { PunctGraph } from "./punct/graph.js";
import { connectionWinner } from "./punct/connection.js";
import {
    centrePlacementAllowed,
    legalBoardMoveOrients,
    orientFromCells,
    planStackPlacement,
    punctOnLine,
    dotsPlayable,
    vacatedFootprintForBoardSlide,
    type StackPlacementOptions,
} from "./punct/moveLegality.js";
import {
    formatFromPiece,
    formatMoveSelectPartial,
    formatMoveSelectPending,
    formatStagingMove,
    parseBoardPieceGlyph,
    parseMoveSelectPartial,
    parsePunctMove,
    parseStagingMove,
    type ParsedMove,
} from "./punct/notation.js";
import {
    distinctOrients,
    initialStash,
    matrixForRender,
    normalizeOrient,
    parseStashLegendKey,
    pieceDots,
    PIECE_TEMPLATES,
    stepOrient,
    stepOrientAmongLegal,
} from "./punct/pieces.js";
import { StackModel } from "./punct/stacks.js";
import { compactStackDot, normalizeStackDot } from "./punct/stackDot.js";
import type { PieceCode, PlacedPiece, StackDot, playerid } from "./punct/types.js";
import {
    PUNCT_CENTER_ZONE_HIGHLIGHT_DEFAULT,
} from "./punct/colours.js";
import { GIPF_P1, GIPF_P2 } from "./gipf/types.js";
import { buildPunctRender } from "./punct/render.js";

export const gameApgamesEn = {
    validation: {
        LABEL_SELECTED: "Selected piece",
        INITIAL_INSTRUCTIONS:
            "Place a piece from your stash, or select one of your pieces on the board to move.",
        SELECT_STASH: "Select a piece from your stash, then rotate it if needed and click where its PÜNCT should go.",
        SELECT_DEST: "Click a destination for the PÜNCT along a straight line.",
        CENTER_FORBIDDEN: "New pieces may not be placed in the central zone.",
        CENTER_FIRST_WHITE: "White may not place the first piece in the central zone.",
        NOT_PLAYABLE: "{{where}} is not on the board.",
        NOT_YOURS: "That piece is not yours.",
        PINNED: "That piece is pinned and cannot move.",
        BAD_LINE: "The PÜNCT must move in a straight line.",
        BAD_ORIENT: "That orientation is not valid for the piece.",
        NO_STASH: "You do not have that piece in your stash.",
        BAD_PLACE: "That placement is not legal.",
        BAD_STACK: "That stack placement is not legal.",
    },
    variants: {
        "#rules": {
            name: "Standard rules",
            description: "New pieces may not enter the central zone. Tie-break by central control if no connection.",
        },
        basic: {
            name: "Basic rules",
            description: "Only White's first placement avoids the center. Draw if no connection when pieces run out.",
        },
    },
    displays: {
        "#projection": {
            name: "Isometric view",
        },
        flat: {
            name: "Overhead view",
            description: "Top-down view showing the uppermost dot on each cell.",
        },
    },
};

export const gameApresultsEn = {
    PLACE: {
        default: "{{player}} placed {{what}} at {{where}}.",
    },
    MOVE: {
        default: "{{player}} moved {{what}}.",
    },
    EOG: {
        connect: "{{player}} connected two opposite sides.",
        center: "{{player}} wins by controlling more of the central zone.",
        draw: "The game is a draw.",
    },
};

type Phase = "idle" | "stash" | "move-select" | "move-punct";

interface IMoveState extends IIndividualState {
    currplayer: playerid;
    stashes: [PieceCode[], PieceCode[]];
    onBoard: PlacedPiece[];
    lastmove?: string;
    phase: Phase;
    selectedCode?: PieceCode;
    selectedOrient: number;
    movePieceId?: string;
    /** PÜNCT cell before an in-progress board slide (preview may already show the destination). */
    moveFromPunct?: string;
    firstPlaced: boolean;
    /** Serialized dot columns (cell → stack). */
    columns?: Array<[string, StackDot[]]>;
}

export interface IPunctState extends IAPGameState {
    winner: playerid[];
    stack: Array<IMoveState>;
}

let nextPieceId = 1;

function newPieceId(): string {
    return `p${nextPieceId++}`;
}

/** Module counter is not in saved state; bump it past every id on the loaded board. */
function syncNextPieceIdFromBoard(onBoard: PlacedPiece[]): void {
    let max = 0;
    for (const p of onBoard) {
        const m = /^p(\d+)$/.exec(p.id);
        if (m !== null) {
            max = Math.max(max, Number.parseInt(m[1]!, 10));
        }
    }
    nextPieceId = max + 1;
}

export class PunctGame extends GameBase {
    public static readonly gameinfo: APGamesInformation = {
        name: "PÜNCT",
        uid: "punct",
        playercounts: [2],
        version: "20261124",
        dateAdded: "2026-11-24",
        description:
            "Connect opposite sides of the board with a chain of your dots. Three-hex pieces slide, rotate, and stack to cut connections and pin the opponent.",
        urls: [
            "https://www.gipf.com/punct/rules/rules.html",
            "https://boardgamegeek.com/boardgame/19764/punct",
        ],
        bggid: "19764",
        people: [
            { type: "designer", name: "Kris Burm", urls: ["https://www.gipf.com/"] },
            {
                type: "coder",
                name: "Aaron Dalton (Perlkönig)",
                urls: [],
                apid: "124dd3ce-b309-4d14-9c8e-856e56241dfe",
            },
        ],
        variants: [{ uid: "basic", group: "rules" }, { uid: "#rules" }],
        displays: [{ uid: "flat", group: "projection" }],
        customizations: [
            { num: 1, default: GIPF_P1, explanation: "Player 1 piece fill" },
            { num: 2, default: GIPF_P2, explanation: "Player 2 piece fill" },
            { num: 4, default: PUNCT_CENTER_ZONE_HIGHLIGHT_DEFAULT, explanation: "Central zone highlight" },
        ],
        categories: [
            "family>gipf",
            "goal>connect",
            "mechanic>place",
            "mechanic>move",
            "board>shape>hex",
            "board>connect>hex",
            "board>3d",
            "components>poly",
        ],
        flags: [
            "experimental",
        ],
    };

    public readonly graph = new PunctGraph();
    public readonly stacks = new StackModel();

    public numplayers = 2;
    public currplayer: playerid = 1;
    public stashes!: [PieceCode[], PieceCode[]];
    public onBoard!: PlacedPiece[];
    public gameover = false;
    public winner: playerid[] = [];
    public variants: string[] = [];
    public stack!: Array<IMoveState>;
    public results: Array<APMoveResult> = [];
    public phase: Phase = "idle";
    public selectedCode?: PieceCode;
    public selectedOrient = 0;
    public movePieceId?: string;
    public moveFromPunct?: string;
    /** Orient at {@link moveFromPunct} when a slide preview has moved the piece on the board (not serialized). */
    private moveFromOrient?: number;
    /** Destination PÜNCT while a board move is staged (not serialized). */
    private moveToPunct?: string;
    public firstPlaced = false;
    /** Scroll-bar slice; ephemeral (see {@link IClickResult.opts}), not serialized. */
    private hideLayer: number | undefined;
    public selectedMatrix?: PolymatrixHex;
    /** Cached {@link moves} list; playground calls `moves()` frequently after each ply. */
    private _legalMovesCache?: string[];

    constructor(state?: IPunctState | string, variants?: string[]) {
        super();
        if (state === undefined) {
            this.variants = variants === undefined ? [] : [...variants];
            const stash = initialStash();
            const fresh: IMoveState = {
                _version: PunctGame.gameinfo.version,
                _results: [],
                _timestamp: new Date(),
                currplayer: 1,
                stashes: [[...stash], [...stash]],
                onBoard: [],
                phase: "idle",
                selectedOrient: 0,
                firstPlaced: false,
            };
            this.stack = [fresh];
        } else {
            if (typeof state === "string") {
                state = JSON.parse(state, reviver) as IPunctState;
            }
            if (state.game !== PunctGame.gameinfo.uid) {
                throw new Error(`The PÜNCT engine cannot process a game of '${state.game}'.`);
            }
            this.gameover = state.gameover;
            this.winner = [...state.winner];
            this.variants = state.variants;
            this.stack = [...state.stack];
        }
        this.load();
    }

    private get standardRules(): boolean {
        return !this.variants.includes("basic");
    }

    public load(idx = -1): PunctGame {
        if (idx < 0) {
            idx += this.stack.length;
        }
        const state = this.stack[idx];
        if (state === undefined) {
            throw new Error("Could not load the requested state from the stack.");
        }
        this.currplayer = state.currplayer;
        this.stashes = [state.stashes[0].slice(), state.stashes[1].slice()] as [PieceCode[], PieceCode[]];
        this.onBoard = state.onBoard.map((p) => ({ ...p }));
        syncNextPieceIdFromBoard(this.onBoard);
        this.lastmove = state.lastmove;
        this.phase = state.phase;
        this.selectedCode = state.selectedCode;
        this.selectedOrient = state.selectedOrient;
        this.movePieceId = state.movePieceId;
        this.moveFromPunct = state.moveFromPunct;
        this.firstPlaced = state.firstPlaced;
        if (state.columns !== undefined) {
            this.stacks.clear();
            for (const p of this.onBoard) {
                this.stacks.pieces.set(p.id, p);
            }
            for (const [cell, col] of state.columns) {
                this.stacks.columns.set(
                    cell,
                    col.map((d) => normalizeStackDot(d as StackDot)),
                );
            }
        } else {
            this.refreshStacks();
        }
        this.syncSelectedMatrix();
        this.invalidateLegalMovesCache();
        return this;
    }

    private invalidateLegalMovesCache(): void {
        this._legalMovesCache = undefined;
    }

    private refreshStacks(): void {
        this.stacks.loadPieces(this.graph, this.onBoard);
    }

    private syncSelectedMatrix(): void {
        if (this.selectedCode === undefined) {
            this.selectedMatrix = undefined;
            return;
        }
        if (this.phase === "move-select" && this.movePieceId !== undefined) {
            const legal = this.legalOrientationsForStaging();
            if (legal.length <= 1) {
                this.selectedMatrix = undefined;
                if (legal.length === 1) {
                    this.selectedOrient = legal[0]!;
                }
                return;
            }
        }
        this.selectedMatrix = matrixForRender(
            this.selectedCode,
            this.selectedOrient,
            this.currplayer,
        );
    }

    private legalOrientationsForStaging(): number[] {
        const piece = this.selectedBoardPiece();
        if (piece === undefined) {
            return [];
        }
        const fromPunct = this.moveFromPunct ?? piece.punct;
        return legalBoardMoveOrients(
            this.graph,
            this.stacks,
            piece,
            this.currplayer,
            fromPunct,
            this.moveToPunct,
            this.moveFromOrient,
        );
    }

    private applyStashStaging(code: PieceCode, orient: number): void {
        this.selectedCode = code;
        this.selectedOrient = normalizeOrient(code, orient);
        this.phase = "stash";
        this.movePieceId = undefined;
        this.syncSelectedMatrix();
    }

    /** Cells the moving piece clears at the slide origin (preview may show it already at the destination). */
    private vacatedForBoardMove(parsed: ParsedMove, piece: PlacedPiece): StackPlacementOptions {
        return vacatedFootprintForBoardSlide(
            this.graph,
            piece,
            parsed.fromPunct,
            this.moveFromOrient ?? (piece.punct === parsed.fromPunct ? piece.orient : undefined),
        );
    }

    private findBoardPieceForMove(parsed: ParsedMove): PlacedPiece | undefined {
        if (this.movePieceId !== undefined) {
            const byId = this.onBoard.find((p) => p.id === this.movePieceId);
            if (byId !== undefined && byId.code === parsed.code) {
                return byId;
            }
        }
        return (
            this.onBoard.find((p) => p.punct === parsed.fromPunct && p.code === parsed.code) ??
            this.onBoard.find((p) => p.punct === parsed.toPunct && p.code === parsed.code)
        );
    }

    private syncBoardMoveStaging(parsed: ParsedMove): void {
        const boardPiece = this.findBoardPieceForMove(parsed);
        if (boardPiece === undefined || boardPiece.owner !== this.currplayer || this.stacks.isPinned(boardPiece.id)) {
            return;
        }
        const orient = orientFromCells(
            this.graph,
            parsed.code,
            parsed.toPunct,
            parsed.minorA,
            parsed.minorB,
        );
        if (orient === undefined) {
            return;
        }
        this.phase = "move-select";
        this.movePieceId = boardPiece.id;
        this.selectedCode = parsed.code;
        this.selectedOrient = orient;
        this.moveFromPunct = parsed.fromPunct;
        if (parsed.kind === "move") {
            this.moveToPunct = parsed.toPunct;
            if (
                this.moveFromOrient === undefined &&
                boardPiece.punct === parsed.fromPunct
            ) {
                this.moveFromOrient = boardPiece.orient;
            }
        }
        this.syncSelectedMatrix();
    }

    private applyMovePreview(parsed: ParsedMove): void {
        const boardPiece = this.findBoardPieceForMove(parsed);
        if (boardPiece === undefined) {
            return;
        }
        if (
            this.moveFromOrient === undefined &&
            boardPiece.punct === parsed.fromPunct
        ) {
            this.moveFromOrient = boardPiece.orient;
        }
        const orient = orientFromCells(
            this.graph,
            parsed.code,
            parsed.toPunct,
            parsed.minorA,
            parsed.minorB,
        );
        if (orient === undefined) {
            return;
        }
        this.stacks.removePiece(boardPiece.id);
        const tmpStacks = this.stacks.cloneWithoutPiece(boardPiece.id);
        const plan = planStackPlacement(
            this.graph,
            tmpStacks,
            parsed.code,
            boardPiece.owner,
            orient,
            parsed.toPunct,
            this.vacatedForBoardMove(parsed, boardPiece),
        );
        if (plan === undefined) {
            this.stacks.loadPieces(this.graph, this.onBoard);
            return;
        }
        boardPiece.punct = parsed.toPunct;
        boardPiece.orient = orient;
        this.phase = "move-select";
        this.movePieceId = boardPiece.id;
        this.selectedCode = boardPiece.code;
        this.selectedOrient = orient;
        this.moveFromPunct = parsed.fromPunct;
        this.moveToPunct = parsed.toPunct;
        this.stacks.applyStackedPiece(this.graph, boardPiece, plan);
        this.syncSelectedMatrix();
    }

    private applyMoveSelectStaging(id: string, orient?: number): void {
        const piece = this.onBoard.find((p) => p.id === id);
        if (piece === undefined || piece.owner !== this.currplayer || this.stacks.isPinned(piece.id)) {
            return;
        }
        this.phase = "move-select";
        this.movePieceId = id;
        this.selectedCode = piece.code;
        this.moveFromPunct = piece.punct;
        this.moveFromOrient = piece.orient;
        this.moveToPunct = undefined;
        this.selectedOrient =
            orient === undefined ? piece.orient : normalizeOrient(piece.code, orient);
        this.syncSelectedMatrix();
    }

    /** Movable piece the player clicked on this hex (top of stack, not buried at same PÜNCT). */
    private selectablePieceAtCell(cell: string, glyphPieceId?: string): PlacedPiece | undefined {
        if (glyphPieceId !== undefined) {
            const byGlyph = this.onBoard.find((p) => p.id === glyphPieceId);
            if (
                byGlyph !== undefined &&
                byGlyph.owner === this.currplayer &&
                !this.stacks.isPinned(byGlyph.id)
            ) {
                return byGlyph;
            }
        }
        const top = this.stacks.topDot(cell);
        if (top !== undefined) {
            const piece = this.onBoard.find((p) => p.id === top.pieceId);
            if (
                piece !== undefined &&
                piece.owner === this.currplayer &&
                !this.stacks.isPinned(piece.id)
            ) {
                return piece;
            }
        }
        for (const piece of this.onBoard) {
            if (
                piece.punct === cell &&
                piece.owner === this.currplayer &&
                !this.stacks.isPinned(piece.id)
            ) {
                return piece;
            }
        }
        return undefined;
    }

    private selectedBoardPiece(): PlacedPiece | undefined {
        if (this.movePieceId === undefined) {
            return undefined;
        }
        return this.onBoard.find((p) => p.id === this.movePieceId);
    }

    private formatLegalPlacement(
        player: playerid,
        code: PieceCode,
        orient: number,
        punctCell: string,
    ): string | undefined {
        const dots = pieceDots(this.graph, code, orient, punctCell);
        if (!dotsPlayable(this.graph, dots.map((d) => d.cell))) {
            return undefined;
        }
        const plan = planStackPlacement(this.graph, this.stacks, code, player, orient, punctCell);
        if (plan === undefined || plan.stacked) {
            return undefined;
        }
        const basicFirst = !this.standardRules && !this.firstPlaced && player === 1;
        if (
            !centrePlacementAllowed(
                this.graph.centerZone,
                dots.map((d) => d.cell),
                this.standardRules,
                basicFirst,
            )
        ) {
            return undefined;
        }
        return formatFromPiece(this.graph, code, orient, punctCell);
    }

    private formatLegalBoardMove(
        player: playerid,
        piece: PlacedPiece,
        dest: string,
        orient: number,
    ): string | undefined {
        if (!punctOnLine(this.graph, piece.punct, dest)) {
            return undefined;
        }
        const dots = pieceDots(this.graph, piece.code, orient, dest);
        if (!dotsPlayable(this.graph, dots.map((d) => d.cell))) {
            return undefined;
        }
        const tmpStacks = this.stacks.cloneWithoutPiece(piece.id);
        if (
            planStackPlacement(
                this.graph,
                tmpStacks,
                piece.code,
                player,
                orient,
                dest,
                vacatedFootprintForBoardSlide(this.graph, piece, piece.punct, piece.orient),
            ) === undefined
        ) {
            return undefined;
        }
        return formatFromPiece(this.graph, piece.code, orient, dest, {
            fromPunct: piece.punct,
        });
    }

    public moves(player?: playerid): string[] {
        const p = player ?? this.currplayer;
        if (p !== this.currplayer) {
            return this.computeLegalMoves(p);
        }
        if (this._legalMovesCache === undefined) {
            this._legalMovesCache = this.computeLegalMoves(p);
        }
        return this._legalMovesCache;
    }

    private computeLegalMoves(player: playerid): string[] {
        if (this.gameover || this.phase !== "idle") {
            return [];
        }
        const out: string[] = [];
        const stashCodes = [...new Set(this.stashes[player - 1])];
        for (const code of stashCodes) {
            for (const o of distinctOrients(code)) {
                for (const cell of this.graph.playable) {
                    const notation = this.formatLegalPlacement(player, code, o, cell);
                    if (notation !== undefined) {
                        out.push(notation);
                    }
                }
            }
        }
        for (const piece of this.onBoard) {
            if (piece.owner !== player || this.stacks.isPinned(piece.id)) {
                continue;
            }
            for (const dest of this.graph.punctRayTargets(piece.punct)) {
                for (const o of distinctOrients(piece.code)) {
                    const notation = this.formatLegalBoardMove(player, piece, dest, o);
                    if (notation !== undefined) {
                        out.push(notation);
                    }
                }
            }
        }
        return [...new Set(out)].sort();
    }

    public randomMove(): string {
        if (this.gameover) {
            throw new Error("Cannot choose a random move after game over.");
        }
        if (this.phase !== "idle") {
            throw new Error("Cannot choose a random move outside the idle phase.");
        }
        const p = this.currplayer;
        const stash = this.stashes[p - 1];
        const movable = this.onBoard.filter(
            (piece) => piece.owner === p && !this.stacks.isPinned(piece.id),
        );
        if (stash.length === 0 && movable.length === 0) {
            throw new Error("No legal moves.");
        }
        const cells = [...this.graph.playable];
        const maxAttempts = 400;
        for (let attempt = 0; attempt < maxAttempts; attempt++) {
            const tryBoard =
                movable.length > 0 &&
                (stash.length === 0 || Math.random() < 0.35);
            if (tryBoard) {
                const piece = movable[Math.floor(Math.random() * movable.length)]!;
                const targets = this.graph.punctRayTargets(piece.punct);
                if (targets.length === 0) {
                    continue;
                }
                const dest = targets[Math.floor(Math.random() * targets.length)]!;
                const orients = distinctOrients(piece.code);
                const orient = orients[Math.floor(Math.random() * orients.length)]!;
                const notation = this.formatLegalBoardMove(p, piece, dest, orient);
                if (notation !== undefined) {
                    return notation;
                }
                continue;
            }
            if (stash.length === 0) {
                continue;
            }
            const code = stash[Math.floor(Math.random() * stash.length)]!;
            const orients = distinctOrients(code);
            const orient = orients[Math.floor(Math.random() * orients.length)]!;
            const cell = cells[Math.floor(Math.random() * cells.length)]!;
            const notation = this.formatLegalPlacement(p, code, orient, cell);
            if (notation !== undefined) {
                return notation;
            }
        }
        return super.randomMove();
    }

    public handleClick(move: string, row: number, col: number, piece?: string): IClickResult {
        try {
            let newmove = move;
            const stagedFromMove = parseStagingMove(move);
            if (
                stagedFromMove !== undefined &&
                this.phase !== "move-select" &&
                this.stashes[this.currplayer - 1].includes(stagedFromMove.code)
            ) {
                this.applyStashStaging(stagedFromMove.code, stagedFromMove.orient);
            }
            const moveSelect = parseMoveSelectPartial(move, this.onBoard);
            if (moveSelect !== undefined) {
                this.applyMoveSelectStaging(moveSelect.id, moveSelect.orient);
            }
            const pendingBoardMove = parsePunctMove(move);
            if (pendingBoardMove?.kind === "move") {
                this.syncBoardMoveStaging(pendingBoardMove);
            }
            if (row === -1 && col === -1 && piece?.startsWith("scroll_newval_")) {
                const maxHeight = this.stacks.maxDisplayHeight();
                const n = parseInt(piece.split("_").pop() ?? "", 10);
                if (Number.isNaN(n)) {
                    throw new Error(`Could not parse scroll value '${piece}'.`);
                }
                // Scroll value is display height: lintels in slots below n draw solid; at/above n (or 0) draw as shells.
                if (n > maxHeight) {
                    this.hideLayer = undefined;
                } else {
                    this.hideLayer = n;
                }
                return {
                    move,
                    valid: true,
                    complete: -1,
                    canrender: true,
                    message: "",
                    opts: { hideLayer: this.hideLayer },
                };
            }
            if (row === -1 && col === -1 && piece?.startsWith("_btn_")) {
                switch (piece) {
                    case "_btn_cancel":
                        this.phase = "idle";
                        this.selectedCode = undefined;
                        this.selectedMatrix = undefined;
                        this.movePieceId = undefined;
                        this.moveFromPunct = undefined;
                        this.moveFromOrient = undefined;
                        this.moveToPunct = undefined;
                        this.selectedOrient = 0;
                        return {
                            move: "",
                            valid: true,
                            complete: -1,
                            canrender: true,
                            message: "",
                            opts: { hideLayer: this.hideLayer },
                        };
                    case "_btn_ccw":
                    case "_btn_cw": {
                        const delta = piece === "_btn_ccw" ? -1 : 1;
                        const pendingBoard = parsePunctMove(move);
                        if (pendingBoard?.kind === "move") {
                            this.syncBoardMoveStaging(pendingBoard);
                            const boardPiece = this.selectedBoardPiece();
                            const fromPunct = this.moveFromPunct ?? pendingBoard.fromPunct;
                            const legal =
                                boardPiece === undefined
                                    ? []
                                    : legalBoardMoveOrients(
                                          this.graph,
                                          this.stacks,
                                          boardPiece,
                                          this.currplayer,
                                          fromPunct,
                                          pendingBoard.toPunct,
                                          this.moveFromOrient,
                                      );
                            this.selectedOrient = stepOrientAmongLegal(
                                pendingBoard.code,
                                this.selectedOrient,
                                delta,
                                legal,
                            );
                            this.moveToPunct = pendingBoard.toPunct;
                            this.syncSelectedMatrix();
                            const rotated = formatFromPiece(
                                this.graph,
                                pendingBoard.code,
                                this.selectedOrient,
                                pendingBoard.toPunct,
                                { fromPunct },
                            );
                            if (rotated === undefined) {
                                return {
                                    move,
                                    valid: false,
                                    complete: -1,
                                    canrender: true,
                                    message: i18next.t("apgames:validation.punct.BAD_ORIENT"),
                                    opts: { hideLayer: this.hideLayer },
                                };
                            }
                            const v = this.validateMove(rotated);
                            return {
                                move: rotated,
                                valid: v.valid,
                                complete: v.valid ? 0 : -1,
                                canrender: true,
                                message: v.message,
                                opts: { hideLayer: this.hideLayer },
                            };
                        }
                        if (this.selectedCode === undefined && this.selectedMatrix === undefined) {
                            throw new UserFacingError(
                                "VALIDATION_GENERAL",
                                i18next.t("apgames:validation.punct.SELECT_STASH"),
                            );
                        }
                        if (this.phase === "move-select" && this.selectedBoardPiece() !== undefined) {
                            const legal = this.legalOrientationsForStaging();
                            this.selectedOrient = stepOrientAmongLegal(
                                this.selectedCode!,
                                this.selectedOrient,
                                delta,
                                legal,
                            );
                            this.syncSelectedMatrix();
                            newmove = formatMoveSelectPartial(
                                this.selectedBoardPiece()!,
                                this.selectedOrient,
                            );
                        } else {
                            if (piece === "_btn_ccw") {
                                this.selectedOrient = stepOrient(this.selectedCode!, this.selectedOrient, -1);
                            } else {
                                this.selectedOrient = stepOrient(this.selectedCode!, this.selectedOrient, 1);
                            }
                            this.selectedMatrix = matrixForRender(
                                this.selectedCode!,
                                this.selectedOrient,
                                this.currplayer,
                            );
                            newmove = formatStagingMove(this.selectedCode!, this.selectedOrient);
                        }
                        return {
                            move: newmove,
                            valid: true,
                            complete: -1,
                            canrender: true,
                            message: "",
                            opts: { hideLayer: this.hideLayer },
                        };
                    }
                    default:
                        throw new Error(`Unknown button ${piece}`);
                }
            }
            const cell =
                row >= 0 && col >= 0 ? this.graph.listCells(true)[row]?.[col] : undefined;

            if (piece !== undefined && piece !== "SPACER" && this.phase === "idle") {
                const stashHit =
                    parseStashLegendKey(piece) ??
                    (piece in PIECE_TEMPLATES ? { player: this.currplayer, code: piece as PieceCode } : undefined);
                if (stashHit === undefined) {
                    // not a stash piece — fall through
                } else {
                const { player: stashOwner, code } = stashHit;
                if (stashOwner !== this.currplayer) {
                    return {
                        move,
                        valid: false,
                        message: i18next.t("apgames:validation.punct.NOT_YOURS"),
                    };
                }
                if (!this.stashes[this.currplayer - 1].includes(code)) {
                    return {
                        move,
                        valid: false,
                        message: i18next.t("apgames:validation.punct.NO_STASH"),
                    };
                }
                this.selectedCode = code;
                this.selectedOrient = 0;
                this.selectedMatrix = matrixForRender(code, 0, this.currplayer);
                this.phase = "stash";
                this.movePieceId = undefined;
                return {
                    move: formatStagingMove(code, 0),
                    valid: true,
                    complete: -1,
                    canrender: true,
                    message: i18next.t("apgames:validation.punct.SELECT_STASH"),
                };
                }
            }

            if (cell !== undefined && this.phase === "idle") {
                const glyphPieceId =
                    piece !== undefined && piece !== "SPACER"
                        ? parseBoardPieceGlyph(piece)?.pieceId
                        : undefined;
                const hit = this.selectablePieceAtCell(cell, glyphPieceId);
                if (hit !== undefined) {
                    this.phase = "move-select";
                    this.movePieceId = hit.id;
                    this.moveFromPunct = hit.punct;
                    this.moveFromOrient = hit.orient;
                    this.selectedCode = hit.code;
                    this.selectedOrient = hit.orient;
                    this.syncSelectedMatrix();
                    return {
                        move: formatMoveSelectPending(hit),
                        valid: true,
                        complete: -1,
                        canrender: true,
                        message: i18next.t("apgames:validation.punct.SELECT_DEST"),
                    };
                }
            }

            if (
                cell !== undefined &&
                this.phase === "move-select" &&
                this.movePieceId !== undefined &&
                this.selectedCode !== undefined
            ) {
                const piece = this.onBoard.find((p) => p.id === this.movePieceId);
                if (piece !== undefined) {
                    const fromPunct = this.moveFromPunct ?? piece.punct;
                    if (this.moveFromOrient === undefined) {
                        this.moveFromOrient = piece.orient;
                    }
                    const legal = legalBoardMoveOrients(
                        this.graph,
                        this.stacks,
                        piece,
                        this.currplayer,
                        fromPunct,
                        cell,
                        this.moveFromOrient,
                    );
                    if (legal.length === 0) {
                        return {
                            move,
                            valid: false,
                            complete: -1,
                            canrender: true,
                            message: i18next.t("apgames:validation.punct.BAD_STACK"),
                            opts: { hideLayer: this.hideLayer },
                        };
                    }
                    if (!legal.includes(this.selectedOrient)) {
                        this.selectedOrient = legal[0]!;
                    }
                    const formed = formatFromPiece(this.graph, piece.code, this.selectedOrient, cell, {
                        fromPunct,
                    });
                    if (formed === undefined) {
                        return {
                            move,
                            valid: false,
                            complete: -1,
                            canrender: true,
                            message: i18next.t("apgames:validation.punct.BAD_ORIENT"),
                            opts: { hideLayer: this.hideLayer },
                        };
                    }
                    newmove = formed;
                    this.moveToPunct = cell;
                    this.syncSelectedMatrix();
                    const result = this.validateMove(newmove) as IClickResult;
                    if (result.valid) {
                        result.move = newmove;
                        result.complete = 0;
                        result.canrender = true;
                    } else {
                        this.moveToPunct = undefined;
                        const selected = this.selectedBoardPiece();
                        result.move =
                            selected !== undefined
                                ? formatMoveSelectPartial(selected, this.selectedOrient)
                                : move;
                        result.canrender = true;
                        result.complete = -1;
                    }
                    result.opts = { hideLayer: this.hideLayer };
                    return result;
                }
            }

            if (cell !== undefined && this.phase === "stash" && this.selectedCode !== undefined) {
                const formed = formatFromPiece(this.graph, this.selectedCode, this.selectedOrient, cell);
                newmove = formed ?? newmove;
            }

            const result = this.validateMove(newmove) as IClickResult;
            if (result.valid) {
                result.move = newmove;
            } else if (this.phase === "stash" && this.selectedCode !== undefined) {
                result.move = formatStagingMove(this.selectedCode, this.selectedOrient);
                result.canrender = true;
                result.complete = -1;
            } else if (this.phase === "move-select" && this.selectedBoardPiece() !== undefined) {
                result.move = formatMoveSelectPartial(this.selectedBoardPiece()!, this.selectedOrient);
                result.canrender = true;
                result.complete = -1;
            } else {
                result.move = newmove.length > 0 ? newmove : move;
            }
            result.opts = { hideLayer: this.hideLayer };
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
        const result: IValidationResult = { valid: false, complete: 0, message: "" };
        if (this.gameover) {
            result.message = i18next.t("apgames:validation._general.MOVES_GAMEOVER");
            return result;
        }
        m = m.replace(/\s+/g, "");
        if (m.length === 0) {
            result.valid = true;
            result.complete = -1;
            result.canrender = true;
            result.message = i18next.t("apgames:validation.punct.INITIAL_INSTRUCTIONS");
            return result;
        }

        const parsed = parsePunctMove(m);
        if (parsed === undefined) {
            const moveSelect = parseMoveSelectPartial(m, this.onBoard);
            if (moveSelect !== undefined) {
                const piece = this.onBoard.find((p) => p.id === moveSelect.id);
                if (
                    piece !== undefined &&
                    piece.owner === this.currplayer &&
                    !this.stacks.isPinned(piece.id)
                ) {
                    result.valid = true;
                    result.complete = -1;
                    result.canrender = true;
                    result.message = i18next.t("apgames:validation.punct.SELECT_DEST");
                    return result;
                }
            }
            const stage = parseStagingMove(m);
            if (stage !== undefined) {
                if (!this.stashes[this.currplayer - 1].includes(stage.code)) {
                    result.message = i18next.t("apgames:validation.punct.NO_STASH");
                    return result;
                }
                result.valid = true;
                result.complete = -1;
                result.canrender = true;
                result.message = i18next.t("apgames:validation.punct.SELECT_STASH");
                return result;
            }
            if (m in PIECE_TEMPLATES && this.stashes[this.currplayer - 1].includes(m as PieceCode)) {
                result.valid = true;
                result.complete = -1;
                result.canrender = true;
                result.message = i18next.t("apgames:validation.punct.SELECT_STASH");
                return result;
            }
            return result;
        }

        const player = this.currplayer;
        const orient = orientFromCells(
            this.graph,
            parsed.code,
            parsed.kind === "place" ? parsed.punct : parsed.toPunct,
            parsed.minorA,
            parsed.minorB,
        );
        if (orient === undefined) {
            result.message = i18next.t("apgames:validation.punct.BAD_ORIENT");
            return result;
        }

        if (parsed.kind === "place") {
            const idx = this.stashes[player - 1].indexOf(parsed.code);
            if (idx < 0) {
                result.message = i18next.t("apgames:validation.punct.NO_STASH");
                return result;
            }
            const dots = pieceDots(this.graph, parsed.code, orient, parsed.punct);
            if (!dotsPlayable(this.graph, dots.map((d) => d.cell))) {
                result.message = i18next.t("apgames:validation.punct.NOT_PLAYABLE");
                return result;
            }
            const plan = planStackPlacement(this.graph, this.stacks, parsed.code, player, orient, parsed.punct);
            if (plan === undefined || plan.stacked) {
                result.message = i18next.t("apgames:validation.punct.BAD_PLACE");
                return result;
            }
            const basicFirst = !this.standardRules && !this.firstPlaced && player === 1;
            if (
                !centrePlacementAllowed(
                    this.graph.centerZone,
                    dots.map((d) => d.cell),
                    this.standardRules,
                    basicFirst,
                )
            ) {
                result.message = basicFirst
                    ? i18next.t("apgames:validation.punct.CENTER_FIRST_WHITE")
                    : i18next.t("apgames:validation.punct.CENTER_FORBIDDEN");
                return result;
            }
            result.valid = true;
            result.complete = 1;
            result.canrender = true;
            result.message = i18next.t("apgames:validation._general.VALID_MOVE");
            return result;
        }

        const boardPiece = this.findBoardPieceForMove(parsed);
        if (boardPiece === undefined) {
            return result;
        }
        if (boardPiece.owner !== player) {
            result.message = i18next.t("apgames:validation.punct.NOT_YOURS");
            return result;
        }
        if (this.stacks.isPinned(boardPiece.id)) {
            result.message = i18next.t("apgames:validation.punct.PINNED");
            return result;
        }
        if (!punctOnLine(this.graph, parsed.fromPunct, parsed.toPunct)) {
            result.message = i18next.t("apgames:validation.punct.BAD_LINE");
            return result;
        }
        const tmpStacks = this.stacks.cloneWithoutPiece(boardPiece.id);
        const plan = planStackPlacement(
            this.graph,
            tmpStacks,
            parsed.code,
            player,
            orient,
            parsed.toPunct,
            this.vacatedForBoardMove(parsed, boardPiece),
        );
        if (plan === undefined) {
            result.message = i18next.t("apgames:validation.punct.BAD_STACK");
            return result;
        }
        result.valid = true;
        result.complete = 1;
        result.canrender = true;
        result.message = i18next.t("apgames:validation._general.VALID_MOVE");
        return result;
    }

    public move(m: string, { trusted = false, partial = false } = {}): PunctGame {
        if (this.gameover) {
            throw new UserFacingError("MOVES_GAMEOVER", i18next.t("apgames:validation._general.MOVES_GAMEOVER"));
        }
        m = m.replace(/\s+/g, "");
        if (!trusted) {
            const v = this.validateMove(m);
            if (!v.valid) {
                throw new UserFacingError("VALIDATION_GENERAL", v.message);
            }
        }
        if (partial) {
            const stage = parseStagingMove(m);
            if (stage !== undefined) {
                this.applyStashStaging(stage.code, stage.orient);
                return this;
            }
            if (m in PIECE_TEMPLATES && this.stashes[this.currplayer - 1].includes(m as PieceCode)) {
                this.applyStashStaging(m as PieceCode, 0);
                return this;
            }
            const moveSelect = parseMoveSelectPartial(m, this.onBoard);
            if (moveSelect !== undefined) {
                this.applyMoveSelectStaging(moveSelect.id, moveSelect.orient);
                return this;
            }
            const preview = parsePunctMove(m);
            if (preview?.kind === "move") {
                this.applyMovePreview(preview);
                return this;
            }
            return this;
        }
        if (m.length === 0) {
            return this;
        }

        this.results = [];
        const parsed = parsePunctMove(m)!;
        const player = this.currplayer;

        if (parsed.kind === "place") {
            const orient = orientFromCells(
                this.graph,
                parsed.code,
                parsed.punct,
                parsed.minorA,
                parsed.minorB,
            )!;
            const idx = this.stashes[player - 1].indexOf(parsed.code);
            this.stashes[player - 1].splice(idx, 1);
            syncNextPieceIdFromBoard(this.onBoard);
            const piece: PlacedPiece = {
                id: newPieceId(),
                code: parsed.code,
                owner: player,
                punct: parsed.punct,
                orient,
            };
            this.onBoard.push(piece);
            this.stacks.placeOnSurface(this.graph, piece);
            this.results.push({
                type: "place",
                what: parsed.code,
                where: parsed.punct,
                who: player,
            });
            this.firstPlaced = true;
        } else {
            const piece = this.onBoard.find((p) => p.punct === parsed.fromPunct && p.code === parsed.code)!;
            const orient = orientFromCells(
                this.graph,
                parsed.code,
                parsed.toPunct,
                parsed.minorA,
                parsed.minorB,
            )!;
            this.stacks.removePiece(piece.id);
            const tmpStacks = this.stacks.cloneWithoutPiece(piece.id);
            const plan = planStackPlacement(
                this.graph,
                tmpStacks,
                piece.code,
                player,
                orient,
                parsed.toPunct,
                vacatedFootprintForBoardSlide(
                    this.graph,
                    piece,
                    parsed.fromPunct,
                    piece.orient,
                ),
            )!;
            piece.punct = parsed.toPunct;
            piece.orient = orient;
            this.stacks.applyStackedPiece(this.graph, piece, plan);
            this.results.push({
                type: "move",
                from: parsed.fromPunct,
                to: parsed.toPunct,
                who: player,
            });
        }

        this.phase = "idle";
        this.selectedCode = undefined;
        this.selectedMatrix = undefined;
        this.movePieceId = undefined;
        this.moveFromPunct = undefined;
        this.moveFromOrient = undefined;
        this.moveToPunct = undefined;
        this.selectedOrient = 0;
        this.lastmove = m;
        this.hideLayer = undefined;

        this.checkEOG(player);
        this.currplayer = player === 1 ? 2 : 1;
        this.invalidateLegalMovesCache();
        this.saveState();
        return this;
    }

    protected checkEOG(actor: playerid): void {
        const wins = connectionWinner(this.graph, this.stacks);
        if (wins.length > 0) {
            this.gameover = true;
            this.winner = wins;
            this.results.push({ type: "eog", reason: "connect" });
            this.results.push({ type: "winners", players: [...wins] });
            return;
        }
        if (this.stashes[actor - 1].length === 0) {
            if (this.standardRules) {
                const c1 = this.stacks.countVisibleInZone(this.graph.centerZone, 1);
                const c2 = this.stacks.countVisibleInZone(this.graph.centerZone, 2);
                this.gameover = true;
                if (c1 > c2) {
                    this.winner = [1];
                } else if (c2 > c1) {
                    this.winner = [2];
                } else {
                    this.winner = [];
                }
                this.results.push({ type: "eog", reason: "center" });
            } else {
                this.gameover = true;
                this.winner = [];
                this.results.push({ type: "eog", reason: "draw" });
            }
            this.results.push({ type: "winners", players: [...this.winner] });
        }
    }

    public inCheck(): number[] {
        const wins = connectionWinner(this.graph, this.stacks);
        if (wins.includes(this.currplayer % 2 === 0 ? 2 : 1)) {
            return [this.currplayer];
        }
        return [];
    }

    protected saveState(): void {
        this.stack.push(this.moveState());
    }

    protected moveState(): IMoveState {
        return {
            _version: PunctGame.gameinfo.version,
            _results: [...this.results],
            _timestamp: new Date(),
            currplayer: this.currplayer,
            lastmove: this.lastmove,
            stashes: [this.stashes[0].slice(), this.stashes[1].slice()],
            onBoard: this.onBoard.map((p) => ({ ...p })),
            phase: this.phase,
            selectedCode: this.selectedCode,
            selectedOrient: this.selectedOrient,
            movePieceId: this.movePieceId,
            moveFromPunct: this.moveFromPunct,
            firstPlaced: this.firstPlaced,
            columns: [...this.stacks.columns.entries()].map(([cell, col]) => [
                cell,
                col.map((d) => compactStackDot(d)),
            ]),
        };
    }

    public state(): IPunctState {
        return {
            game: PunctGame.gameinfo.uid,
            numplayers: this.numplayers,
            variants: this.variants,
            gameover: this.gameover,
            winner: [...this.winner],
            stack: [...this.stack],
        };
    }

    public render(opts: IRenderOpts = {}): APRenderRep {
        const renderOpts = { ...opts };
        if (!this.hasDisplay(opts, "flat")) {
            let hideLayer = this.hideLayer;
            if (Object.prototype.hasOwnProperty.call(opts, "hideLayer")) {
                hideLayer = opts.hideLayer;
            }
            renderOpts.hideLayer = hideLayer;
        } else {
            delete renderOpts.hideLayer;
        }
        return buildPunctRender(this, renderOpts, {
            selectedPiece: this.neutralAreaLabel("apgames:validation.punct.LABEL_SELECTED"),
        });
    }

    public clone(): PunctGame {
        return new PunctGame(this.state());
    }

    public collectChatLogLine(lines: ChatLogLine[], r: APMoveResult, ctx: ChatLogCollectContext): boolean {
        switch (r.type) {
            case "place":
                this.pushSeatChatLine(lines, ctx.defaultSeat, "apresults:punct.PLACE.default", {
                    what: r.what ?? "",
                    where: r.where ?? "",
                });
                return true;
            case "move":
                this.pushSeatChatLine(lines, ctx.defaultSeat, "apresults:punct.MOVE.default", {
                    what: this.lastmove ?? "",
                });
                return true;
            case "eog":
                if (r.reason === "connect" && this.winner[0] !== undefined) {
                    this.pushSeatChatLine(lines, ctx.defaultSeat, "apresults:punct.EOG.connect", {
                        player: chatPlayerToken(this.winner[0]),
                    });
                } else if (this.winner.length > 0 && this.winner[0] !== undefined) {
                    this.pushSeatChatLine(lines, ctx.defaultSeat, "apresults:punct.EOG.center", {
                        player: chatPlayerToken(this.winner[0]),
                    });
                } else {
                    this.pushSeatChatLine(lines, ctx.defaultSeat, "apresults:punct.EOG.draw", {});
                }
                return true;
            default:
                return false;
        }
    }
}
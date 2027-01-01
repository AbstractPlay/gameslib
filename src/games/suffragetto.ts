import {
    GameBase,
    IAPGameState,
    IClickResult,
    ICustomButton,
    IIndividualState,
    IScores,
    IValidationResult,
    type ChatLogCollectContext,
    type ChatLogLine,
} from "./_base.js";
import type { APGamesInformation } from "../schemas/gameinfo.js";
import type { APRenderRep, Colourfuncs, MarkerLabel, RowCol } from "@abstractplay/renderer/build/schemas/schema";
import type { APMoveResult } from "../schemas/moveresults.js";
import { reviver, UserFacingError, cloneState } from "../common/index.js";
import { SquareGraph } from "../common/graphs/square.js";
import i18next from "i18next";
import {
    COLOUR_LABEL,
    COLOUR_P1,
    STARTING_PIECES,
    SUFF_HEIGHT,
    SUFF_WIDTH,
    borderLineMarkers,
    floodMarkers,
    hospitalSlotKeys,
    isArena,
    isHospitalCustody,
    isHoldingYard,
    isPrisonCustody,
    opponentBuilding,
    ownHallForbidden,
    parseCellKey,
    prisonSlotKeys,
    type playerid,
    type rank,
    yardCellsFor,
} from "./suffragetto/board.js";

export const gameApgamesEn = {
    buttons: {
        EXCHANGE_OFFER: "Offer prisoner exchange",
        EXCHANGE_ACCEPT: "Accept exchange",
        EXCHANGE_DENY: "Deny exchange",
    },
    validation: {
        INITIAL_INSTRUCTIONS: "Select one of your pieces to move.",
        SELECT_DESTINATION: "Click a highlighted square to move there.",
        CONTINUE_HOP: "Hop again over a piece from a highlighted square, or press Move to finish.",
        EXCHANGE_COUNT: "Enter how many pairs to exchange (1–6), e.g. exchange 3.",
        EXCHANGE_RESPONSE: "Accept or deny the prisoner exchange.",
        RELEASE_STAGING:
            "Place prisoners in your staging area in one submission, comma-separated (for example b6,b5). Click an empty staging cell for a rank-and-file piece, or click a leader in custody first, then the destination (notated *cell, for example *b1).",
        RELEASE_PARTIAL: "Add more staging cells, or submit when every placement is listed.",
        RELEASE_RANK_LEADER: "leader",
        RELEASE_RANK_RANK_AND_FILE: "rank-and-file",
        RELEASE_OPPONENT_STOCK_zero:
            "Your opponent has no matching {{rank}} in custody; you cannot release another.",
        RELEASE_OPPONENT_STOCK_one:
            "Your opponent has only one matching {{rank}} in custody; you cannot release more than that.",
        RELEASE_OPPONENT_STOCK_other:
            "Your opponent has only {{count}} matching {{rank}} in custody; you cannot release more than that many.",
        RELEASE_RESPONDER_NO_PROPOSER_RANK:
            "The proposer did not release any {{rank}}; you cannot release one.",
        RELEASE_RESPONDER_OVER_PROPOSER_one:
            "The proposer released only one {{rank}}; you cannot release more than that.",
        RELEASE_RESPONDER_OVER_PROPOSER_other:
            "The proposer released only {{count}} {{rank}}; you cannot release more than that many.",
        DENIED_BOARD_ONLY: "Make a move on the board.",
        AFTER_EXCHANGE_BOARD: "Exchange placements are done. Make your move on the board.",
        INVALID_MOVE: "That move is not legal.",
        NOT_YOUR_PIECE: "That is not your piece.",
        WAIT_OPPONENT: "Wait for your opponent.",
        LABEL_PRISON_YARD: "Prison Yard",
        LABEL_HOSPITAL_GROUNDS: "Hospital Grounds",
        LABEL_HOUSE_OF: "House of",
        LABEL_COMMONS: "Commons",
        LABEL_ALBERT: "Albert",
        LABEL_HALL: "Hall",
        LABEL_ARENA: "Arena",
        LABEL_PRISON: "Prison",
        LABEL_HOSPITAL: "Hospital",
    },
    status: {
        CAPTURED: "Captured",
    },
};

export const gameApresultsEn = {
    EXCHANGE: {
        offer_one: "{{player}} offered to exchange {{count}} pair.",
        offer_other: "{{player}} offered to exchange {{count}} pairs.",
        accept_one: "{{player}} accepted the exchange of {{count}} pair.",
        accept_other: "{{player}} accepted the exchange of {{count}} pairs.",
        deny: "{{player}} denied the prisoner exchange.",
        release: "{{player}} released a {{rank}} to {{where}}.",
    },
    EOG: {
        default: "{{player}} placed six pieces in the opponent's building.",
    },
};

type CellContents = [playerid, rank];
export type ExchangeStep = "response" | "denied" | "releaseProposer" | "releaseOpponent" | "boardOnly";

export interface ExchangeState {
    proposer: playerid;
    step: ExchangeStep;
    count: number;
    proposerRanks?: rank[];
    opponentRanks?: rank[];
}

export interface IMoveState extends IIndividualState {
    currplayer: playerid;
    board: Map<string, CellContents>;
    prison: rank[];
    hospital: rank[];
    exchange?: ExchangeState;
    lastmove?: string;
}

export interface ISuffragettoState extends IAPGameState {
    winner: playerid[];
    stack: Array<IMoveState>;
}

const TOKEN_RANK: Record<rank, string> = { 1: "m", 2: "l" };

export class SuffragettoGame extends GameBase {
    public static readonly gameinfo: APGamesInformation = {
        name: "Suffragetto",
        uid: "suffragetto",
        playercounts: [2],
        version: "20270101",
        dateAdded: "2026-12-29",
        description:
            "A 1907 contest between Suffragettes and Police: break into the House of Commons or Albert Hall while arresting the opposition.",
        notes:
            "Prisoner exchange: when at least twelve captives sit in Prison and Hospital, either player may submit exchange N (1–6). The opponent accepts or denies; if denied, the proposer must play a normal board move. If accepted, the proposer moves N captives from custody into staging; for each rank, they cannot release more than the opponent still has in custody. The opponent moves N captives from custody with any rank-and-file mix, but cannot release a leader unless the proposer released at least one leader, and cannot release more leaders than the proposer released (releasing no leaders is allowed). The proposer plays a normal board move after both sides finish. No exchange while staging yards (outside custody slots) are occupied.",
        urls: [
            "https://playsuffragetto.org/",
            "https://boardgamegeek.com/boardgame/127685/suffragetto"
        ],
        bggid: "127685",
        people: [
            { type: "designer", name: "Unknown.", urls: [] },
            { type: "publisher", name: "Women's Social and Political Union"},
            {
                type: "coder",
                name: "Aaron Dalton (Perlkönig)",
                urls: [],
                apid: "124dd3ce-b309-4d14-9c8e-856e56241dfe",
            },
        ],
        categories: [
            "goal>territory",
            "mechanic>move",
            "mechanic>capture",
            "board>shape>rect",
            "board>connect>rect",
            "components>simple>1per",
        ],
        flags: ["experimental", "custom-colours", "no-moves", "custom-randomization", "custom-buttons", "perspective"],
        customizations: [
            { num: 1, player: 1, default: "#007f00", explanation: "Suffragette colour" },
            { num: 2, default: "#0040c0", player: 2, explanation: "Police colour" },
            { num: 3, default: "#ffffff", explanation: "Building fill" },
            { num: 4, default: "#b6b4cc", explanation: "Prison and Hospital columns" },
            { num: 5, default: "#fbe4ee", explanation: "Arena" },
            { num: 6, default: "#fffbe6", explanation: "Approaches" },
            { num: 7, default: "#e1f0e0", explanation: "Prison Yard and Hospital Grounds" },
        ],
    };

    private readonly graph = new SquareGraph(SUFF_WIDTH, SUFF_HEIGHT);

    public numplayers = 2;
    public currplayer: playerid = 1;
    public board!: Map<string, CellContents>;
    public prison: rank[] = [];
    public hospital: rank[] = [];
    public exchange?: ExchangeState;
    public gameover = false;
    public winner: playerid[] = [];
    public variants: string[] = [];
    public stack!: Array<IMoveState>;
    public results: Array<APMoveResult> = [];

    private _partialBoard: Map<string, CellContents> | undefined;
    private _partialResults: APMoveResult[] = [];
    private _points: string[] = [];

    public static clone(obj: SuffragettoGame): SuffragettoGame {
        return Object.assign(new SuffragettoGame(), cloneState(obj) as SuffragettoGame);
    }

    constructor(state?: ISuffragettoState | string) {
        super();
        if (state === undefined) {
            this.stack = [this.freshMoveState()];
        } else {
            if (typeof state === "string") {
                state = JSON.parse(state, reviver) as ISuffragettoState;
            }
            if (state.game !== SuffragettoGame.gameinfo.uid) {
                throw new Error(`The Suffragetto engine cannot load a game of ${state.game}.`);
            }
            this.gameover = state.gameover;
            this.winner = [...state.winner];
            this.variants = [...state.variants];
            this.stack = [...state.stack];
        }
        this.load();
    }

    public coords2algebraic(x: number, y: number): string {
        return this.graph.coords2algebraic(x, y);
    }

    public algebraic2coords(cell: string): [number, number] {
        return this.graph.algebraic2coords(cell);
    }

    private freshMoveState(): IMoveState {
        const board = new Map<string, CellContents>();
        for (const p of STARTING_PIECES) {
            board.set(this.coords2algebraic(p.col, p.row), [p.player, p.leader ? 2 : 1]);
        }
        const prison: rank[] = [];
        const hospital: rank[] = [];
        this.placeCustodyPieces(board, prison, hospital);
        return {
            _version: SuffragettoGame.gameinfo.version,
            _results: [],
            _timestamp: new Date(),
            currplayer: 1,
            board,
            prison,
            hospital,
        };
    }

    private placeCustodyPieces(board: Map<string, CellContents>, prison: rank[], hospital: rank[]): void {
        for (const key of prisonSlotKeys()) {
            board.delete(this.keyToAlg(key));
        }
        for (const key of hospitalSlotKeys()) {
            board.delete(this.keyToAlg(key));
        }
        const prisonSlots = prisonSlotKeys();
        for (let i = 0; i < prison.length; i++) {
            board.set(this.keyToAlg(prisonSlots[i]!), [1, prison[i]!]);
        }
        const hospitalSlots = hospitalSlotKeys();
        for (let i = 0; i < hospital.length; i++) {
            board.set(this.keyToAlg(hospitalSlots[i]!), [2, hospital[i]!]);
        }
    }

    private syncCustodyPieces(): void {
        this.placeCustodyPieces(this.board, this.prison, this.hospital);
    }

    public load(idx = -1): SuffragettoGame {
        if (idx < 0) {
            idx += this.stack.length;
        }
        const state = this.stack[idx];
        if (state === undefined) {
            throw new Error("Invalid Suffragetto stack index.");
        }
        this.currplayer = state.currplayer;
        this.board = new Map(state.board);
        this.prison = [...state.prison];
        this.hospital = [...state.hospital];
        this.exchange = state.exchange === undefined ? undefined : { ...state.exchange };
        this.lastmove = state.lastmove;
        this.results = [...state._results];
        this.syncCustodyPieces();
        this.clearPartial();
        return this;
    }

    private clearPartial(): void {
        this._partialBoard = undefined;
        this._partialResults = [];
        this._points = [];
    }

    /** Lone `*` or trailing `,*` means the next staging click completes a leader placement (`*dest`). */
    private releaseWirePendingLeader(m: string): boolean {
        return m === "*" || m.endsWith(",*");
    }

    private parseReleaseWireForm(m: string): { placements: Array<{ dest: string; rank: rank }>; pendingLeader: boolean } | undefined {
        const pendingLeader = this.releaseWirePendingLeader(m);
        let body = m;
        if (m === "*") {
            body = "";
        } else if (m.endsWith(",*")) {
            body = m.slice(0, -2);
        }
        if (body.length === 0) {
            return { placements: [], pendingLeader };
        }
        const placements = this.parseReleaseWire(body);
        if (placements === undefined) {
            return undefined;
        }
        return { placements, pendingLeader };
    }

    private releaseWireForCommit(m: string): string {
        if (m === "*") {
            return "";
        }
        if (m.endsWith(",*")) {
            return m.slice(0, -2);
        }
        return m;
    }

    private stagingDestTaken(player: playerid, dest: string, wire: string): boolean {
        if (this.board.has(dest)) {
            return true;
        }
        const form = this.parseReleaseWireForm(wire);
        return form !== undefined && form.placements.some(p => p.dest === dest);
    }

    private parseReleaseToken(token: string): { dest: string; rank: rank } | undefined {
        const t = token.trim();
        if (t.length === 0) {
            return undefined;
        }
        if (t.startsWith("*")) {
            const dest = t.slice(1);
            if (dest.length === 0) {
                return undefined;
            }
            return { dest, rank: 2 };
        }
        return { dest: t, rank: 1 };
    }

    private parseReleaseWire(m: string): Array<{ dest: string; rank: rank }> | undefined {
        const parsed: Array<{ dest: string; rank: rank }> = [];
        for (const raw of m.split(",")) {
            const item = this.parseReleaseToken(raw);
            if (item === undefined) {
                return undefined;
            }
            try {
                this.algebraic2coords(item.dest);
            } catch {
                return undefined;
            }
            parsed.push(item);
        }
        return parsed;
    }

    /** Opponent custody counts available to pair with proposer releases of each rank. */
    private opponentCustodyRankStock(ex: ExchangeState): Record<rank, number> {
        const opponent = ex.proposer === 1 ? 2 : 1;
        const bucket = opponent === 1 ? this.prison : this.hospital;
        return {
            1: bucket.filter(p => p === 1).length,
            2: bucket.filter(p => p === 2).length,
        };
    }

    private releaseRankLabel(rank: rank): string {
        return rank === 2
            ? i18next.t("apgames:validation.suffragetto.RELEASE_RANK_LEADER")
            : i18next.t("apgames:validation.suffragetto.RELEASE_RANK_RANK_AND_FILE");
    }

    private proposerReleasedRankCap(ex: ExchangeState): Record<rank, number> {
        const cap: Record<rank, number> = { 1: 0, 2: 0 };
        for (const r of ex.proposerRanks ?? []) {
            cap[r]++;
        }
        return cap;
    }

    private responderExceedsProposerRelease(rank: rank, maxFromProposer: number): IValidationResult {
        const label = this.releaseRankLabel(rank);
        if (maxFromProposer <= 0) {
            return {
                valid: false,
                message: i18next.t("apgames:validation.suffragetto.RELEASE_RESPONDER_NO_PROPOSER_RANK", { rank: label }),
            };
        }
        if (maxFromProposer === 1) {
            return {
                valid: false,
                message: i18next.t("apgames:validation.suffragetto.RELEASE_RESPONDER_OVER_PROPOSER_one", {
                    rank: label,
                }),
            };
        }
        return {
            valid: false,
            message: i18next.t("apgames:validation.suffragetto.RELEASE_RESPONDER_OVER_PROPOSER_other", {
                rank: label,
                count: maxFromProposer,
            }),
        };
    }

    private proposerExceedsOpponentStock(rank: rank, maxAvailable: number): IValidationResult {
        const label = this.releaseRankLabel(rank);
        if (maxAvailable <= 0) {
            return {
                valid: false,
                message: i18next.t("apgames:validation.suffragetto.RELEASE_OPPONENT_STOCK_zero", { rank: label }),
            };
        }
        if (maxAvailable === 1) {
            return {
                valid: false,
                message: i18next.t("apgames:validation.suffragetto.RELEASE_OPPONENT_STOCK_one", { rank: label }),
            };
        }
        return {
            valid: false,
            message: i18next.t("apgames:validation.suffragetto.RELEASE_OPPONENT_STOCK_other", {
                rank: label,
                count: maxAvailable,
            }),
        };
    }

    private yardOccupied(): boolean {
        const custodySlots = new Set([...prisonSlotKeys(), ...hospitalSlotKeys()]);
        for (const key of [...yardCellsFor(1), ...yardCellsFor(2)]) {
            if (custodySlots.has(key)) {
                continue;
            }
            if (this.board.has(this.keyToAlg(key))) {
                return true;
            }
        }
        return false;
    }

    private exchangeEligible(): boolean {
        return (
            !this.gameover &&
            this.exchange === undefined &&
            this.prison.length >= 12 &&
            this.hospital.length >= 12 &&
            !this.yardOccupied() &&
            this.maxExchangePairs() >= 1
        );
    }

    private maxExchangePairs(): number {
        let pairs = 0;
        for (const r of [1, 2] as const) {
            pairs += Math.min(
                this.prison.filter(p => p === r).length,
                this.hospital.filter(p => p === r).length,
            );
        }
        return Math.min(pairs, 6);
    }

    private stagingCellKeys(player: playerid): string[] {
        const custodySlots = new Set([...prisonSlotKeys(), ...hospitalSlotKeys()]);
        return yardCellsFor(player).filter(k => !custodySlots.has(k));
    }

    private isStagingAlg(player: playerid, cell: string): boolean {
        const [col, row] = this.algebraic2coords(cell);
        return this.stagingCellKeys(player).includes(`${col},${row}`);
    }

    private releaseCustodyAlg(player: playerid, cell: string): boolean {
        const [col, row] = this.algebraic2coords(cell);
        const pc = this.board.get(cell);
        if (pc === undefined || pc[0] !== player) {
            return false;
        }
        if (player === 1) {
            return isPrisonCustody(col, row);
        }
        return isHospitalCustody(col, row);
    }

    private releaseActor(): playerid | undefined {
        const ex = this.exchange;
        if (ex === undefined) {
            return undefined;
        }
        if (ex.step === "releaseProposer") {
            return ex.proposer;
        }
        if (ex.step === "releaseOpponent") {
            return ex.proposer === 1 ? 2 : 1;
        }
        return undefined;
    }

    private validateStagingRelease(m: string, player: playerid): IValidationResult {
        const ex = this.exchange;
        const actor = this.releaseActor();
        if (ex === undefined || actor !== player || this.currplayer !== player) {
            return { valid: false, message: i18next.t("apgames:validation.suffragetto.INVALID_MOVE") };
        }
        const form = this.parseReleaseWireForm(m);
        if (form === undefined) {
            return { valid: false, message: i18next.t("apgames:validation.suffragetto.INVALID_MOVE") };
        }
        const { placements, pendingLeader } = form;
        if (placements.length === 0 && !pendingLeader) {
            return { valid: false, message: i18next.t("apgames:validation.suffragetto.INVALID_MOVE") };
        }
        if (placements.length > ex.count) {
            return { valid: false, message: i18next.t("apgames:validation.suffragetto.INVALID_MOVE") };
        }
        const dests = new Set<string>();
        const prison = [...this.prison];
        const hospital = [...this.hospital];
        const board = new Map(this.board);
        const stock = (): Record<rank, number> => ({
            1: (player === 1 ? prison : hospital).filter(p => p === 1).length,
            2: (player === 1 ? prison : hospital).filter(p => p === 2).length,
        });
        const proposerSideCap =
            ex.step === "releaseProposer" ? this.opponentCustodyRankStock(ex) : undefined;
        const proposerSideCapMax = proposerSideCap === undefined ? undefined : { ...proposerSideCap };
        const responderCap =
            ex.step === "releaseOpponent" ? this.proposerReleasedRankCap(ex) : undefined;
        const responderCapMax = responderCap === undefined ? undefined : { ...responderCap };
        for (const { dest, rank } of placements) {
            if (dests.has(dest)) {
                return { valid: false, message: i18next.t("apgames:validation.suffragetto.INVALID_MOVE") };
            }
            dests.add(dest);
            if (board.has(dest) || !this.isStagingAlg(player, dest)) {
                return { valid: false, message: i18next.t("apgames:validation.suffragetto.INVALID_MOVE") };
            }
            const counts = stock();
            if (counts[rank] <= 0) {
                return { valid: false, message: i18next.t("apgames:validation.suffragetto.INVALID_MOVE") };
            }
            if (proposerSideCap !== undefined && proposerSideCapMax !== undefined) {
                if (proposerSideCap[rank] <= 0) {
                    return this.proposerExceedsOpponentStock(rank, proposerSideCapMax[rank]);
                }
                proposerSideCap[rank]--;
            }
            if (rank === 2 && responderCap !== undefined && responderCapMax !== undefined) {
                if (responderCap[2] <= 0) {
                    return this.responderExceedsProposerRelease(2, responderCapMax[2]);
                }
                responderCap[2]--;
            }
            if (!this.simulatePopCustodyOfRank(player, rank, board, prison, hospital)) {
                return { valid: false, message: i18next.t("apgames:validation.suffragetto.INVALID_MOVE") };
            }
            board.set(dest, [player, rank]);
        }
        if (pendingLeader) {
            const counts = stock();
            if (counts[2] <= 0) {
                return { valid: false, message: i18next.t("apgames:validation.suffragetto.INVALID_MOVE") };
            }
            if (proposerSideCap !== undefined && proposerSideCapMax !== undefined && proposerSideCap[2] <= 0) {
                return this.proposerExceedsOpponentStock(2, proposerSideCapMax[2]);
            }
            if (responderCap !== undefined && responderCapMax !== undefined && responderCap[2] <= 0) {
                return this.responderExceedsProposerRelease(2, responderCapMax[2]);
            }
        }
        if (placements.length < ex.count || pendingLeader) {
            return {
                valid: true,
                complete: -1,
                canrender: true,
                message: i18next.t("apgames:validation.suffragetto.RELEASE_PARTIAL"),
            };
        }
        return {
            valid: true,
            complete: 1,
            canrender: true,
            message: i18next.t("apgames:validation._general.VALID_MOVE"),
        };
    }

    private findCustodyAlgOfRank(
        player: playerid,
        rank: rank,
        board: Map<string, CellContents>,
    ): string | undefined {
        const slots = player === 1 ? prisonSlotKeys() : hospitalSlotKeys();
        for (const key of slots) {
            const from = this.keyToAlg(key);
            const pc = board.get(from);
            if (pc !== undefined && pc[0] === player && pc[1] === rank) {
                return from;
            }
        }
        return undefined;
    }

    private simulatePopCustodyOfRank(
        player: playerid,
        rank: rank,
        board: Map<string, CellContents>,
        prison: rank[],
        hospital: rank[],
    ): boolean {
        const bucket = player === 1 ? prison : hospital;
        let idx = -1;
        for (let i = 0; i < bucket.length; i++) {
            if (bucket[i] === rank) {
                idx = i;
                break;
            }
        }
        if (idx === -1) {
            return false;
        }
        const from = this.findCustodyAlgOfRank(player, rank, board);
        if (from === undefined) {
            return false;
        }
        bucket.splice(idx, 1);
        board.delete(from);
        return true;
    }

    private popCustodyOfRank(player: playerid, rank: rank): string {
        const bucket = player === 1 ? this.prison : this.hospital;
        let idx = -1;
        for (let i = 0; i < bucket.length; i++) {
            if (bucket[i] === rank) {
                idx = i;
                break;
            }
        }
        if (idx === -1) {
            throw new UserFacingError("VALIDATION_GENERAL", i18next.t("apgames:validation.suffragetto.INVALID_MOVE"));
        }
        const from = this.findCustodyAlgOfRank(player, rank, this.board);
        if (from === undefined) {
            throw new UserFacingError("VALIDATION_GENERAL", i18next.t("apgames:validation.suffragetto.INVALID_MOVE"));
        }
        bucket.splice(idx, 1);
        this.board.delete(from);
        return from;
    }

    private commitStagingReleaseBatch(m: string, player: playerid): void {
        const commitWire = this.releaseWireForCommit(m);
        const placements = this.parseReleaseWire(commitWire);
        const ex = this.exchange!;
        if (placements === undefined || placements.length !== ex.count) {
            throw new UserFacingError("VALIDATION_GENERAL", i18next.t("apgames:validation.suffragetto.INVALID_MOVE"));
        }
        const ranks: rank[] = [];
        for (const { dest, rank } of placements) {
            const from = this.popCustodyOfRank(player, rank);
            this.board.set(dest, [player, rank]);
            ranks.push(rank);
            this.results.push({ type: "remove", where: from });
            this.results.push({ type: "place", who: player, where: dest, what: TOKEN_RANK[rank], how: "release" });
        }
        this.syncCustodyPieces();
        if (ex.step === "releaseProposer") {
            ex.proposerRanks = ranks;
            ex.step = "releaseOpponent";
            ex.opponentRanks = [];
            this.currplayer = ex.proposer === 1 ? 2 : 1;
        } else {
            ex.opponentRanks = ranks;
            ex.step = "boardOnly";
            this.currplayer = ex.proposer;
        }
    }

    private cellFromAlgebraic(cell: string): [number, number] {
        const [col, row] = this.algebraic2coords(cell);
        return [col, row];
    }

    private voluntaryCellOk(player: playerid, col: number, row: number): boolean {
        if (isPrisonCustody(col, row) || isHospitalCustody(col, row)) {
            return false;
        }
        if (isHoldingYard(col, row)) {
            return false;
        }
        if (ownHallForbidden(player, col, row)) {
            return false;
        }
        return true;
    }

    private lockedInOpponentBuilding(player: playerid, from: string): boolean {
        const [col, row] = this.cellFromAlgebraic(from);
        return opponentBuilding(player, col, row);
    }

    private stepDirection(
        from: string,
        to: string,
    ): { mid?: string; diagonal: boolean; hop: boolean } | undefined {
        const [x1, y1] = this.algebraic2coords(from);
        const [x2, y2] = this.algebraic2coords(to);
        const dx = x2 - x1;
        const dy = y2 - y1;
        const adx = Math.abs(dx);
        const ady = Math.abs(dy);
        if (adx > 2 || ady > 2 || (adx === 0 && ady === 0)) {
            return undefined;
        }
        if (adx > 1 || ady > 1) {
            if (adx !== ady && (adx === 0 || ady === 0)) {
                // orth hop or step
            } else if (adx !== ady) {
                return undefined;
            }
        }
        const diagonal = adx === 1 && ady === 1;
        const hop = adx === 2 || ady === 2;
        if (!hop) {
            return { diagonal, hop: false };
        }
        const mx = x1 + dx / 2;
        const my = y1 + dy / 2;
        return { mid: this.coords2algebraic(mx, my), diagonal: adx === 2 && ady === 2, hop: true };
    }

    private canCaptureHop(
        mover: playerid,
        moverRank: rank,
        victim: CellContents,
        victimCell: string,
        diagonal: boolean,
    ): boolean {
        const [vc, vr] = this.cellFromAlgebraic(victimCell);
        if (!isArena(vc, vr)) {
            return false;
        }
        if (victim[0] === mover) {
            return false;
        }
        if (moverRank === 1) {
            return diagonal;
        }
        return true;
    }

    private applyLeg(
        board: Map<string, CellContents>,
        prison: rank[],
        hospital: rank[],
        player: playerid,
        from: string,
        to: string,
        results: APMoveResult[],
    ): boolean {
        const step = this.stepDirection(from, to);
        if (step === undefined) {
            return false;
        }
        const piece = board.get(from);
        if (piece === undefined || piece[0] !== player) {
            return false;
        }
        const [tc, tr] = this.cellFromAlgebraic(to);
        if (!this.voluntaryCellOk(player, tc, tr)) {
            return false;
        }
        if (this.lockedInOpponentBuilding(player, from) && !opponentBuilding(player, tc, tr)) {
            return false;
        }
        if (board.has(to)) {
            return false;
        }
        if (!step.hop) {
            if (!this.graph.neighbours(from).includes(to)) {
                return false;
            }
            board.delete(from);
            board.set(to, piece);
            results.push({ type: "move", from, to });
            return true;
        }
        const mid = step.mid;
        if (mid === undefined) {
            return false;
        }
        const midPiece = board.get(mid);
        if (midPiece === undefined) {
            return false;
        }
        let captured = false;
        if (midPiece[0] !== player) {
            if (!this.canCaptureHop(player, piece[1], midPiece, mid, step.diagonal)) {
                // non-capturing hop over enemy
            } else {
                captured = true;
                board.delete(mid);
                const bucket = midPiece[0] === 1 ? prison : hospital;
                bucket.push(midPiece[1]);
            }
        }
        board.delete(from);
        board.set(to, piece);
        results.push({ type: "move", from, to, how: captured ? "jump" : "hop" });
        if (captured) {
            results.push({ type: "capture", where: mid });
        }
        return true;
    }

    private static readonly BOARD_MOVE_LEG_SEP = /[-x]/;

    private parseBoardMoveCells(m: string): string[] {
        return m.split(SuffragettoGame.BOARD_MOVE_LEG_SEP).filter(c => c.length > 0);
    }

    private boardWireHasLegs(m: string): boolean {
        return SuffragettoGame.BOARD_MOVE_LEG_SEP.test(m);
    }

    private boardMovePlayer(): playerid {
        if (this.exchange?.step === "denied" || this.exchange?.step === "boardOnly") {
            return this.exchange.proposer;
        }
        return this.currplayer;
    }

    private boardAfterWirePrefix(
        cells: string[],
        player: playerid,
    ): { board: Map<string, CellContents>; prison: rank[]; hospital: rank[] } | undefined {
        if (cells.length < 2) {
            return { board: this.board, prison: this.prison, hospital: this.hospital };
        }
        const prefix = this.simulatePath(cells, player, this.board, this.prison, this.hospital);
        if (!prefix.ok) {
            return undefined;
        }
        return { board: prefix.board, prison: prefix.prison, hospital: prefix.hospital };
    }

    private appendBoardLeg(wire: string, to: string, player: playerid): string {
        const cells = this.parseBoardMoveCells(wire);
        const from = cells[cells.length - 1]!;
        const state = this.boardAfterWirePrefix(cells, player);
        if (state === undefined) {
            return `${wire}-${to}`;
        }
        const scratch = this.simulatePath([from, to], player, state.board, state.prison, state.hospital);
        const captures = scratch.ok && scratch.results.some(r => r.type === "capture");
        return `${wire}${captures ? "x" : "-"}${to}`;
    }

    private wireSeparatorsMatchLegs(m: string, cells: string[], player: playerid): boolean {
        if (cells.length < 2) {
            return true;
        }
        const seps = [...m.matchAll(/[-x]/g)].map(match => match[0]);
        if (seps.length !== cells.length - 1) {
            return false;
        }
        let rebuilt = cells[0]!;
        const board = new Map(this.board);
        const prison = [...this.prison];
        const hospital = [...this.hospital];
        for (let i = 0; i < cells.length - 1; i++) {
            const from = cells[i]!;
            const to = cells[i + 1]!;
            const sep = seps[i]!;
            if (sep !== "x" && sep !== "-") {
                return false;
            }
            const results: APMoveResult[] = [];
            if (!this.applyLeg(board, prison, hospital, player, from, to, results)) {
                return false;
            }
            const captures = results.some(r => r.type === "capture");
            if (sep !== (captures ? "x" : "-")) {
                return false;
            }
            rebuilt += sep + to;
        }
        return rebuilt === m;
    }

    private simulatePath(
        cells: string[],
        player: playerid,
        board0: Map<string, CellContents>,
        prison0: rank[],
        hospital0: rank[],
    ): { ok: boolean; board: Map<string, CellContents>; prison: rank[]; hospital: rank[]; results: APMoveResult[] } {
        const board = new Map(board0);
        const prison = [...prison0];
        const hospital = [...hospital0];
        const results: APMoveResult[] = [];
        for (let i = 1; i < cells.length; i++) {
            if (!this.applyLeg(board, prison, hospital, player, cells[i - 1]!, cells[i]!, results)) {
                return { ok: false, board, prison, hospital, results };
            }
        }
        return { ok: true, board, prison, hospital, results };
    }

    private nextDestinations(
        board: Map<string, CellContents>,
        prison: rank[],
        hospital: rank[],
        player: playerid,
        from: string,
    ): string[] {
        const outs: string[] = [];
        const piece = board.get(from);
        if (piece === undefined || piece[0] !== player) {
            return outs;
        }
        const [fx, fy] = this.algebraic2coords(from);
        const dirs: Array<[number, number]> = [
            [0, -1],
            [1, -1],
            [1, 0],
            [1, 1],
            [0, 1],
            [-1, 1],
            [-1, 0],
            [-1, -1],
        ];
        for (const [dx, dy] of dirs) {
            for (const dist of [1, 2] as const) {
                const tx = fx + dx * dist;
                const ty = fy + dy * dist;
                if (tx < 0 || ty < 0 || tx >= SUFF_WIDTH || ty >= SUFF_HEIGHT) {
                    continue;
                }
                const to = this.coords2algebraic(tx, ty);
                const scratch = this.simulatePath([from, to], player, board, prison, hospital);
                if (scratch.ok) {
                    outs.push(to);
                }
            }
        }
        return [...new Set(outs)].sort();
    }

    private legIsHop(from: string, to: string): boolean {
        return this.stepDirection(from, to)?.hop === true;
    }

    /** One turn is either a single adjacent step or a chain of hops — not both. */
    private pathModeOk(cells: string[]): boolean {
        if (cells.length < 2) {
            return true;
        }
        let sawHop = false;
        let sawPlain = false;
        for (let i = 1; i < cells.length; i++) {
            if (this.legIsHop(cells[i - 1]!, cells[i]!)) {
                sawHop = true;
            } else {
                sawPlain = true;
            }
        }
        if (sawHop && sawPlain) {
            return false;
        }
        if (sawPlain && cells.length > 2) {
            return false;
        }
        return true;
    }

    private nextHopDestinations(
        board: Map<string, CellContents>,
        prison: rank[],
        hospital: rank[],
        player: playerid,
        from: string,
        excludeBackTo?: string,
    ): string[] {
        const outs: string[] = [];
        const piece = board.get(from);
        if (piece === undefined || piece[0] !== player) {
            return outs;
        }
        const [fx, fy] = this.algebraic2coords(from);
        const dirs: Array<[number, number]> = [
            [0, -1],
            [1, -1],
            [1, 0],
            [1, 1],
            [0, 1],
            [-1, 1],
            [-1, 0],
            [-1, -1],
        ];
        for (const [dx, dy] of dirs) {
            const mx = fx + dx;
            const my = fy + dy;
            const tx = fx + dx * 2;
            const ty = fy + dy * 2;
            if (tx < 0 || ty < 0 || tx >= SUFF_WIDTH || ty >= SUFF_HEIGHT) {
                continue;
            }
            const mid = this.coords2algebraic(mx, my);
            if (!board.has(mid)) {
                continue;
            }
            const to = this.coords2algebraic(tx, ty);
            if (excludeBackTo !== undefined && to === excludeBackTo) {
                continue;
            }
            const scratch = this.simulatePath([from, to], player, board, prison, hospital);
            if (scratch.ok) {
                outs.push(to);
            }
        }
        return [...new Set(outs)].sort();
    }

    private moveContinuationDestinations(
        board: Map<string, CellContents>,
        prison: rank[],
        hospital: rank[],
        player: playerid,
        cells: string[],
    ): string[] {
        if (cells.length < 2) {
            return [];
        }
        const lastFrom = cells[cells.length - 2]!;
        const land = cells[cells.length - 1]!;
        if (!this.legIsHop(lastFrom, land)) {
            return [];
        }
        return this.nextHopDestinations(board, prison, hospital, player, land, lastFrom);
    }

    private countWin(player: playerid, board: Map<string, CellContents>): number {
        let n = 0;
        for (const [cell, [owner]] of board) {
            if (owner !== player) {
                continue;
            }
            const [col, row] = this.cellFromAlgebraic(cell);
            if (opponentBuilding(player, col, row)) {
                n++;
            }
        }
        return n;
    }

    private validateBoardMove(m: string, player: playerid): IValidationResult {
        const cells = this.parseBoardMoveCells(m);
        if (cells.length === 0) {
            return {
                valid: true,
                complete: -1,
                canrender: true,
                message: i18next.t("apgames:validation.suffragetto.INITIAL_INSTRUCTIONS"),
            };
        }
        const start = cells[0]!;
        const startPiece = this.board.get(start);
        if (startPiece === undefined || startPiece[0] !== player) {
            return {
                valid: false,
                message: i18next.t("apgames:validation.suffragetto.NOT_YOUR_PIECE"),
            };
        }
        if (cells.length === 1) {
            const cont = this.nextDestinations(this.board, this.prison, this.hospital, player, start);
            if (cont.length === 0) {
                return { valid: false, message: i18next.t("apgames:validation.suffragetto.INVALID_MOVE") };
            }
            return {
                valid: true,
                complete: -1,
                canrender: true,
                message: i18next.t("apgames:validation.suffragetto.SELECT_DESTINATION"),
            };
        }
        if (!this.pathModeOk(cells)) {
            return { valid: false, message: i18next.t("apgames:validation.suffragetto.INVALID_MOVE") };
        }
        const sim = this.simulatePath(cells, player, this.board, this.prison, this.hospital);
        if (!sim.ok) {
            return { valid: false, message: i18next.t("apgames:validation.suffragetto.INVALID_MOVE") };
        }
        if (!this.wireSeparatorsMatchLegs(m, cells, player)) {
            return { valid: false, message: i18next.t("apgames:validation.suffragetto.INVALID_MOVE") };
        }
        const cont = this.moveContinuationDestinations(sim.board, sim.prison, sim.hospital, player, cells);
        if (cont.length > 0) {
            return {
                valid: true,
                complete: 0,
                canrender: true,
                message: i18next.t("apgames:validation.suffragetto.CONTINUE_HOP"),
            };
        }
        return {
            valid: true,
            complete: 1,
            canrender: true,
            message: i18next.t("apgames:validation._general.VALID_MOVE"),
        };
    }

    public validateMove(m: string): IValidationResult {
        if (this.gameover) {
            return { valid: false, message: i18next.t("apgames:validation._general.MOVES_GAMEOVER") };
        }
        m = m.toLowerCase().replace(/\s+/g, "");
        if (m === "") {
            if (this.exchange?.step === "response" && this.currplayer !== this.exchange.proposer) {
                return {
                    valid: true,
                    complete: -1,
                    message: i18next.t("apgames:validation.suffragetto.EXCHANGE_RESPONSE"),
                };
            }
            if (this.exchange?.step === "denied" && this.currplayer === this.exchange.proposer) {
                return {
                    valid: true,
                    complete: -1,
                    canrender: true,
                    message: i18next.t("apgames:validation.suffragetto.DENIED_BOARD_ONLY"),
                };
            }
            if (this.exchange?.step === "boardOnly" && this.currplayer === this.exchange.proposer) {
                return {
                    valid: true,
                    complete: -1,
                    canrender: true,
                    message: i18next.t("apgames:validation.suffragetto.AFTER_EXCHANGE_BOARD"),
                };
            }
            const releaseActor = this.releaseActor();
            if (releaseActor !== undefined && this.currplayer === releaseActor) {
                return {
                    valid: true,
                    complete: -1,
                    message: i18next.t("apgames:validation.suffragetto.RELEASE_STAGING"),
                };
            }
            return {
                valid: true,
                complete: -1,
                canrender: true,
                message: i18next.t("apgames:validation.suffragetto.INITIAL_INSTRUCTIONS"),
            };
        }
        const offer = /^exchange([1-6])$/.exec(m);
        if (m === "exchange") {
            if (!this.exchangeEligible()) {
                return { valid: false, message: i18next.t("apgames:validation.suffragetto.INVALID_MOVE") };
            }
            return {
                valid: true,
                complete: -1,
                message: i18next.t("apgames:validation.suffragetto.EXCHANGE_COUNT"),
            };
        }
        if (offer !== null) {
            const count = parseInt(offer[1]!, 10);
            if (!this.exchangeEligible() || count > this.maxExchangePairs()) {
                return { valid: false, message: i18next.t("apgames:validation.suffragetto.INVALID_MOVE") };
            }
            return { valid: true, complete: 1, message: i18next.t("apgames:validation._general.VALID_MOVE") };
        }
        if (m === "exchange-accept" || m === "exchange-deny") {
            const ex = this.exchange;
            if (ex === undefined || ex.step !== "response" || this.currplayer === ex.proposer) {
                return { valid: false, message: i18next.t("apgames:validation.suffragetto.INVALID_MOVE") };
            }
            return { valid: true, complete: 1, message: i18next.t("apgames:validation._general.VALID_MOVE") };
        }
        const ex = this.exchange;
        if (ex !== undefined) {
            if (ex.step === "response") {
                return { valid: false, message: i18next.t("apgames:validation.suffragetto.EXCHANGE_RESPONSE") };
            }
            if (ex.step === "releaseProposer" || ex.step === "releaseOpponent") {
                return this.validateStagingRelease(m, this.currplayer);
            }
            if (ex.step === "denied" || ex.step === "boardOnly") {
                if (this.currplayer !== ex.proposer) {
                    return { valid: false, message: i18next.t("apgames:validation.suffragetto.WAIT_OPPONENT") };
                }
                return this.validateBoardMove(m, ex.proposer);
            }
        }
        return this.validateBoardMove(m, this.currplayer);
    }

    public getButtons(): ICustomButton[] {
        if (this.gameover) {
            return [];
        }
        if (this.exchange?.step === "response" && this.currplayer !== this.exchange.proposer) {
            const accept = this.validateMove("exchange-accept");
            if (accept.valid && accept.complete === 1) {
                return [
                    { label: "apgames:buttons.suffragetto.EXCHANGE_ACCEPT", move: "exchange-accept" },
                    { label: "apgames:buttons.suffragetto.EXCHANGE_DENY", move: "exchange-deny" },
                ];
            }
        }
        if (this.exchange === undefined && this.exchangeEligible()) {
            const offer = this.validateMove("exchange");
            if (offer.valid && offer.complete === -1) {
                return [{ label: "apgames:buttons.suffragetto.EXCHANGE_OFFER", move: "exchange " }];
            }
        }
        return [];
    }

    /** Keep partial-move dots when a click fails but the previous wire is still a valid preview prefix. */
    private clickResultPreservingPartial(result: IClickResult, wireBefore: string): IClickResult {
        if (wireBefore === "") {
            return result;
        }
        const pending = this.validateMove(wireBefore);
        if (pending.valid && pending.canrender) {
            result.move = wireBefore;
            result.canrender = true;
            result.complete = pending.complete;
        }
        return result;
    }

    public handleClick(move: string, row: number, col: number): IClickResult {
        try {
            const m = move.toLowerCase().replace(/\s+/g, "");
            const cell = this.coords2algebraic(col, row);
            const releaseActor = this.releaseActor();
            if (releaseActor !== undefined && this.currplayer === releaseActor) {
                const occ = this.board.get(cell);
                if (
                    occ !== undefined &&
                    occ[0] === releaseActor &&
                    this.releaseCustodyAlg(releaseActor, cell)
                ) {
                    const pending = this.releaseWirePendingLeader(m);
                    const next =
                        occ[1] === 2
                            ? pending
                                ? m
                                : m === ""
                                  ? "*"
                                  : `${m},*`
                            : m === "*"
                              ? ""
                              : m.replace(/,\*$/, "");
                    const v = this.validateMove(next) as IClickResult;
                    if (!v.valid) {
                        return this.clickResultPreservingPartial({ ...v, move }, m);
                    }
                    v.move = next;
                    return v;
                }
                if (this.isStagingAlg(releaseActor, cell) && !this.stagingDestTaken(releaseActor, cell, m)) {
                    const pendingLeader = this.releaseWirePendingLeader(m);
                    const base = m === "*" ? "" : pendingLeader ? m.slice(0, -2) : m;
                    const token = pendingLeader ? `*${cell}` : cell;
                    const next = base === "" ? token : `${base},${token}`;
                    const v = this.validateMove(next) as IClickResult;
                    if (!v.valid) {
                        return this.clickResultPreservingPartial({ ...v, move }, m);
                    }
                    v.move = next;
                    return v;
                }
                return this.clickResultPreservingPartial(
                    { valid: false, move, message: i18next.t("apgames:validation._general.UNKNOWN_CLICK") },
                    m,
                );
            }
            const occupant = this.board.get(cell);
            if (occupant !== undefined && occupant[0] !== this.currplayer) {
                return this.clickResultPreservingPartial(
                    {
                        valid: false,
                        move,
                        message: i18next.t("apgames:validation._general.UNCONTROLLED"),
                    },
                    m,
                );
            }
            const mover = this.boardMovePlayer();
            let newmove = "";
            if (m === "") {
                if (occupant !== undefined && occupant[0] === this.currplayer) {
                    newmove = cell;
                } else {
                    return { valid: false, move, message: i18next.t("apgames:validation._general.UNKNOWN_CLICK") };
                }
            } else if (this.boardWireHasLegs(m)) {
                if (occupant !== undefined && occupant[0] === this.currplayer) {
                    newmove = cell;
                } else {
                    newmove = this.appendBoardLeg(m, cell, mover);
                }
            } else {
                const startOcc = this.board.get(m);
                if (occupant !== undefined && occupant[0] === this.currplayer && cell !== m) {
                    newmove = cell;
                } else if (startOcc !== undefined && startOcc[0] === this.currplayer) {
                    newmove = this.appendBoardLeg(m, cell, mover);
                } else {
                    newmove = cell;
                }
            }
            const v = this.validateMove(newmove) as IClickResult;
            if (!v.valid) {
                return this.clickResultPreservingPartial({ ...v, move }, m);
            }
            v.move = newmove;
            return v;
        } catch {
            return { valid: false, move, message: i18next.t("apgames:validation._general.UNKNOWN_CLICK") };
        }
    }

    private keyToAlg(key: string): string {
        const [col, row] = parseCellKey(key);
        return this.coords2algebraic(col, row);
    }

    public move(m: string, { trusted = false, partial = false } = {}): SuffragettoGame {
        if (this.gameover && !partial) {
            throw new UserFacingError("MOVES_GAMEOVER", i18next.t("apgames:validation._general.MOVES_GAMEOVER"));
        }
        m = m.toLowerCase().replace(/\s+/g, "");
        if (!trusted && m.length > 0) {
            const v = this.validateMove(m);
            if (!v.valid) {
                throw new UserFacingError("VALIDATION_GENERAL", v.message);
            }
            if (partial && !v.canrender && v.complete === -1) {
                return this;
            }
        }
        if (partial) {
            this.applyPartial(m);
            return this;
        }
        this.clearPartial();
        if (m.length === 0) {
            return this;
        }
        this.results = [];
        const offer = /^exchange([1-6])$/.exec(m);
        if (offer !== null) {
            const count = parseInt(offer[1]!, 10);
            this.exchange = { proposer: this.currplayer, step: "response", count };
            this.results.push({ type: "button", who: this.currplayer, why: `exchange-offer:${count}` });
            this.currplayer = this.currplayer === 1 ? 2 : 1;
            this.lastmove = m;
            this.saveState();
            return this;
        }
        if (m === "exchange-accept") {
            const ex = this.exchange!;
            const proposer = ex.proposer;
            this.exchange = {
                proposer,
                step: "releaseProposer",
                count: ex.count,
                proposerRanks: [],
            };
            this.results.push({ type: "button", who: this.currplayer, why: `exchange-accept:${ex.count}` });
            this.currplayer = proposer;
            this.lastmove = m;
            this.saveState();
            return this;
        }
        if (m === "exchange-deny") {
            const proposer = this.exchange!.proposer;
            this.exchange = { proposer, step: "denied", count: this.exchange!.count };
            this.results.push({ type: "button", who: this.currplayer, why: "exchange-deny" });
            this.currplayer = proposer;
            this.lastmove = m;
            this.saveState();
            return this;
        }
        const releaseActor = this.releaseActor();
        if (releaseActor !== undefined && this.currplayer === releaseActor) {
            this.commitStagingReleaseBatch(m, releaseActor);
            this.lastmove = m;
            this.saveState();
            return this;
        }
        const actor = this.currplayer;
        const cells = this.parseBoardMoveCells(m);
        const sim = this.simulatePath(cells, actor, this.board, this.prison, this.hospital);
        if (!sim.ok) {
            throw new UserFacingError("VALIDATION_GENERAL", i18next.t("apgames:validation.suffragetto.INVALID_MOVE"));
        }
        if (!this.wireSeparatorsMatchLegs(m, cells, actor)) {
            throw new UserFacingError("VALIDATION_GENERAL", i18next.t("apgames:validation.suffragetto.INVALID_MOVE"));
        }
        this.board = sim.board;
        this.prison = sim.prison;
        this.hospital = sim.hospital;
        this.syncCustodyPieces();
        this.results.push(...sim.results);
        if (this.exchange !== undefined) {
            this.exchange = undefined;
        }
        const winCount = this.countWin(actor, this.board);
        if (winCount >= 6) {
            this.gameover = true;
            this.winner = [actor];
            this.results.push({ type: "eog" });
            this.results.push({ type: "winners", players: [actor] });
        }
        this.lastmove = m;
        this.currplayer = actor === 1 ? 2 : 1;
        this.saveState();
        return this;
    }

    private applyReleasePartial(m: string, player: playerid): void {
        const form = this.parseReleaseWireForm(m);
        if (form === undefined) {
            this._partialBoard = undefined;
            return;
        }
        const prison = [...this.prison];
        const hospital = [...this.hospital];
        const board = new Map(this.board);
        const partialResults: APMoveResult[] = [];
        for (const { dest, rank } of form.placements) {
            if (!this.simulatePopCustodyOfRank(player, rank, board, prison, hospital)) {
                this._partialBoard = undefined;
                return;
            }
            board.set(dest, [player, rank]);
            partialResults.push({ type: "place", who: player, where: dest, what: TOKEN_RANK[rank], how: "release" });
        }
        this.placeCustodyPieces(board, prison, hospital);
        this._partialBoard = board;
        this._partialResults = partialResults;
        this._points = [];
    }

    private applyPartial(m: string): void {
        if (m.length === 0) {
            this.clearPartial();
            return;
        }
        const releaseActor = this.releaseActor();
        if (releaseActor !== undefined && this.currplayer === releaseActor) {
            const v = this.validateMove(m);
            if (!v.valid || !v.canrender) {
                this._partialBoard = undefined;
                return;
            }
            this.applyReleasePartial(m, releaseActor);
            return;
        }
        const v = this.validateMove(m);
        if (!v.valid || !v.canrender) {
            return;
        }
        const cells = this.parseBoardMoveCells(m);
        const player = this.boardMovePlayer();
        if (cells.length === 1) {
            this._partialBoard = undefined;
            this._partialResults = [];
            this._points = this.nextDestinations(this.board, this.prison, this.hospital, player, cells[0]!);
            return;
        }
        const sim = this.simulatePath(cells, player, this.board, this.prison, this.hospital);
        if (!sim.ok) {
            return;
        }
        this._partialBoard = sim.board;
        this._partialResults = sim.results;
        this._points = this.moveContinuationDestinations(sim.board, sim.prison, sim.hospital, player, cells);
    }

    private pstrKey(owner: playerid, r: rank): string {
        if (owner === 1) {
            return r === 2 ? "b" : "a";
        }
        return r === 2 ? "y" : "x";
    }

    public getPlayerColour(p: playerid): number | Colourfuncs {
        if (p === 1) {
            return COLOUR_P1;
        }
        return 2;
    }

    /** `fromCol` → `toCol` along `row` (use j→h for right-to-left across the building). */
    private labelRowSpan(row: number, fromCol: number, toCol: number): [RowCol, RowCol] {
        return [{ row, col: fromCol }, { row, col: toCol }];
    }

    /** Midlines across inclusive grid rows on one file (fractional edges). */
    private labelColSpan(col: number, row0: number, row1: number, towardLowerRank = false): [RowCol, RowCol] {
        const a = { row: row0, col };
        const b = { row: row1, col };
        return towardLowerRank ? [b, a] : [a, b];
    }

    private labelMarkers(): MarkerLabel[] {
        const labelFont = 'font-family: "Brush Script MT", "Segoe Script", "Lucida Handwriting", cursive';
        const seg = (textKey: string, points: [RowCol, RowCol]): MarkerLabel => ({
            type: "label",
            belowGrid: true,
            label: this.neutralAreaLabel(textKey),
            points,
            size: 40,
            font: labelFont,
            colour: COLOUR_LABEL,
        });
        /** h–j building: full outer width so path-following text is not clipped at the ends. */
        const buildLo = 7;
        const buildHi = 10;
        const padRow = 0.35;
        return [
            seg("apgames:validation.suffragetto.LABEL_ALBERT", this.labelRowSpan(13.85, buildHi, buildLo)),
            seg("apgames:validation.suffragetto.LABEL_HALL", this.labelRowSpan(12.85, buildHi, buildLo)),
            seg("apgames:validation.suffragetto.LABEL_HOUSE_OF", this.labelRowSpan(3.15, buildLo, buildHi)),
            seg("apgames:validation.suffragetto.LABEL_COMMONS", this.labelRowSpan(4.15, buildLo, buildHi)),
            seg("apgames:validation.suffragetto.LABEL_ARENA", this.labelRowSpan(9.85, buildHi, buildLo)),
            seg("apgames:validation.suffragetto.LABEL_ARENA", this.labelRowSpan(7.15, buildLo, buildHi)),
            seg("apgames:validation.suffragetto.LABEL_PRISON_YARD", this.labelColSpan(1.15, 11.5 - padRow, 16.5 + padRow, true)),
            seg("apgames:validation.suffragetto.LABEL_HOSPITAL_GROUNDS", this.labelColSpan(15.85, 0.5 - padRow, 5.5 + padRow)),
            seg("apgames:validation.suffragetto.LABEL_PRISON", this.labelColSpan(0.15, 0.5 - padRow, 16.5 + padRow, true)),
            seg("apgames:validation.suffragetto.LABEL_HOSPITAL", this.labelColSpan(16.85, 0.5 - padRow, 16.5 + padRow)),
        ];
    }

    public render(): APRenderRep {
        const boardMap = this._partialBoard ?? this.board;
        const rows: string[] = [];
        for (let row = 0; row < SUFF_HEIGHT; row++) {
            const chars: string[] = [];
            for (let col = 0; col < SUFF_WIDTH; col++) {
                const alg = this.coords2algebraic(col, row);
                const pc = boardMap.get(alg);
                chars.push(pc === undefined ? "-" : this.pstrKey(pc[0], pc[1]));
            }
            rows.push(chars.join(""));
        }
        const pstr = rows.join("\n");

        const legend: APRenderRep["legend"] = {
            a: { name: "piece", colour: this.getPlayerColour(1) },
            b: { name: "piece-chariot", colour: this.getPlayerColour(1) },
            x: { name: "piece", colour: this.getPlayerColour(2) },
            y: { name: "piece-chariot", colour: this.getPlayerColour(2) },
        };

        const markers = [...floodMarkers(), ...borderLineMarkers(), ...this.labelMarkers()];

        const rep: APRenderRep = {
            board: {
                style: "squares",
                width: SUFF_WIDTH,
                height: SUFF_HEIGHT,
                markers,
            },
            legend,
            pieces: pstr,
        };

        const annFrom = this._partialResults.length > 0 ? this._partialResults : this.results;
        if (annFrom.length > 0 || this._points.length > 0) {
            rep.annotations = [];
            if (this._points.length > 0) {
                const targets = this._points.map(c => {
                    const [col, row] = this.algebraic2coords(c);
                    return { row, col };
                });
                rep.annotations.push({ type: "dots", targets: targets as [RowCol, ...RowCol[]] });
            }
            for (const r of annFrom) {
                if (r.type === "move" && r.from !== undefined && r.to !== undefined) {
                    const [fx, fy] = this.algebraic2coords(r.from);
                    const [tx, ty] = this.algebraic2coords(r.to);
                    rep.annotations.push({
                        type: "move",
                        targets: [
                            { row: fy, col: fx },
                            { row: ty, col: tx },
                        ],
                    });
                } else if (r.type === "capture" && r.where !== undefined) {
                    const [cx, cy] = this.algebraic2coords(r.where);
                    rep.annotations.push({ type: "exit", targets: [{ row: cy, col: cx }] });
                }
            }
        }
        return rep;
    }

    public randomMove(): string {
        if (this.gameover) {
            return "";
        }
        const buttons = this.getButtons();
        if (buttons.length > 0) {
            return buttons[Math.floor(Math.random() * buttons.length)]!.move;
        }
        const m = this.validateMove("");
        if (m.valid && m.complete === -1) {
            const own = [...this.board].filter(([, p]) => p[0] === this.currplayer).map(([c]) => c);
            if (own.length === 0) {
                return "";
            }
            const from = own[Math.floor(Math.random() * own.length)]!;
            const dests = this.nextDestinations(this.board, this.prison, this.hospital, this.currplayer, from);
            if (dests.length === 0) {
                return from;
            }
            const to = dests[Math.floor(Math.random() * dests.length)]!;
            return this.appendBoardLeg(from, to, this.currplayer);
        }
        return "";
    }

    /** Enemy pieces held in Prison / Hospital (custody lists). */
    private captivesHeldBy(captor: playerid): number {
        let n = captor === 1 ? this.hospital.length : this.prison.length;
        for (const key of yardCellsFor(captor)) {
            const alg = this.keyToAlg(key);
            const piece = this.board.get(alg);
            if (piece !== undefined && piece[0] !== captor) {
                n++;
            }
        }
        return n;
    }

    public sidebarScores(): IScores[] {
        return [
            {
                name: this.neutralAreaLabel("apgames:status.suffragetto.CAPTURED"),
                scores: [this.captivesHeldBy(1), this.captivesHeldBy(2)],
            },
        ];
    }

    public clone(): SuffragettoGame {
        return new SuffragettoGame(this.serialize());
    }

    public state(): ISuffragettoState {
        return {
            game: SuffragettoGame.gameinfo.uid,
            numplayers: this.numplayers,
            variants: [...this.variants],
            gameover: this.gameover,
            winner: [...this.winner],
            stack: [...this.stack],
        };
    }

    protected moveState(): IMoveState {
        return {
            _version: SuffragettoGame.gameinfo.version,
            _results: [...this.results],
            _timestamp: new Date(),
            currplayer: this.currplayer,
            board: new Map(this.board),
            prison: [...this.prison],
            hospital: [...this.hospital],
            exchange: this.exchange === undefined ? undefined : { ...this.exchange },
            lastmove: this.lastmove,
        };
    }

    public collectChatLogLine(lines: ChatLogLine[], r: APMoveResult, ctx: ChatLogCollectContext): boolean {
        switch (r.type) {
            case "button": {
                const why = r.why ?? "";
                if (why.startsWith("exchange-offer:")) {
                    const count = parseInt(why.slice("exchange-offer:".length), 10);
                    this.pushSeatChatLine(
                        lines,
                        ctx.defaultSeat,
                        count === 1
                            ? "apresults:suffragetto.EXCHANGE.offer_one"
                            : "apresults:suffragetto.EXCHANGE.offer_other",
                        {
                            player: this.resolveChatPlayerName(ctx.defaultSeat, ctx.players),
                            count,
                        },
                    );
                    return true;
                }
                if (why.startsWith("exchange-accept:")) {
                    const count = parseInt(why.slice("exchange-accept:".length), 10);
                    this.pushSeatChatLine(
                        lines,
                        ctx.defaultSeat,
                        count === 1
                            ? "apresults:suffragetto.EXCHANGE.accept_one"
                            : "apresults:suffragetto.EXCHANGE.accept_other",
                        {
                            player: this.resolveChatPlayerName(ctx.defaultSeat, ctx.players),
                            count,
                        },
                    );
                    return true;
                }
                if (why === "exchange-deny") {
                    this.pushSeatChatLine(lines, ctx.defaultSeat, "apresults:suffragetto.EXCHANGE.deny", {
                        player: this.resolveChatPlayerName(ctx.defaultSeat, ctx.players),
                    });
                    return true;
                }
                return false;
            }
            case "place":
                if (r.how === "release") {
                    this.pushSeatChatLine(lines, (r.who ?? ctx.defaultSeat) as playerid, "apresults:suffragetto.EXCHANGE.release", {
                        player: this.resolveChatPlayerName((r.who ?? ctx.defaultSeat) as playerid, ctx.players),
                        rank: r.what === "l" ? "leader" : "rank-and-file",
                        where: r.where ?? "",
                    });
                    return true;
                }
                return false;
            case "capture":
                if (r.where !== undefined) {
                    this.pushSeatChatLine(lines, ctx.defaultSeat, "apresults:_general.CAPTURE.nowhat", {
                        player: this.resolveChatPlayerName(ctx.defaultSeat, ctx.players),
                        where: r.where,
                    });
                }
                return true;
            case "move": {
                const seat = ctx.defaultSeat;
                if (r.from !== undefined && r.to !== undefined) {
                    this.pushSeatChatLine(lines, seat, "apresults:_general.MOVE.nowhat", {
                        player: this.resolveChatPlayerName(seat, ctx.players),
                        from: r.from,
                        to: r.to,
                    });
                }
                return true;
            }
            case "eog":
                this.pushNeutralChatLine(lines, "apresults:suffragetto.EOG.default", {
                    player: this.resolveChatPlayerName(this.winner[0] ?? ctx.defaultSeat, ctx.players),
                });
                return true;
            default:
                return false;
        }
    }
}
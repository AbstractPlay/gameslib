import {
    GameBase,
    IAPGameState,
    IClickResult,
    IIndividualState,
    IValidationResult,
    type ChatLogCollectContext,
    type ChatLogEntry,
    type ChatLogLine,
    type IRenderOpts,
    type IScores,
    type IStatus,
} from "./_base.js";
import type { APGamesInformation } from "../schemas/gameinfo.js";
import { APRenderRep } from "@abstractplay/renderer/build/schemas/schema";
import type { APMoveResult } from "../schemas/moveresults.js";
import { SowingNoEndsGraph, reviver, UserFacingError, cloneState } from "../common/index.js";
import i18next from "i18next";

export const gameApgamesEn = {
    validation: {
        INITIAL_INSTRUCTIONS: "Select one of your pits containing seeds to sow them.",
    },
    variants: {
        "#setup": {
            description: "Six seeds in each pit at the start of each fresh board (84 seeds).",
            name: "6 seeds per pit",
        },
        "seeds-5": {
            description: "Five seeds in each pit for shorter games (70 seeds).",
            name: "5 seeds per pit",
        },
        "#length": {
            description: "One round; highest store total wins.",
            name: "Single game",
        },
        "best-of-3": {
            description: "Win two full games (fresh board each time; no store refill between games).",
            name: "Best of 3",
        },
        "best-of-5": {
            description: "Win three full games (fresh board each time).",
            name: "Best of 5",
        },
        "multi-open": {
            description:
                "Expert campaign: refill pits from stores, rubbish pits, until mercy or concession. Evenly matched play can last a very long time.",
            name: "Multi-round (classic)",
        },
        "#pasu": {
            description: "When a pit reaches exactly four seeds, they go to that row's owner.",
            name: "Pasu to row owner",
        },
        "pasu-mover": {
            description: "Pasu seeds go to the active player instead of the row owner.",
            name: "Pasu to mover",
        },
        "#capture": {
            description: "After relay sowing ends, if the next pit is empty, capture the pit beyond it.",
            name: "Single capture (Thodai)",
        },
        "capture-opposite": {
            description: "Landing in an empty pit on your row captures the opposite pit (no Thodai).",
            name: "Opposite-pit capture",
        },
        "capture-chained": {
            description: "Thodai captures may chain along empty gaps.",
            name: "Chained capture",
        },
        "capture-relay": {
            description:
                "After a Thodai capture, scoop the next pit and keep sowing if it still holds seeds (not with opposite-pit capture).",
            name: "Sow after Thodai capture",
        },
        "#campaign-end": {
            description: "Multi-round match ends if either player cannot fill at least two pits after a refill.",
            name: "Mercy (fewer than 2 pits)",
        },
        "campaign-end-bankruptcy": {
            description:
                "Traditional campaign end: a player who cannot fill even one pit loses. Often lengthens the match compared with mercy.",
            name: "Bankruptcy (no pits)",
        },
        "#sow": {
            description: "The first seed is sown in the next pit (standard).",
            name: "Sow from next pit",
        },
        "sow-origin": {
            description: "The first seed is dropped back into the pit you emptied.",
            name: "Sow from origin pit",
        },
        "#round-opener": {
            description: "Players alternate who opens each new round or game.",
            name: "Alternate opener",
        },
        "round-opener-loser": {
            description: "The loser of the previous round or game opens next.",
            name: "Loser opens",
        },
        "round-opener-winner": {
            description: "The winner of the previous round or game opens next.",
            name: "Winner opens",
        },
    },
    status: {
        ROUND: "Round {{n}}",
        GAME_WINS: "Games won",
    },
    displays: {
        pips: {
            description: "Display the seeds as pips instead of as numerals.",
            name: "Pips",
        },
    },
};

export const gameApresultsEn = {
    CAPTURE: {
        default_one: "{{count}} seed was captured at {{pit}}.",
        default_other: "{{count}} seeds were captured at {{pit}}.",
    },
    PASU: {
        default: "{{player}} formed a pasu ({{count}} seeds) at {{pit}}.",
    },
    RESET_FRESH: {
        default: "A new game has begun with a fresh board.",
    },
    RESET_REFILL: {
        default: "Pits were refilled from the stores; surplus and rubbish pits carry over.",
    },
    STALEMATE_CLOCK: {
        default: "{{count}} plies without a capture or pasu (round ends at 60).",
    },
    STALEMATE_CLOCK_URGENT: {
        default_one: "{{remaining}} ply until stalemate ends the round.",
        default_other: "{{remaining}} plies until stalemate ends the round.",
    },
    STALEMATE_ROUND: {
        default: "No captures for 60 plies; the round ends and remaining seeds on the board go to each row owner's store.",
    },
    SOW: {
        default_one: "{{player}} sowed {{count}} seed from {{pit}}.",
        default_other: "{{player}} sowed {{count}} seeds from {{pit}}.",
    },
};

export type playerid = 1 | 2;

const WIDTH = 7;
const SOW_FAILSAFE = 16 * 14;
/** Plies without capture or pasu that force the round to end (QoL stalemate breaker). */
const STALEMATE_CAPTURE_LIMIT = 60;

export interface IMoveState extends IIndividualState {
    currplayer: playerid;
    lastmove?: string;
    board: number[][];
    scores: [number, number];
    rubbish?: [number, number];
    /** Consecutive plies without capture or pasu; resets each round. */
    pliesSinceCapture?: number;
}

export interface IPallanguliState extends IAPGameState {
    winner: playerid[];
    stack: Array<IMoveState>;
}

type CaptureMode = "single" | "opposite" | "chained";

interface SowBoard {
    board: number[][];
    scores: [number, number];
    rubbish: [number, number];
}

interface RunSowOpts {
    recordResults?: boolean;
    onLap?: (snap: SowBoard, lapResults: APMoveResult[]) => void;
}

interface ReplayFrame {
    after: SowBoard;
    annotations: APMoveResult[];
}

export class PallanguliGame extends GameBase {
    public static readonly gameinfo: APGamesInformation = {
        name: "Pallanguli",
        uid: "pallanguli",
        playercounts: [2],
        version: "20261226",
        dateAdded: "2026-12-25",
        description:
            "A traditional South Indian sowing game on a 2×7 mancala board: relay sowing, pasu (cow) bonuses, and store captures.",
        notes:
            "By default you play a single round on a full board with six seeds per pit. Captured seeds and pasus go to your store at the ends of the board; stores are never sown into.\n\n"
            + "**Best of 3 / 5** plays separate full games (scores reset each game); match wins are tracked in the sidebar.\n\n"
            + "**Multi-round (classic)** is the full campaign for experienced players: after each round your pits refill from your store, unfilled columns become rubbish (thokkam) on the right of your row and are skipped when sowing. By default the match ends on a **mercy** rule if you cannot fill at least two pits after a refill (optional **bankruptcy** ends only when a player cannot fill any pit). Evenly matched games can run very long—use **Single game** or **Best of 3 / 5** for shorter sessions.\n\n"
            + "**Round end:** when it is your turn and your row has no seeds to sow, or when the **stalemate clock** hits 60 plies without a capture or pasu, any seeds still on the board are swept into **each row owner's store** (same rule in both cases). Stalemate warnings appear in the move log every 10 plies, then on each ply for the last 10.\n\n"
            + "Long relay turns are animated lap by lap when you step through the move history.",
        urls: [
            "https://boardgamegeek.com/boardgame/60708/pallanguli",
        ],
        bggid: "60708",
        people: [
            {
                type: "coder",
                name: "Aaron Dalton (Perlkönig)",
                urls: [],
                apid: "124dd3ce-b309-4d14-9c8e-856e56241dfe",
            },
        ],
        categories: [
            "goal>score>race",
            "mechanic>capture",
            "mechanic>move>sow",
            "other>traditional",
            "board>mancala",
            "components>simple>1c",
            "family>mancala",
        ],
        flags: ["experimental", "perspective", "scores", "automove"],
        variants: [
            { uid: "#setup", group: "setup", default: true },
            { uid: "seeds-5", group: "setup" },
            { uid: "#length", group: "length", default: true },
            { uid: "best-of-3", group: "length" },
            { uid: "best-of-5", group: "length" },
            { uid: "multi-open", group: "length" },
            { uid: "#pasu", group: "pasu", default: true },
            { uid: "pasu-mover", group: "pasu" },
            { uid: "#capture", group: "capture", default: true },
            { uid: "capture-opposite", group: "capture" },
            { uid: "capture-chained", group: "capture" },
            { uid: "capture-relay", group: "capture" },
            {
                uid: "#campaign-end",
                group: "campaign-end",
                default: true,
                enabledWhen: { length: ["multi-open"] },
            },
            {
                uid: "campaign-end-bankruptcy",
                group: "campaign-end",
                enabledWhen: { length: ["multi-open"] },
                requires: ["multi-open"],
            },
            { uid: "#sow", group: "sow", default: true },
            { uid: "sow-origin", group: "sow" },
            { uid: "#round-opener", group: "round-opener", default: true },
            { uid: "round-opener-loser", group: "round-opener" },
            { uid: "round-opener-winner", group: "round-opener" },
        ],
        displays: [{ uid: "pips" }],
    };

    private static readonly graph = new SowingNoEndsGraph(WIDTH);

    public static clone(obj: PallanguliGame): PallanguliGame {
        return Object.assign(new PallanguliGame(), cloneState(obj) as PallanguliGame);
    }

    public numplayers = 2;
    public currplayer: playerid = 1;
    public board!: number[][];
    public scores: [number, number] = [0, 0];
    public rubbish: [number, number] = [0, 0];
    public gameover = false;
    public winner: playerid[] = [];
    public variants: string[] = [];
    public stack!: Array<IMoveState>;
    public results: Array<APMoveResult> = [];
    public lastmove?: string;
    public pliesSinceCapture = 0;

    private gameWinsCache: [number, number] = [0, 0];
    private roundNumberCache = 1;

    constructor(state?: IPallanguliState | string | number, variants?: string[]) {
        super();
        if (state === undefined || typeof state === "number") {
            if (typeof state === "number") {
                this.numplayers = state;
            }
            this.variants = this.applyVariantConstraints(variants ?? []);
            const fresh: IMoveState = {
                _version: PallanguliGame.gameinfo.version,
                _results: [],
                _timestamp: new Date(),
                currplayer: 1,
                board: PallanguliGame.freshBoard(this.seedsPerPit()),
                scores: [0, 0],
            };
            this.stack = [fresh];
        } else {
            if (typeof state === "string") {
                state = JSON.parse(state, reviver) as IPallanguliState;
            }
            if (state.game !== PallanguliGame.gameinfo.uid) {
                throw new Error(`The Pallanguli engine cannot process a game of '${state.game}'.`);
            }
            this.gameover = state.gameover;
            this.winner = [...state.winner];
            this.variants = [...state.variants];
            this.stack = [...state.stack];
        }
        this.load();
    }

    public static freshBoard(seedsPerPit = 6): number[][] {
        return [
            Array.from({ length: WIDTH }, () => seedsPerPit),
            Array.from({ length: WIDTH }, () => seedsPerPit),
        ];
    }

    public seedsPerPit(): number {
        return this.variants.includes("seeds-5") ? 5 : 6;
    }

    public isMultiOpen(): boolean {
        return this.variants.includes("multi-open");
    }

    public isBestOf(): boolean {
        return this.variants.includes("best-of-3") || this.variants.includes("best-of-5");
    }

    public isContinuingMatch(): boolean {
        return this.isBestOf() || this.isMultiOpen();
    }

    public bestOfTarget(): number {
        if (this.variants.includes("best-of-5")) {
            return 3;
        }
        if (this.variants.includes("best-of-3")) {
            return 2;
        }
        return 0;
    }

    public captureMode(): CaptureMode {
        if (this.variants.includes("capture-opposite")) {
            return "opposite";
        }
        if (this.variants.includes("capture-chained")) {
            return "chained";
        }
        return "single";
    }

    public captureRelayAfterThodai(): boolean {
        return this.variants.includes("capture-relay") && this.captureMode() !== "opposite";
    }

    public campaignEndBankruptcy(): boolean {
        return this.variants.includes("campaign-end-bankruptcy");
    }

    public pasuToMover(): boolean {
        return this.variants.includes("pasu-mover");
    }

    /** Seat credited for a pasu at `pit` (pit owner by default; mover when pasu-mover). */
    public pasuCreditSeat(pit: string, mover: playerid): playerid {
        if (this.pasuToMover()) {
            return mover;
        }
        const [, row] = PallanguliGame.graph.algebraic2coords(pit);
        return this.playerForRow(row);
    }

    public sowFromOrigin(): boolean {
        return this.variants.includes("sow-origin");
    }

    public rowForPlayer(player: playerid): number {
        return player === 1 ? 1 : 0;
    }

    public playerForRow(row: number): playerid {
        return row === 1 ? 1 : 2;
    }

    public rubbishCount(player: playerid): number {
        return this.rubbish[player - 1];
    }

    public isRubbishCell(cell: string): boolean {
        if (!this.isMultiOpen()) {
            return false;
        }
        const [col, row] = PallanguliGame.graph.algebraic2coords(cell);
        const p = this.playerForRow(row);
        const n = this.rubbish[p - 1];
        return col >= WIDTH - n;
    }

    public playableColCount(player: playerid): number {
        return WIDTH - this.rubbish[player - 1];
    }

    public pitCount(cell: string, snap: SowBoard): number {
        if (this.isRubbishCellAt(cell, snap.rubbish)) {
            return 0;
        }
        const [col, row] = PallanguliGame.graph.algebraic2coords(cell);
        return snap.board[row]![col]!;
    }

    private isRubbishCellAt(cell: string, rubbish: [number, number]): boolean {
        const [col, row] = PallanguliGame.graph.algebraic2coords(cell);
        const p = this.playerForRow(row);
        const n = rubbish[p - 1];
        return col >= WIDTH - n;
    }

    /** CCW step along the owner's row, avoiding the store-corner hop through a rubbish end pit. */
    private stepPastRubbish(rubbishCell: string): string {
        const [col, row] = PallanguliGame.graph.algebraic2coords(rubbishCell);
        if (row === 0 && col > 0) {
            return PallanguliGame.graph.coords2algebraic(col - 1, row);
        }
        if (row === 1 && col < WIDTH - 1) {
            return PallanguliGame.graph.coords2algebraic(col + 1, row);
        }
        return PallanguliGame.graph.sow(rubbishCell, "CCW", 1)[0]!;
    }

    public advanceOne(from: string, rubbish: [number, number]): string {
        let next = PallanguliGame.graph.sow(from, "CCW", 1)[0]!;
        for (let guard = 0; guard < WIDTH + 1 && this.isRubbishCellAt(next, rubbish); guard++) {
            next = this.stepPastRubbish(next);
        }
        if (this.isRubbishCellAt(next, rubbish)) {
            throw new Error(`Could not advance from ${from} past rubbish.`);
        }
        return next;
    }

    public advance(from: string, steps: number, rubbish: [number, number]): string {
        let curr = from;
        for (let i = 0; i < steps; i++) {
            curr = this.advanceOne(curr, rubbish);
        }
        return curr;
    }

    public opposite(cell: string): string {
        const [col, row] = PallanguliGame.graph.algebraic2coords(cell);
        const otherRow = row === 0 ? 1 : 0;
        return PallanguliGame.graph.coords2algebraic(col, otherRow);
    }

    private deriveMatchMetadata(): void {
        let resets = 0;
        const wins: [number, number] = [0, 0];
        for (let i = 0; i < this.stack.length; i++) {
            const res = this.stack[i]!._results ?? [];
            if (res.some((r) => r.type === "reset")) {
                resets++;
            }
            const w = res.find((r) => r.type === "winners");
            if (w?.type === "winners" && w.players.length === 1) {
                const hasEog = res.some((r) => r.type === "eog");
                const resetHere = res.some((r) => r.type === "reset");
                const resetNext = this.stack[i + 1]?._results?.some((r) => r.type === "reset") ?? false;
                if (!hasEog && (resetHere || resetNext)) {
                    wins[w.players[0]! - 1]++;
                }
            }
        }
        this.roundNumberCache = 1 + resets;
        this.gameWinsCache = wins;
    }

    public get roundNumber(): number {
        return this.roundNumberCache;
    }

    public get gameWins(): [number, number] {
        return this.gameWinsCache;
    }

    public load(idx = -1): PallanguliGame {
        if (idx < 0) {
            idx += this.stack.length;
        }
        if (idx < 0 || idx >= this.stack.length) {
            throw new Error("Could not load the requested state from the stack.");
        }
        const state = this.stack[idx]!;
        this.currplayer = state.currplayer;
        this.board = state.board.map((r) => [...r]);
        this.scores = [...state.scores];
        this.rubbish = state.rubbish !== undefined ? [...state.rubbish] as [number, number] : [0, 0];
        this.lastmove = state.lastmove;
        this.pliesSinceCapture = state.pliesSinceCapture ?? 0;
        this.deriveMatchMetadata();
        return this;
    }

    public moves(player?: playerid): string[] {
        if (this.gameover) {
            return [];
        }
        if (player === undefined) {
            player = this.currplayer;
        }
        const row = this.rowForPlayer(player);
        const moves: string[] = [];
        const cols = this.playableColCount(player);
        for (let col = 0; col < cols; col++) {
            if (this.board[row]![col]! > 0) {
                moves.push(PallanguliGame.graph.coords2algebraic(col, row));
            }
        }
        return moves.sort((a, b) => a.localeCompare(b));
    }

    public handleClick(move: string, row: number, col: number): IClickResult {
        try {
            const cell = PallanguliGame.graph.coords2algebraic(col, row);
            const result = this.validateMove(cell) as IClickResult;
            if (!result.valid) {
                result.move = "";
            } else {
                result.move = cell;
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
                    piece: "",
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
        if (m.length === 0) {
            result.valid = true;
            result.complete = -1;
            result.message = i18next.t("apgames:validation.pallanguli.INITIAL_INSTRUCTIONS");
            return result;
        }
        const g = PallanguliGame.graph;
        if (!g.graph.hasNode(m)) {
            result.message = i18next.t("apgames:validation._general.INVALIDCELL", { cell: m });
            return result;
        }
        const row = this.rowForPlayer(this.currplayer);
        const [x, y] = g.algebraic2coords(m);
        if (y !== row) {
            result.message = i18next.t("apgames:validation._general.UNCONTROLLED");
            return result;
        }
        if (this.isRubbishCell(m) || x >= this.playableColCount(this.currplayer)) {
            result.message = i18next.t("apgames:validation._general.NONEXISTENT", { where: m });
            return result;
        }
        if (this.board[y]![x] === 0) {
            result.message = i18next.t("apgames:validation._general.NONEXISTENT", { where: m });
            return result;
        }
        result.valid = true;
        result.complete = 1;
        result.message = i18next.t("apgames:validation._general.VALID_MOVE");
        return result;
    }

    private snapFromLive(): SowBoard {
        return {
            board: this.board.map((r) => [...r]),
            scores: [...this.scores] as [number, number],
            rubbish: [...this.rubbish] as [number, number],
        };
    }

    private creditStore(
        snap: SowBoard,
        who: playerid,
        delta: number,
        results: APMoveResult[] | undefined,
        capture?: { where: string; how?: string },
    ): void {
        if (delta <= 0) {
            return;
        }
        snap.scores[who - 1] += delta;
        if (results === undefined) {
            return;
        }
        if (capture !== undefined) {
            results.push({
                type: "capture",
                where: capture.where,
                count: delta,
                how: capture.how,
            });
        }
        results.push({ type: "deltaScore", who, delta });
    }

    private checkPasu(
        cell: string,
        mover: playerid,
        snap: SowBoard,
        results: APMoveResult[] | undefined,
    ): void {
        const [col, row] = PallanguliGame.graph.algebraic2coords(cell);
        if (snap.board[row]![col] !== 4) {
            return;
        }
        snap.board[row]![col] = 0;
        const who = this.pasuToMover() ? mover : this.playerForRow(row);
        this.creditStore(snap, who, 4, results, { where: cell, how: "pasu" });
    }

    private dropStones(
        startCell: string,
        count: number,
        snap: SowBoard,
        mover: playerid,
        results: APMoveResult[] | undefined,
    ): string {
        let cell = startCell;
        for (let i = 0; i < count; i++) {
            if (i > 0) {
                cell = this.advanceOne(cell, snap.rubbish);
            }
            const [col, row] = PallanguliGame.graph.algebraic2coords(cell);
            snap.board[row]![col]++;
            this.checkPasu(cell, mover, snap, results);
        }
        return cell;
    }

    /** @returns pit that was last emptied by Thodai capture, for optional relay sow. */
    private thodaiCapture(
        curr: string,
        mover: playerid,
        snap: SowBoard,
        results: APMoveResult[] | undefined,
    ): string | undefined {
        const mode = this.captureMode();
        if (mode === "opposite") {
            const [col, row] = PallanguliGame.graph.algebraic2coords(curr);
            if (row === this.rowForPlayer(mover) && snap.board[row]![col] === 0) {
                const opp = this.opposite(curr);
                const n = this.pitCount(opp, snap);
                if (n > 0) {
                    const [ox, oy] = PallanguliGame.graph.algebraic2coords(opp);
                    snap.board[oy]![ox] = 0;
                    this.creditStore(snap, mover, n, results, { where: opp });
                }
            }
            return undefined;
        }
        const next = this.advanceOne(curr, snap.rubbish);
        if (this.pitCount(next, snap) !== 0) {
            return undefined;
        }
        let cursor = next;
        let lastCaptured: string | undefined;
        for (;;) {
            const beyond = this.advanceOne(cursor, snap.rubbish);
            const n = this.pitCount(beyond, snap);
            if (n === 0) {
                break;
            }
            const [bx, by] = PallanguliGame.graph.algebraic2coords(beyond);
            snap.board[by]![bx] = 0;
            this.creditStore(snap, mover, n, results, { where: beyond });
            lastCaptured = beyond;
            if (mode !== "chained") {
                break;
            }
            cursor = beyond;
            const gap = this.advanceOne(cursor, snap.rubbish);
            if (this.pitCount(gap, snap) !== 0) {
                break;
            }
        }
        return lastCaptured;
    }

    public runSow(from: string, mover: playerid, snap: SowBoard, opts: RunSowOpts = {}): void {
        const results = opts.recordResults ? this.results : undefined;
        let totalDropped = 0;
        let firstLap = true;
        let lifted = from;
        const [lx, ly] = PallanguliGame.graph.algebraic2coords(lifted);
        let inhand = snap.board[ly]![lx]!;
        snap.board[ly]![lx] = 0;

        const lapBuf: APMoveResult[] = [];

        if (results !== undefined) {
            results.push({ type: "sow", pits: [from], count: inhand });
        }

        while (inhand > 0) {
            lapBuf.length = 0;
            let startDrop: string;
            if (firstLap) {
                startDrop = this.sowFromOrigin() ? lifted : this.advanceOne(lifted, snap.rubbish);
            } else {
                startDrop = this.advanceOne(lifted, snap.rubbish);
            }
            const lapMove: APMoveResult = { type: "move", from: lifted, to: startDrop };
            lapBuf.push(lapMove);
            if (results !== undefined) {
                results.push(lapMove);
            }
            const last = this.dropStones(startDrop, inhand, snap, mover, results ?? lapBuf);
            totalDropped += inhand;
            if (totalDropped > SOW_FAILSAFE) {
                throw new Error("Sow exceeded failsafe limit.");
            }
            firstLap = false;
            if (opts.onLap !== undefined) {
                opts.onLap(
                    {
                        board: snap.board.map((r) => [...r]),
                        scores: [...snap.scores] as [number, number],
                        rubbish: [...snap.rubbish] as [number, number],
                    },
                    [...lapBuf],
                );
            }
            const nextPit = this.advanceOne(last, snap.rubbish);
            if (this.pitCount(nextPit, snap) > 0) {
                const [nx, ny] = PallanguliGame.graph.algebraic2coords(nextPit);
                inhand = snap.board[ny]![nx]!;
                snap.board[ny]![nx] = 0;
                if (results !== undefined) {
                    results.push({ type: "sow", pits: [nextPit], count: inhand });
                }
                lifted = nextPit;
                continue;
            }
            const capturedFrom = this.thodaiCapture(last, mover, snap, results);
            if (capturedFrom !== undefined && this.captureRelayAfterThodai()) {
                const relayNext = this.advanceOne(capturedFrom, snap.rubbish);
                if (this.pitCount(relayNext, snap) > 0) {
                    const [nx, ny] = PallanguliGame.graph.algebraic2coords(relayNext);
                    inhand = snap.board[ny]![nx]!;
                    snap.board[ny]![nx] = 0;
                    if (results !== undefined) {
                        results.push({ type: "sow", pits: [relayNext], count: inhand });
                    }
                    lifted = relayNext;
                    firstLap = false;
                    continue;
                }
            }
            break;
        }
    }

    private plyHadCaptureOrPasu(results: APMoveResult[]): boolean {
        return results.some((r) => r.type === "capture");
    }

    private pushStalemateClockAnnounce(count: number): void {
        if (count <= 0 || count >= STALEMATE_CAPTURE_LIMIT) {
            return;
        }
        if (count % 10 === 0 && count < 50) {
            this.results.push({ type: "announce", payload: ["stalemateClock", count] });
            return;
        }
        if (count >= 50) {
            this.results.push({
                type: "announce",
                payload: ["stalemateClockUrgent", STALEMATE_CAPTURE_LIMIT - count],
            });
        }
    }

    public move(m: string, { trusted = false } = {}): PallanguliGame {
        if (this.gameover) {
            throw new UserFacingError("MOVES_GAMEOVER", i18next.t("apgames:validation._general.MOVES_GAMEOVER"));
        }
        m = m.toLowerCase().replace(/\s+/g, "");
        if (!trusted) {
            const result = this.validateMove(m);
            if (!result.valid) {
                throw new UserFacingError("VALIDATION_GENERAL", result.message);
            }
            if (!this.moves().includes(m)) {
                throw new UserFacingError(
                    "VALIDATION_FAILSAFE",
                    i18next.t("apgames:validation._general.FAILSAFE", { move: m }),
                );
            }
        }
        const prevStale = this.pliesSinceCapture;
        this.results = [];
        const snap = this.snapFromLive();
        this.runSow(m, this.currplayer, snap, { recordResults: true });
        this.board = snap.board;
        this.scores = snap.scores;
        this.rubbish = snap.rubbish;
        this.lastmove = m;
        const hadCapture = this.plyHadCaptureOrPasu(this.results);
        this.pliesSinceCapture = hadCapture ? 0 : prevStale + 1;
        this.pushStalemateClockAnnounce(this.pliesSinceCapture);
        let newplayer = (this.currplayer as number) + 1;
        if (newplayer > this.numplayers) {
            newplayer = 1;
        }
        this.currplayer = newplayer as playerid;
        if (this.pliesSinceCapture >= STALEMATE_CAPTURE_LIMIT) {
            this.results.push({ type: "announce", payload: ["stalemateRound"] });
            this.endRound();
            if (!this.isContinuingMatch()) {
                this.saveState();
            }
        } else if (!this.checkEOG()) {
            this.saveState();
        }
        this.load();
        return this;
    }

    private rowHasSeeds(player: playerid, board = this.board): boolean {
        const row = this.rowForPlayer(player);
        const cols = this.playableColCount(player);
        for (let col = 0; col < cols; col++) {
            if (board[row]![col]! > 0) {
                return true;
            }
        }
        return false;
    }

    private resolveNextOpener(priorRoundWinner: playerid | undefined): playerid {
        if (this.variants.includes("round-opener-loser")) {
            if (priorRoundWinner !== undefined) {
                return (priorRoundWinner === 1 ? 2 : 1) as playerid;
            }
            return 1;
        }
        if (this.variants.includes("round-opener-winner")) {
            if (priorRoundWinner !== undefined) {
                return priorRoundWinner;
            }
            return 1;
        }
        const nextRound = this.roundNumberCache + 1;
        return (nextRound % 2 === 1 ? 1 : 2) as playerid;
    }

    /** Round end (empty row or stalemate): playable pits empty; each row's seeds credit that row owner's store. */
    private sweepBoardToStores(snap: SowBoard, results: APMoveResult[]): void {
        for (let row = 0; row < 2; row++) {
            const player = this.playerForRow(row);
            let total = 0;
            for (let col = 0; col < WIDTH; col++) {
                if (col >= WIDTH - snap.rubbish[player - 1] && this.isMultiOpen()) {
                    continue;
                }
                total += snap.board[row]![col]!;
                snap.board[row]![col] = 0;
            }
            if (total > 0) {
                this.creditStore(snap, player, total, results);
            }
        }
        this.board = snap.board;
        this.scores = snap.scores;
    }

    private roundWinnerFromScores(): playerid[] {
        if (this.scores[0] > this.scores[1]) {
            return [1];
        }
        if (this.scores[1] > this.scores[0]) {
            return [2];
        }
        return [1, 2];
    }

    private endRound(): boolean {
        const snap = this.snapFromLive();
        this.sweepBoardToStores(snap, this.results);
        const roundWinners = this.roundWinnerFromScores();
        const singleWinner = roundWinners.length === 1 ? roundWinners[0] : undefined;

        if (this.variants.includes("best-of-3") || this.variants.includes("best-of-5")) {
            if (singleWinner !== undefined) {
                this.results.push({ type: "winners", players: [singleWinner] });
            }
            const projected = [...this.gameWinsCache];
            if (singleWinner !== undefined) {
                projected[singleWinner - 1]++;
            }
            const target = this.bestOfTarget();
            if (singleWinner !== undefined && projected[singleWinner - 1]! >= target) {
                this.gameover = true;
                this.winner = [singleWinner];
                this.results.push({ type: "eog" }, { type: "winners", players: [...this.winner] });
                return false;
            }
            this.saveState();
            this.results = [];
            this.results.push({ type: "reset" });
            this.board = PallanguliGame.freshBoard(this.seedsPerPit());
            this.scores = [0, 0];
            this.rubbish = [0, 0];
            this.currplayer = this.resolveNextOpener(singleWinner);
            this.lastmove = undefined;
            this.pliesSinceCapture = 0;
            this.saveState();
            return true;
        }

        if (this.isMultiOpen()) {
            if (singleWinner !== undefined) {
                this.results.push({ type: "winners", players: [singleWinner] });
            }
            this.saveState();
            this.results = [];
            this.results.push({ type: "reset" });
            this.refillFromStores(singleWinner);
            const p1 = this.playableColCount(1);
            const p2 = this.playableColCount(2);
            const minPits = this.campaignEndBankruptcy() ? 1 : 2;
            const campaignEnd = p1 < minPits || p2 < minPits;
            if (campaignEnd) {
                if (p1 < minPits && p2 >= minPits) {
                    this.gameover = true;
                    this.winner = [2];
                } else if (p2 < minPits && p1 >= minPits) {
                    this.gameover = true;
                    this.winner = [1];
                } else if (p1 < minPits && p2 < minPits) {
                    this.gameover = true;
                    this.winner = this.scores[0] >= this.scores[1] ? (this.scores[0] > this.scores[1] ? [1] : [1, 2]) : [2];
                }
                if (this.gameover) {
                    this.results.push({ type: "eog" }, { type: "winners", players: [...this.winner] });
                    this.saveState();
                }
            }
            if (!this.gameover) {
                this.lastmove = undefined;
                this.pliesSinceCapture = 0;
                this.saveState();
            }
            return true;
        }

        this.gameover = true;
        this.winner = roundWinners;
        this.results.push({ type: "eog" }, { type: "winners", players: [...this.winner] });
        return false;
    }

    public refillFromStores(priorRoundWinner?: playerid): void {
        const spp = this.seedsPerPit();
        for (const player of [1, 2] as playerid[]) {
            const row = this.rowForPlayer(player);
            let r = this.rubbish[player - 1];
            let store = this.scores[player - 1];
            for (let col = 0; col < WIDTH - r; col++) {
                if (store >= spp) {
                    this.board[row]![col] = spp;
                    store -= spp;
                } else {
                    r++;
                }
            }
            while (r > 0 && store >= spp) {
                r--;
                const col = WIDTH - r - 1;
                this.board[row]![col] = spp;
                store -= spp;
            }
            this.rubbish[player - 1] = r;
            this.scores[player - 1] = store;
        }
        this.currplayer = this.resolveNextOpener(priorRoundWinner);
    }

    /** @returns true when the stack was already persisted (round transition). */
    protected checkEOG(): boolean {
        if (this.gameover) {
            return false;
        }
        if (!this.rowHasSeeds(this.currplayer)) {
            return this.endRound();
        }
        return false;
    }

    public moveState(): IMoveState {
        const state: IMoveState = {
            _version: PallanguliGame.gameinfo.version,
            _results: [...this.results],
            _timestamp: new Date(),
            currplayer: this.currplayer,
            lastmove: this.lastmove,
            board: this.board.map((r) => [...r]),
            scores: [...this.scores] as [number, number],
        };
        if (this.isMultiOpen() && (this.rubbish[0] > 0 || this.rubbish[1] > 0)) {
            state.rubbish = [...this.rubbish] as [number, number];
        }
        if (this.pliesSinceCapture > 0) {
            state.pliesSinceCapture = this.pliesSinceCapture;
        }
        return state;
    }

    public state(): IPallanguliState {
        return {
            game: PallanguliGame.gameinfo.uid,
            numplayers: this.numplayers,
            variants: this.variants,
            gameover: this.gameover,
            winner: [...this.winner],
            stack: [...this.stack],
        };
    }

    private boardDeltas(before: SowBoard, after: SowBoard): number[][] {
        const deltas: number[][] = [];
        for (let row = 0; row < 2; row++) {
            const line: number[] = [];
            for (let col = 0; col < WIDTH; col++) {
                line.push(after.board[row]![col]! - before.board[row]![col]!);
            }
            deltas.push(line);
        }
        deltas.push([after.scores[0] - before.scores[0], after.scores[1] - before.scores[1]]);
        return deltas;
    }

    private replaySowForRender(from: string, mover: playerid, before: SowBoard): ReplayFrame[] {
        const frames: ReplayFrame[] = [];
        const snap: SowBoard = {
            board: before.board.map((r) => [...r]),
            scores: [...before.scores] as [number, number],
            rubbish: [...before.rubbish] as [number, number],
        };
        this.runSow(from, mover, snap, {
            onLap: (after, lapResults) => {
                frames.push({
                    after: {
                        board: after.board.map((r) => [...r]),
                        scores: [...after.scores] as [number, number],
                        rubbish: [...after.rubbish] as [number, number],
                    },
                    annotations: [...lapResults],
                });
            },
        });
        return frames;
    }

    private buildRenderRep(
        snap: SowBoard,
        annotations: APMoveResult[],
        deltas: number[][],
        opts?: IRenderOpts,
    ): APRenderRep {
        let pstr = "";
        for (let row = 0; row < 2; row++) {
            if (pstr.length > 0) {
                pstr += "\n";
            }
            pstr += snap.board[row]!.join(",");
        }
        pstr += "\n" + [...snap.scores].reverse().join(",");

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const markers: Array<any> = [
            { type: "edge", edge: "N", colour: 2 },
            { type: "edge", edge: "S", colour: 1 },
            { type: "outline", colour: 1, points: [{ row: 2, col: 1 }] },
            { type: "outline", colour: 2, points: [{ row: 2, col: 0 }] },
        ];
        for (const player of [1, 2] as playerid[]) {
            const row = this.rowForPlayer(player);
            const n = snap.rubbish[player - 1];
            for (let col = WIDTH - n; col < WIDTH; col++) {
                markers.push({
                    type: "flood",
                    colour: "_context_fill",
                    opacity: 0.5,
                    points: [{ row, col }],
                });
            }
        }

        const rep: APRenderRep = {
            renderer: this.hasDisplay(opts, "pips") ? "sowing-pips" : "sowing-numerals",
            board: {
                style: "sowing",
                width: WIDTH,
                height: 2,
                showEndPits: true,
                markers,
            },
            pieces: pstr,
            annotations: [],
        };

        const deltaList: { row: number; col: number; delta: number }[] = [];
        for (let y = 0; y < 2; y++) {
            for (let x = 0; x < WIDTH; x++) {
                if (deltas[y]![x]! !== 0) {
                    deltaList.push({ row: y, col: x, delta: deltas[y]![x]! });
                }
            }
        }
        deltaList.push({ row: 2, col: 0, delta: deltas[2]![1]! });
        deltaList.push({ row: 2, col: 1, delta: deltas[2]![0]! });
        rep.annotations!.push({ type: "deltas", deltas: deltaList });

        const g = PallanguliGame.graph;
        for (const move of annotations) {
            if (move.type === "move") {
                const [fromX, fromY] = g.algebraic2coords(move.from);
                const [toX, toY] = g.algebraic2coords(move.to);
                rep.annotations!.push({
                    type: "move",
                    targets: [
                        { row: fromY, col: fromX },
                        { row: toY, col: toX },
                    ],
                });
            } else if (move.type === "capture") {
                const [x, y] = g.algebraic2coords(move.where!);
                rep.annotations!.push({
                    type: "exit",
                    targets: [{ row: y, col: x }],
                });
            }
        }
        return rep;
    }

    public render(opts?: IRenderOpts): APRenderRep | APRenderRep[] {
        const tip = this.stack[this.stack.length - 1]!;
        const beforeEntry = this.stack.length >= 2 ? this.stack[this.stack.length - 2]! : undefined;
        const live: SowBoard = {
            board: this.board.map((r) => [...r]),
            scores: [...this.scores] as [number, number],
            rubbish: [...this.rubbish] as [number, number],
        };
        const before: SowBoard =
            beforeEntry !== undefined
                ? {
                    board: beforeEntry.board.map((r) => [...r]),
                    scores: [...beforeEntry.scores] as [number, number],
                    rubbish: beforeEntry.rubbish !== undefined
                        ? [...beforeEntry.rubbish] as [number, number]
                        : [0, 0],
                }
                : live;

        const liveDeltas =
            beforeEntry !== undefined
                ? this.boardDeltas(before, live)
                : this.boardDeltas(
                    {
                        board: PallanguliGame.freshBoard(this.seedsPerPit()),
                        scores: [0, 0],
                        rubbish: [0, 0],
                    },
                    live,
                );

        const sowResults = (tip._results ?? []).filter(
            (r) => r.type === "move" || r.type === "sow" || r.type === "capture",
        );

        if (tip.lastmove === undefined || sowResults.filter((r) => r.type === "sow").length === 0) {
            return this.buildRenderRep(live, sowResults, liveDeltas, opts);
        }

        const mover = (3 - tip.currplayer) as playerid;
        const replaySnap: SowBoard = {
            board: before.board.map((r) => [...r]),
            scores: [...before.scores] as [number, number],
            rubbish: [...before.rubbish] as [number, number],
        };
        const frames = this.replaySowForRender(tip.lastmove, mover, replaySnap);
        if (frames.length < 2) {
            return this.buildRenderRep(live, sowResults, liveDeltas, opts);
        }

        const reps: APRenderRep[] = [];
        let prev = before;
        for (const frame of frames) {
            reps.push(
                this.buildRenderRep(
                    frame.after,
                    frame.annotations,
                    this.boardDeltas(prev, frame.after),
                    opts,
                ),
            );
            prev = frame.after;
        }
        return reps;
    }

    public getPlayerScore(player: playerid): number {
        return this.scores[player - 1];
    }

    public sidebarScores(): IScores[] {
        if (!this.isBestOf()) {
            return [];
        }
        return [
            {
                name: this.neutralAreaLabel("apgames:status.pallanguli.GAME_WINS"),
                scores: [...this.gameWinsCache],
            },
        ];
    }

    public sidebarStatuses(): IStatus[] {
        if (!this.isContinuingMatch()) {
            return [];
        }
        return [
            {
                key: this.neutralAreaLabel("apgames:status.pallanguli.ROUND"),
                value: [String(this.roundNumberCache)],
            },
        ];
    }

    private frameForResults(ctx: ChatLogCollectContext): IMoveState | undefined {
        return this.stack.find((s) => s._results === ctx.results);
    }

    private scoresBeforeFrame(frame: IMoveState): [number, number] {
        const idx = this.stack.indexOf(frame);
        if (idx <= 0) {
            return [0, 0];
        }
        const prev = this.stack[idx - 1]!;
        return [prev.scores[0]!, prev.scores[1]!];
    }

    /** Cumulative store totals through `throughIndex` in this ply (exclusive of later results). */
    private runningScoresAfter(ctx: ChatLogCollectContext, throughIndex: number): [number, number] {
        const frame = this.frameForResults(ctx);
        if (frame === undefined) {
            return [0, 0];
        }
        const running = this.scoresBeforeFrame(frame);
        const limit = Math.min(throughIndex, ctx.results.length - 1);
        for (let i = 0; i <= limit; i++) {
            const res = ctx.results[i]!;
            if (res.type === "deltaScore" && res.who !== undefined && res.delta !== undefined) {
                running[res.who - 1]! += res.delta;
            }
        }
        return running;
    }

    private prevIsPasuCapture(results: APMoveResult[], index: number): boolean {
        const prev = results[index - 1];
        return prev?.type === "capture" && prev.how === "pasu";
    }

    public chatLogEntries(players: string[] = []): ChatLogEntry[] {
        const entries: ChatLogEntry[] = [];
        for (const state of this.stack) {
            if (state._results !== undefined && state._results.length > 0) {
                const lines: ChatLogLine[] = [];
                const currplayer = state.currplayer as number;
                const defaultSeat = this.resolveChatSeat(state._results[0], currplayer);
                const ctx: ChatLogCollectContext = {
                    results: state._results,
                    currplayer,
                    defaultSeat,
                    players,
                };
                for (const r of state._results) {
                    this.collectChatLogLine(lines, r, ctx);
                }
                entries.push({
                    timestamp: (state._timestamp && new Date(state._timestamp).toISOString()) || "unknown",
                    lines,
                });
            }
        }
        return entries;
    }

    public collectChatLogLine(lines: ChatLogLine[], r: APMoveResult, ctx: ChatLogCollectContext): boolean {
        switch (r.type) {
            case "deltaScore": {
                if (r.delta === undefined || r.who === undefined) {
                    return false;
                }
                const idx = ctx.results.indexOf(r);
                if (idx < 0) {
                    return false;
                }
                const seat = r.who;
                const running = this.runningScoresAfter(ctx, idx);
                if (!this.prevIsPasuCapture(ctx.results, idx)) {
                    this.pushSeatChatLine(lines, seat, "apresults:_general.DELTA_SCORE_GAIN", {
                        delta: r.delta,
                        count: r.delta,
                    });
                }
                this.pushSeatChatLine(lines, seat, "apresults:_general.SCORE_REPORT.default", {
                    score: running[seat - 1]!,
                });
                return true;
            }
            case "capture":
                if (r.how === "pasu") {
                    const mover = (3 - ctx.currplayer) as playerid;
                    const seat = this.pasuCreditSeat(r.where!, mover);
                    this.pushSeatChatLine(lines, seat, "apresults:pallanguli.PASU.default", {
                        pit: r.where!,
                        count: r.count!,
                    });
                    return true;
                }
                {
                    const count = r.count ?? 1;
                    this.pushNeutralChatLine(
                        lines,
                        count === 1
                            ? "apresults:pallanguli.CAPTURE.default_one"
                            : "apresults:pallanguli.CAPTURE.default_other",
                        { pit: r.where!, count },
                    );
                }
                return true;
            case "reset":
                this.pushNeutralChatLine(
                    lines,
                    this.isMultiOpen()
                        ? "apresults:pallanguli.RESET_REFILL.default"
                        : "apresults:pallanguli.RESET_FRESH.default",
                    {},
                );
                return true;
            case "sow": {
                const pit = r.pits?.[0] ?? "";
                const seeds = r.count ?? r.pits?.length ?? 1;
                this.pushSeatChatLine(
                    lines,
                    ctx.defaultSeat,
                    seeds === 1 ? "apresults:pallanguli.SOW.default_one" : "apresults:pallanguli.SOW.default_other",
                    { pit, count: seeds },
                );
                return true;
            }
            case "move":
                return true;
            case "announce":
                if (Array.isArray(r.payload) && r.payload[0] === "stalemateClock" && typeof r.payload[1] === "number") {
                    this.pushNeutralChatLine(lines, "apresults:pallanguli.STALEMATE_CLOCK.default", {
                        count: r.payload[1],
                    });
                    return true;
                }
                if (
                    Array.isArray(r.payload)
                    && r.payload[0] === "stalemateClockUrgent"
                    && typeof r.payload[1] === "number"
                ) {
                    const remaining = r.payload[1];
                    this.pushNeutralChatLine(
                        lines,
                        remaining === 1
                            ? "apresults:pallanguli.STALEMATE_CLOCK_URGENT.default_one"
                            : "apresults:pallanguli.STALEMATE_CLOCK_URGENT.default_other",
                        { remaining, count: remaining },
                    );
                    return true;
                }
                if (Array.isArray(r.payload) && r.payload[0] === "stalemateRound") {
                    this.pushNeutralChatLine(lines, "apresults:pallanguli.STALEMATE_ROUND.default", {});
                    return true;
                }
                return false;
            default:
                return super.collectChatLogLine(lines, r, ctx);
        }
    }

    public clone(): PallanguliGame {
        return Object.assign(new PallanguliGame(), cloneState(this) as PallanguliGame);
    }
}
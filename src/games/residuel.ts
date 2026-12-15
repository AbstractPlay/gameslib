import {
    GameBase,
    IAPGameState,
    IClickResult,
    ICustomButton,
    IIndividualState,
    IRenderOpts,
    IScores,
    IValidationResult,
    type ChatLogCollectContext,
    type ChatLogLine,
} from "./_base.js";
import type { APGamesInformation } from "../schemas/gameinfo.js";
import type {
    APRenderRep,
    Colourfuncs,
    MarkerFlood,
    MulticellPieceFill,
    RowCol,
} from "@abstractplay/renderer/build/schemas/schema";
import type { APMoveResult } from "../schemas/moveresults.js";
import {
    normalizeHexMove,
    RESIDUEL_CARVED_BLOCKED,
    RESIDUEL_HEX_HEIGHT,
    RESIDUEL_HEX_WIDTH,
    RhombilleEvenGraph,
    cloneState,
    reviver,
    UserFacingError,
} from "../common/index.js";
import i18next from "i18next";

export const gameApgamesEn = {
    buttons: {
        swapColours: "Swap colours",
    },
    validation: {
        INITIAL_INSTRUCTIONS_openP1: "Select three adjacent diamonds that form a hex, then place your opening piece.",
        INITIAL_INSTRUCTIONS_openP2:
            "Swap colours to take the first player's colour, or place the second piece by selecting three diamonds that form a hex.",
        INITIAL_INSTRUCTIONS: "Select three adjacent diamonds that form a hex to place a piece.",
        PARTIAL: "Select diamonds that form a hex (three adjacent diamonds). Click a selected diamond to unselect it.",
        BAD_HEX: "Those diamonds do not form a legal hex.",
        OCCUPIED_SELECTION: "The diamond {{where}} is already occupied.",
        NO_TILES: "You have no tiles left to place.",
        INVALID_PASS: "You may not pass now.",
    },
};

export const gameApresultsEn = {
    PLACE: {
        default: "{{player}} placed a piece on {{where}}.",
    },
    CLAIM: {
        default_one: "{{player}} claimed an area of {{count}} diamond.",
        default_other: "{{player}} claimed an area of {{count}} diamonds.",
        final_placement_bonus:
            "{{player}} received one bonus point because {{lastPlayer}} placed the last piece as first player.",
    },
};

type playerid = 1 | 2;
type PaletteRole = 1 | 2;

interface IHexPlacement {
    move: string;
    owner: playerid;
}

export interface IMoveState extends IIndividualState {
    currplayer: playerid;
    board: Map<string, playerid>;
    claims: Map<string, playerid>;
    hexPlacements: IHexPlacement[];
    swapped: boolean;
    tilesLeft: [number, number];
    lastmove?: string;
}

export interface IResiduelState extends IAPGameState {
    winner: playerid[];
    stack: Array<IMoveState>;
}

const TILES_PER_PLAYER = 22;

function areaFillColour(role: PaletteRole): Colourfuncs {
    return { func: "custom", default: role === 1 ? 1 : 2, palette: role === 1 ? 3 : 4 };
}

export class ResiduelGame extends GameBase {
    public static readonly gameinfo: APGamesInformation = {
        name: "Residuel",
        uid: "residuel",
        playercounts: [2],
        version: "20261213",
        dateAdded: "2026-12-13",
        description:
            "A territory game on a rhombille board: place hexagonal tiles over three diamonds, claim enclosed regions, and score by area size.",
        urls: [
            "https://kanare-abstract.com/en-ca/products/residuel",
            "https://boardgamegeek.com/boardgame/329382/residuel",
        ],
        bggid: "329382",
        people: [
            {
                type: "designer",
                name: "Michael Amundsen",
                urls: ["https://boardgamegeek.com/boardgamedesigner/133389/michael-amundsen"],
                apid: "6925c5d6-89f7-4e73-b56f-476ab8eb3444",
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
            "goal>area",
            "goal>score>eog",
            "mechanic>place",
            "mechanic>enclose",
            "components>simple>1per",
        ],
        flags: ["automove", "custom-colours", "custom-buttons", "scores", "experimental"],
        customizations: [
            { num: 1, default: 1, explanation: "Colour of player 1 pieces", player: 1 },
            { num: 2, default: 2, explanation: "Colour of player 2 pieces", player: 2 },
            {
                num: 3,
                default: 1,
                explanation: "Fill colour for areas scored as palette role 1",
            },
            {
                num: 4,
                default: 2,
                explanation: "Fill colour for areas scored as palette role 2",
            },
        ],
    };

    public readonly graph = new RhombilleEvenGraph(RESIDUEL_HEX_WIDTH, RESIDUEL_HEX_HEIGHT);
    public numplayers = 2;
    public currplayer: playerid = 1;
    public board!: Map<string, playerid>;
    public claims!: Map<string, playerid>;
    public hexPlacements!: IHexPlacement[];
    public swapped = false;
    public tilesLeft: [number, number] = [TILES_PER_PLAYER, TILES_PER_PLAYER];
    public gameover = false;
    public winner: playerid[] = [];
    public stack!: Array<IMoveState>;
    public results: Array<APMoveResult> = [];
    public variants: string[] = [];
    /** Interim hex selection for partial / canrender preview (not serialized). */
    public pendingCells: string[] = [];

    constructor(state?: IResiduelState | string, variants?: string[]) {
        super();
        if (state === undefined) {
            if (variants !== undefined) {
                this.variants = [...variants];
            }
            const fresh: IMoveState = {
                _version: ResiduelGame.gameinfo.version,
                _results: [],
                _timestamp: new Date(),
                currplayer: 1,
                board: new Map(),
                claims: new Map(),
                hexPlacements: [],
                swapped: false,
                tilesLeft: [TILES_PER_PLAYER, TILES_PER_PLAYER],
            };
            this.stack = [fresh];
        } else {
            if (typeof state === "string") {
                state = JSON.parse(state, reviver) as IResiduelState;
            }
            if (state.game !== ResiduelGame.gameinfo.uid) {
                throw new Error(`The Residuel engine cannot process a game of '${state.game}'.`);
            }
            this.gameover = state.gameover;
            this.winner = [...state.winner];
            this.variants = [...state.variants];
            this.stack = [...state.stack];
        }
        this.load();
    }

    public load(idx = -1): ResiduelGame {
        if (idx < 0) {
            idx += this.stack.length;
        }
        if (idx < 0 || idx >= this.stack.length) {
            throw new Error("Could not load the requested state from the stack.");
        }
        const state = this.stack[idx]!;
        this.currplayer = state.currplayer;
        this.board = new Map(state.board);
        this.claims = new Map(state.claims);
        this.hexPlacements = state.hexPlacements.map((h) => ({ ...h }));
        this.swapped = state.swapped;
        this.tilesLeft = [...state.tilesLeft];
        this.lastmove = state.lastmove;
        this.results = [...state._results];
        this.pendingCells = [];
        this.rebuildClaimsFromBoard();
        return this;
    }

    private syncPendingFromMove(m: string): void {
        this.pendingCells = this.parsePartial(m);
    }

    private appendPendingPieces(pieces: MulticellPieceFill[]): void {
        if (this.pendingCells.length === 0) {
            return;
        }
        const colour = this.getPlayerColour(this.currplayer);
        if (this.pendingCells.length === 3 && this.graph.isFootprint(this.pendingCells)) {
            pieces.push({
                cells: this.pendingCells.map((c) => this.toRowCol(c)) as [RowCol, ...RowCol[]],
                colour,
                id: normalizeHexMove(this.pendingCells),
            });
            return;
        }
        for (const c of this.pendingCells) {
            pieces.push({
                cells: [this.toRowCol(c)] as [RowCol, ...RowCol[]],
                colour,
                id: c,
            });
        }
    }

    public paletteRole(seat: playerid): PaletteRole {
        return this.swapped ? (seat === 1 ? 2 : 1) : seat;
    }

    public seatForPalette(role: PaletteRole): playerid {
        return this.swapped ? (role === 1 ? 2 : 1) : role;
    }

    public getPlayerColour(seat: playerid): Colourfuncs {
        const role = this.paletteRole(seat);
        return { func: "custom", default: role, palette: role };
    }

    private hexesPlaced(): number {
        return this.hexPlacements.length;
    }

    private openingComplete(): boolean {
        return this.hexesPlaced() >= 2;
    }

    private isOpenP2Choice(): boolean {
        return !this.gameover && this.hexesPlaced() === 1 && this.currplayer === 2;
    }

    public coords2algebraic(col: number, row: number): string {
        return this.graph.coords2algebraic(col, row);
    }

    public algebraic2coords(cell: string): [number, number] {
        return this.graph.algebraic2coords(cell);
    }

    private toRowCol(cell: string): RowCol {
        const [col, row] = this.algebraic2coords(cell);
        return { row, col };
    }

    private parsePartial(m: string): string[] {
        if (m.length === 0) {
            return [];
        }
        return m
            .split(",")
            .map((s) => s.trim().toLowerCase())
            .filter((s) => s.length > 0);
    }

    private cleanMoveInput(m: string): string {
        return m.toLowerCase().replace(/\s+/g, "");
    }

    /** Canonical wire form for comparison (hex diamonds sorted, pass literal). */
    private canonicalMoveWire(m: string): string {
        m = this.cleanMoveInput(m);
        if (m === "pass") {
            return "pass";
        }
        if (m.length === 0) {
            return "";
        }
        return normalizeHexMove(this.parsePartial(m));
    }

    public sameMove(move1: string, move2: string): boolean {
        return this.canonicalMoveWire(move1) === this.canonicalMoveWire(move2);
    }

    private flipOwners(): void {
        for (const [cell, who] of this.board) {
            this.board.set(cell, who === 1 ? 2 : 1);
        }
        for (const h of this.hexPlacements) {
            h.owner = h.owner === 1 ? 2 : 1;
        }
    }

    private footprintAvailable(move: string): boolean {
        const cells = this.graph.footprintCells(move);
        return cells.every((c) => !this.board.has(c));
    }

    /** Legal hex placements (for current player) that use both selected diamonds. */
    private legalFootprintsForPair(cells: string[]): string[] {
        if (cells.length !== 2) {
            return [];
        }
        const pair = new Set(cells);
        return this.moves().filter((fp) => {
            const triple = this.graph.footprintCells(fp);
            return triple.filter((c) => pair.has(c)).length === 2;
        });
    }

    private validateMoveResolvingAutocomplete(m: string): IClickResult {
        let newmove = m;
        let result = this.validateMove(m) as IClickResult;
        if (result.valid && result.autocomplete !== undefined) {
            newmove = result.autocomplete;
            result = this.validateMove(newmove) as IClickResult;
        }
        if (result.valid) {
            result.move = newmove;
        }
        return result;
    }

    public moves(player?: playerid): string[] {
        if (player === undefined) {
            player = this.currplayer;
        }
        if (this.gameover) {
            return [];
        }
        const out: string[] = [];
        if (this.isOpenP2Choice() && player === 2) {
            out.push("pass");
        }
        if (this.tilesLeft[player - 1] <= 0) {
            return out;
        }
        for (const fp of this.graph.footprints) {
            if (!this.footprintAvailable(fp)) {
                continue;
            }
            if (!this.openingAllowsPlacement(fp, player)) {
                continue;
            }
            out.push(fp);
        }
        return [...new Set(out)];
    }

    private openingAllowsPlacement(_move: string, player: playerid): boolean {
        const n = this.hexesPlaced();
        if (n === 0) {
            return player === 1;
        }
        if (n === 1) {
            if (this.swapped) {
                return player === 1;
            }
            return player === 2;
        }
        return this.openingComplete();
    }

    public getButtons(): ICustomButton[] {
        const pass = this.validateMove("pass");
        if (pass.valid && pass.complete === 1) {
            return [{ label: "apgames:buttons.residuel.swapColours", move: "pass" }];
        }
        return [];
    }

    public handleClick(move: string, row: number, col: number, piece?: string): IClickResult {
        try {
            move = this.cleanMoveInput(move);
            if (this.graph.isBlocked(row, col)) {
                return {
                    move,
                    valid: false,
                    message: i18next.t("apgames:validation._general.INVALIDCELL", {
                        cell: `${row},${col}`,
                    }),
                };
            }
            const cell = this.coords2algebraic(col, row);
            const selected = this.parsePartial(move);
            const idx = selected.indexOf(cell);
            let newmove: string;
            if (idx >= 0) {
                selected.splice(idx, 1);
                newmove = selected.join(",");
                const result = this.validateMove(newmove) as IClickResult;
                result.move = newmove;
                return result;
            }
            if (selected.length >= 3) {
                newmove = cell;
            } else {
                newmove = [...selected, cell].join(",");
            }
            const result = this.validateMoveResolvingAutocomplete(newmove);
            if (!result.valid && newmove !== move) {
                const prior = this.validateMove(move);
                if (prior.valid && prior.canrender) {
                    result.move = move;
                    result.canrender = true;
                    result.complete = prior.complete;
                } else {
                    result.move = move;
                }
            } else if (!result.valid || result.move === undefined) {
                result.move = result.valid ? newmove : move;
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
        const result: IValidationResult = {
            valid: false,
            message: i18next.t("apgames:validation._general.DEFAULT_HANDLER"),
        };
        m = m.toLowerCase().replace(/\s+/g, "");

        if (m.length === 0) {
            result.valid = true;
            result.complete = -1;
            result.canrender = true;
            if (this.isOpenP2Choice()) {
                result.message = i18next.t("apgames:validation.residuel.INITIAL_INSTRUCTIONS_openP2");
            } else if (this.hexesPlaced() === 0) {
                result.message = i18next.t("apgames:validation.residuel.INITIAL_INSTRUCTIONS_openP1");
            } else {
                result.message = i18next.t("apgames:validation.residuel.INITIAL_INSTRUCTIONS");
            }
            return result;
        }

        if (m === "pass") {
            if (!this.isOpenP2Choice()) {
                result.message = i18next.t("apgames:validation.residuel.INVALID_PASS");
                return result;
            }
            result.valid = true;
            result.complete = 1;
            result.message = i18next.t("apgames:validation._general.VALID_MOVE");
            return result;
        }

        const cells = this.parsePartial(m);
        for (const c of cells) {
            try {
                this.algebraic2coords(c);
            } catch {
                result.message = i18next.t("apgames:validation._general.INVALIDCELL", { cell: c });
                return result;
            }
            if (this.board.has(c)) {
                result.message = i18next.t("apgames:validation.residuel.OCCUPIED_SELECTION", { where: c });
                return result;
            }
        }

        if (cells.length === 1) {
            result.valid = true;
            result.complete = -1;
            result.canrender = true;
            result.message = i18next.t("apgames:validation.residuel.PARTIAL");
            return result;
        }

        if (cells.length === 2) {
            const completions = this.legalFootprintsForPair(cells);
            if (completions.length === 0) {
                result.message = i18next.t("apgames:validation.residuel.BAD_HEX");
                return result;
            }
            result.valid = true;
            result.complete = -1;
            result.canrender = true;
            result.message = i18next.t("apgames:validation.residuel.PARTIAL");
            if (completions.length === 1) {
                result.autocomplete = completions[0];
            }
            return result;
        }

        if (cells.length > 3) {
            result.message = i18next.t("apgames:validation.residuel.BAD_HEX");
            return result;
        }

        const norm = normalizeHexMove(cells);
        if (!this.graph.isFootprint(cells)) {
            result.message = i18next.t("apgames:validation.residuel.BAD_HEX");
            return result;
        }

        if (this.tilesLeft[this.currplayer - 1] <= 0) {
            result.message = i18next.t("apgames:validation.residuel.NO_TILES");
            return result;
        }

        if (!this.openingAllowsPlacement(norm, this.currplayer)) {
            result.message = i18next.t("apgames:validation._general.INVALID_MOVE", { move: m });
            return result;
        }

        if (!this.moves().includes(norm) && !this.moves().includes(m)) {
            result.message = i18next.t("apgames:validation._general.INVALID_MOVE", { move: m });
            return result;
        }

        result.valid = true;
        result.complete = 1;
        result.message = i18next.t("apgames:validation._general.VALID_MOVE");
        return result;
    }

    private emptyConnectedComponents(board: ReadonlyMap<string, playerid>): string[][] {
        const components: string[][] = [];
        const seen = new Set<string>();
        for (const start of this.graph.listCells(false) as string[]) {
            if (board.has(start) || seen.has(start)) {
                continue;
            }
            const comp: string[] = [];
            const todo = [start];
            while (todo.length > 0) {
                const c = todo.pop()!;
                if (seen.has(c) || board.has(c)) {
                    continue;
                }
                seen.add(c);
                comp.push(c);
                for (const n of this.graph.neighbours(c)) {
                    if (!board.has(n) && !seen.has(n)) {
                        todo.push(n);
                    }
                }
            }
            if (comp.length > 0) {
                components.push(comp);
            }
        }
        return components;
    }

    /**
     * Empty region wholly surrounded by occupied diamonds (board edge and carved blockers count as walls).
     */
    private isSealedEmptyComponent(comp: string[], board: ReadonlyMap<string, playerid>): boolean {
        const region = new Set(comp);
        for (const cell of comp) {
            for (const n of this.graph.neighbours(cell)) {
                if (!region.has(n) && !board.has(n)) {
                    return false;
                }
            }
        }
        return true;
    }

    private sealedEmptyComponents(board: ReadonlyMap<string, playerid>): string[][] {
        return this.emptyConnectedComponents(board).filter((comp) => this.isSealedEmptyComponent(comp, board));
    }

    /** True when some legal hex footprint lies entirely inside the empty region. */
    private emptyRegionAdmitsHexPlacement(region: ReadonlySet<string>): boolean {
        for (const fp of this.graph.footprints) {
            const cells = this.graph.footprintCells(fp);
            if (cells.every((c) => region.has(c))) {
                return true;
            }
        }
        return false;
    }

    /** Sealed empty pockets where no further hex tile can be placed inside. */
    private closedEmptyComponents(board: ReadonlyMap<string, playerid>): string[][] {
        return this.sealedEmptyComponents(board).filter((comp) => {
            const region = new Set(comp);
            return !this.emptyRegionAdmitsHexPlacement(region);
        });
    }

    private regionKey(cells: string[]): string {
        return [...cells].sort((a, b) => a.localeCompare(b)).join(",");
    }

    private adjacentHexOwners(region: string[]): Map<playerid, number> {
        const counts = new Map<playerid, number>();
        const regionSet = new Set(region);
        const touched = new Set<string>();
        for (const cell of region) {
            for (const n of this.graph.neighbours(cell)) {
                if (regionSet.has(n)) {
                    continue;
                }
                for (const h of this.hexPlacements) {
                    if (touched.has(h.move)) {
                        continue;
                    }
                    const cells = this.graph.footprintCells(h.move);
                    if (cells.some((d) => d === n)) {
                        touched.add(h.move);
                        counts.set(h.owner, (counts.get(h.owner) ?? 0) + 1);
                    }
                }
            }
        }
        return counts;
    }

    private ownerForEnclosedRegion(comp: string[], mover: playerid): playerid {
        const tally = this.adjacentHexOwners(comp);
        let owner: playerid = mover;
        let best = -1;
        for (const seat of [1, 2] as playerid[]) {
            const n = tally.get(seat) ?? 0;
            if (n > best) {
                best = n;
                owner = seat;
            }
        }
        const t1 = tally.get(1) ?? 0;
        const t2 = tally.get(2) ?? 0;
        if (t1 === t2) {
            owner = mover;
        }
        return owner;
    }

    /** Recompute enclosed regions from the current board (idempotent). */
    private rebuildClaimsFromBoard(defaultSeat: playerid = this.currplayer): void {
        const components = this.closedEmptyComponents(this.board);
        const next = new Map<string, playerid>();
        for (const comp of components) {
            const key = this.regionKey(comp);
            const prior = this.claims.get(key);
            const owner = prior ?? this.ownerForEnclosedRegion(comp, defaultSeat);
            next.set(key, owner);
        }
        this.claims = next;
    }

    private resolveNewClaims(mover: playerid): void {
        const prior = new Map(this.claims);
        this.rebuildClaimsFromBoard(mover);
        for (const [key, owner] of this.claims) {
            if (prior.has(key)) {
                continue;
            }
            this.results.push({ type: "claim", who: owner, count: key.split(",").length });
        }
    }

    private placeHex(move: string, owner: playerid): void {
        const cells = this.graph.footprintCells(move);
        for (const c of cells) {
            this.board.set(c, owner);
        }
        this.hexPlacements.push({ move, owner });
        this.tilesLeft[owner - 1]--;
        this.results.push({ type: "place", where: move });
        this.resolveNewClaims(owner);
    }

    public move(m: string, { trusted = false, partial = false } = {}): ResiduelGame {
        if (this.gameover) {
            throw new UserFacingError("MOVES_GAMEOVER", i18next.t("apgames:validation._general.MOVES_GAMEOVER"));
        }
        m = m.toLowerCase().replace(/\s+/g, "");
        if (!trusted) {
            const v = this.validateMove(m);
            if (!v.valid) {
                throw new UserFacingError("VALIDATION_GENERAL", v.message);
            }
            if (!partial && m !== "pass" && !this.moves().includes(m) && !this.moves().includes(normalizeHexMove(this.parsePartial(m)))) {
                throw new UserFacingError("VALIDATION_FAILSAFE", i18next.t("apgames:validation._general.FAILSAFE", { move: m }));
            }
        }
        if (partial) {
            if (m !== "pass") {
                this.syncPendingFromMove(m);
            }
            return this;
        }
        if (m.length === 0) {
            return this;
        }

        this.pendingCells = [];
        this.results = [];
        const mover = this.currplayer;

        if (m === "pass") {
            this.swapped = true;
            this.flipOwners();
            this.results.push({ type: "pie" });
        } else {
            const norm = normalizeHexMove(this.parsePartial(m));
            this.placeHex(norm, mover);
        }

        this.lastmove = m;
        this.currplayer = this.currplayer === 1 ? 2 : 1;
        this.checkEOG();
        this.saveState();
        return this;
    }

    private territoryScoreForSeat(seat: playerid): number {
        let total = 0;
        for (const [key, owner] of this.claims) {
            if (owner === seat) {
                total += key.split(",").length;
            }
        }
        return total;
    }

    /** Palette-2 seat receives +1 when palette 1 placed the last hex (including after colour swap). */
    private seatReceivingFinalPlacementBonus(): playerid | undefined {
        const lastPlacer = this.hexPlacements.at(-1)?.owner;
        if (lastPlacer === this.seatForPalette(1)) {
            return this.seatForPalette(2);
        }
        return undefined;
    }

    public getPlayerScore(player: playerid): number {
        let total = this.territoryScoreForSeat(player);
        if (this.gameover && this.seatReceivingFinalPlacementBonus() === player) {
            total++;
        }
        return total;
    }

    public sidebarScores(): IScores[] {
        return [
            {
                name: this.neutralAreaLabel("apgames:status.SCORES"),
                scores: [String(this.getPlayerScore(1)), String(this.getPlayerScore(2))],
            },
        ];
    }

    protected checkEOG(): ResiduelGame {
        if (this.gameover) {
            return this;
        }
        const legal = this.moves();
        if (legal.length === 0 || legal.every((mv) => mv === "pass")) {
            this.gameover = true;
            const bonusSeat = this.seatReceivingFinalPlacementBonus();
            if (bonusSeat !== undefined) {
                const lastPlacer = this.hexPlacements.at(-1)!.owner;
                this.results.push({
                    type: "claim",
                    who: bonusSeat,
                    whose: lastPlacer,
                    count: 1,
                    how: "final_placement_bonus",
                });
            }
            const scores: [number, number] = [this.getPlayerScore(1), this.getPlayerScore(2)];
            if (scores[0] > scores[1]) {
                this.winner = [1];
            } else if (scores[1] > scores[0]) {
                this.winner = [2];
            } else {
                this.winner = [];
            }
            this.results.push({ type: "eog" }, { type: "winners", players: [...this.winner] });
        }
        return this;
    }

    public state(): IResiduelState {
        return {
            game: ResiduelGame.gameinfo.uid,
            numplayers: this.numplayers,
            variants: this.variants,
            gameover: this.gameover,
            winner: [...this.winner],
            stack: [...this.stack],
        };
    }

    protected moveState(): IMoveState {
        return {
            _version: ResiduelGame.gameinfo.version,
            _results: [...this.results],
            _timestamp: new Date(),
            currplayer: this.currplayer,
            board: new Map(this.board),
            claims: new Map(this.claims),
            hexPlacements: this.hexPlacements.map((h) => ({ ...h })),
            swapped: this.swapped,
            tilesLeft: [...this.tilesLeft],
            lastmove: this.lastmove,
        };
    }

    public render(_opts?: IRenderOpts): APRenderRep {
        void _opts;
        const pieces: MulticellPieceFill[] = [];
        for (const h of this.hexPlacements) {
            pieces.push({
                cells: this.graph.footprintCells(h.move).map((c) => this.toRowCol(c)) as [RowCol, ...RowCol[]],
                colour: this.getPlayerColour(h.owner),
            });
        }
        this.appendPendingPieces(pieces);

        const markers: MarkerFlood[] = [];
        for (const [key, owner] of this.claims) {
            const role = this.paletteRole(owner);
            const pts = key.split(",").map((c) => this.toRowCol(c));
            markers.push({
                type: "flood",
                colour: areaFillColour(role),
                opacity: 0.25,
                points: pts as [RowCol, ...RowCol[]],
            });
        }

        const rep: APRenderRep = {
            renderer: "multicell",
            options: ["hide-labels"],
            board: {
                style: "rhombille-even",
                width: RESIDUEL_HEX_WIDTH,
                height: RESIDUEL_HEX_HEIGHT,
                rotate: 30,
                blocked: [...RESIDUEL_CARVED_BLOCKED] as [RowCol, ...RowCol[]],
                ...(markers.length > 0 ? { markers } : {}),
            },
            legend: {},
            pieces,
        };

        if (this.results.length > 0) {
            rep.annotations = [];
            for (const r of this.results) {
                if (r.type === "place" && r.where !== undefined) {
                    const targets = this.graph.footprintCells(r.where).map((c) => this.toRowCol(c));
                    rep.annotations.push({ type: "enter", targets: targets as [RowCol, ...RowCol[]] });
                }
            }
        }
        return rep;
    }

    public collectChatLogLine(lines: ChatLogLine[], r: APMoveResult, ctx: ChatLogCollectContext): boolean {
        switch (r.type) {
            case "place":
                this.pushSeatChatLine(lines, ctx.defaultSeat, "apresults:residuel.PLACE.default", {
                    player: this.resolveChatPlayerName(ctx.defaultSeat, ctx.players),
                    where: r.where ?? "",
                });
                return true;
            case "claim": {
                const who = (typeof r.who === "number" ? r.who : ctx.defaultSeat) as playerid;
                if (r.how === "final_placement_bonus") {
                    const lastSeat = (typeof r.whose === "number" ? r.whose : this.seatForPalette(1)) as playerid;
                    this.pushNeutralChatLine(lines, "apresults:residuel.CLAIM.final_placement_bonus", {
                        player: this.resolveChatPlayerName(who, ctx.players),
                        lastPlayer: this.resolveChatPlayerName(lastSeat, ctx.players),
                    });
                    return true;
                }
                this.pushNeutralChatLine(lines, "apresults:residuel.CLAIM.default", {
                    player: this.resolveChatPlayerName(who, ctx.players),
                    count: r.count ?? 0,
                });
                return true;
            }
            case "pie":
            case "pass":
                this.pushSeatChatLine(lines, ctx.defaultSeat, "apresults:_general.PASS.pie", {});
                return true;
            default:
                return super.collectChatLogLine(lines, r, ctx);
        }
    }

    public clone(): ResiduelGame {
        return Object.assign(new ResiduelGame(), cloneState(this) as ResiduelGame);
    }
}
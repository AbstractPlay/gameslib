import { GameBase, IAPGameState, IClickResult, IIndividualState, IValidationResult, IScores } from "./_base.js";
import type { APGamesInformation } from "../schemas/gameinfo.js";
import { APRenderRep } from "@abstractplay/renderer/build/schemas/schema";
import type { APMoveResult } from "../schemas/moveresults.js";
import { RectGrid, reviver, UserFacingError, Direction, cloneState } from "../common/index.js";
import i18next from "i18next";
export const gameApgamesEn = {
    validation: {
        DISCONNECTED: "That move would leave your pieces disconnected.",
        DISORGANIZED: "Moves must be \"organized,\" meaning that the destination cell must be orthogonal to the first cell in the ordo.",
        INITIAL_INSTRUCTIONS: "Select one of your pieces to move or start an ordo.",
        INVALID_ORDO: "The ordo '{{ordo}}' is not valid. Ordos are groups of pieces connected in a straight, orthogonal line.",
        INVALID_ORDO_MOVE: "The ordo '{{ordo}}' cannot move to {{destination}}. This is usually because of an obstruction.",
        NEED_FORWARD: "That sideways move must be followed by a forward move in the same turn.",
        INVALID_SPLIT_CHOICE: "You must choose an opponent piece in the group you want to remove.",
        NO_ORDO_CAPTURE: "An ordo move cannot be a capture.",
        PARTIAL: "Select a destination or select a second piece to form an ordo.",
        REDUNDANT_SPLIT_SUFFIX: "That capture does not require choosing which opponent group to remove.",
        SPLIT_CHOICE: "Choose an opponent piece in the group you want to remove.",
        WRONG_DIRECTION: "You may only move forward or side-to-side unless your pieces are disconnected.",
        WRONG_DIRECTION_X: "You may only move forward or side-to-side; backward moves are not allowed.",
        ORDO_IMMOBILE: "That ordo cannot move anywhere from here.",
        NO_LEGAL_MOVE_FROM: "That piece has no legal move or ordo from here.",
    },
    variants: {
        "#rules": {
            name: "Ordo Classic",
            description: "Original 2009 rules: one move per turn, orthogonal ordos only, reconnect or lose when split by capture.",
        },
        ordox: {
            name: "Ordo X",
            description: "Standard rules: sideways then mandatory forward, diagonal ordos, smaller split groups removed automatically.",
        },
    },
};


export type playerid = 1|2;

const dirsForward: Direction[][] = [["W", "NW", "N", "NE", "E"], ["E", "SE", "S", "SW", "W"]];
const dirsBackward: Direction[][] = [["SW", "S", "SE"], ["NE", "N", "NW"]];
const dirsOrthForward: Direction[] = ["N", "S"];
const dirsOrthBackward: Direction[] = ["S", "N"];
// Brought over from Perl code
// Doing the cells in this order lets us only look for ordos North and East
const cellsByDist = ["a1","a2","b1","b2","a3","b3","c1","c2","c3","a4","b4","c4","d1","d2","d3","d4","a5","b5","c5","d5","e1","e2","e3","e4","e5","a6","b6","c6","d6","e6","f1","f2","f3","f4","f5","f6","a7","b7","c7","d7","e7","f7","g1","g2","g3","g4","g5","g6","g7","a8","b8","c8","d8","e8","f8","g8","h1","h2","h3","h4","h5","h6","h7","h8","i1","i2","i3","i4","i5","i6","i7","i8","j1","j2","j3","j4","j5","j6","j7","j8"];

export interface IMoveState extends IIndividualState {
    currplayer: playerid;
    board: Map<string, playerid>;
    lastmove?: string;
};

export interface IOrdoState extends IAPGameState {
    winner: playerid[];
    stack: Array<IMoveState>;
};

export class OrdoGame extends GameBase {
    public static readonly gameinfo: APGamesInformation = {
        name: "Ordo",
        uid: "ordo",
        playercounts: [2],
        version: "20211114",
        dateAdded: "2023-05-01",
        description: "Ordo is a breakthrough connection game on a 10×8 board: reach the opponent's home row while keeping your own pieces connected.",
        notes: "In Ordo Standard (previously Ordo X), the rules are not explicit, but the official bot makes it clear that ordos (both vertical and horizontal) are allowed to move sideways.",
        urls: [
            "https://spielstein.com/games/ordo/rules/classic",
            "https://spielstein.com/games/ordo/rules",
            "https://spielstein.com/games/ordo",
            "https://boardgamegeek.com/boardgame/41006/ordo",
        ],
        bggid: "41006",
        people: [
            {
                type: "designer",
                name: "Dieter Stein",
                apid: "e7f53920-5be9-406a-9d5c-baa0316ab4f4",
                urls: ["https://spielstein.com/"]
            },
            {
                type: "coder",
                name: "Aaron Dalton (Perlkönig)",
                urls: [],
                apid: "124dd3ce-b309-4d14-9c8e-856e56241dfe",
            },
        ],
        categories: ["goal>breakthrough", "mechanic>capture",  "mechanic>move", "board>shape>rect", "board>connect>rect", "components>simple>1per"],
        flags: ["perspective", "no-moves", "custom-randomization"],
        variants: [
            { uid: "ordox", group: "rules", experimental: true },
            { uid: "#rules" },
        ],
    };

    public static coords2algebraic(x: number, y: number): string {
        return GameBase.coords2algebraic(x, y, 8);
    }
    public static algebraic2coords(cell: string): [number, number] {
        return GameBase.algebraic2coords(cell, 8);
    }

    public numplayers = 2;
    public currplayer: playerid = 1;
    public board!: Map<string, playerid>;
    public gameover = false;
    public winner: playerid[] = [];
    public variants: string[] = [];
    public stack!: Array<IMoveState>;
    public results: Array<APMoveResult> = [];
    /** Transient UI hints; not serialized. */
    private destinationHighlights: string[] = [];

    constructor(state?: IOrdoState | string | number, variants?: string[]) {
        super();
        if (state === undefined || typeof state === "number") {
            if (typeof state === "number") {
                this.numplayers = state;
            }
            this.variants = this.applyVariantConstraints(variants ?? []);
            const board = new Map<string, playerid>();
            const cols = [[2,3,6,7], [0,1,2,3,4,5,6,7,8,9], [0,1,4,5,8,9]];
            const rows = [[7, 6, 5], [0, 1, 2]];
            for (const player of [1, 2] as const) {
                const rowset = rows[player - 1];
                for (let i = 0; i < rowset.length; i++) {
                    const row = rowset[i];
                    for (const col of cols[i]) {
                        board.set(OrdoGame.coords2algebraic(col, row), player)
                    }
                }
            }
            const fresh: IMoveState = {
                _version: OrdoGame.gameinfo.version,
                _results: [],
                _timestamp: new Date(),
                currplayer: 1,
                board,
            };
            this.stack = [fresh];
        } else {
            if (typeof state === "string") {
                state = JSON.parse(state, reviver) as IOrdoState;
            }
            if (state.game !== OrdoGame.gameinfo.uid) {
                throw new Error(`The Ordo engine cannot process a game of '${state.game}'.`);
            }
            this.gameover = state.gameover;
            this.winner = [...state.winner];
            this.variants = state.variants;
            this.stack = [...state.stack];
        }
        this.load();
    }

    public load(idx = -1): OrdoGame {
        if (idx < 0) {
            idx += this.stack.length;
        }
        if ( (idx < 0) || (idx >= this.stack.length) ) {
            throw new Error("Could not load the requested state from the stack.");
        }

        const state = this.stack[idx];
        this.currplayer = state.currplayer;
        this.board = new Map(state.board);
        this.lastmove = state.lastmove;
        this.results = [...state._results];
        this.destinationHighlights = [];
        return this;
    }

    private clearDestinationHighlights(): void {
        this.destinationHighlights = [];
    }

    private ordoEndpointOrder(cellA: string, cellB: string): [string, string] {
        const [xA, yA] = OrdoGame.algebraic2coords(cellA);
        const [xB, yB] = OrdoGame.algebraic2coords(cellB);
        if (xA < xB || (xA === xB && yA < yB)) {
            return [cellA, cellB];
        }
        return [cellB, cellA];
    }

    private normalizeOrdoLegBody(body: string): string {
        const slide = /^([a-z]\d:[a-z]\d)-([a-z]\d)$/.exec(body);
        if (slide === null) {
            return body;
        }
        const cell1 = slide[1]!.split(":")[0]!;
        const cell2 = slide[1]!.split(":")[1]!;
        const dest = slide[2]!;
        const [left, right] = this.ordoEndpointOrder(cell1, cell2);
        const start = this.getOrdo(left, right);
        if (start === undefined) {
            return body;
        }
        let moved = this.isOrdoX
            ? this.getMovedOrdoParallel(left, right, dest)
            : this.getMovedOrdo(left, right, dest);
        if (moved === undefined && !this.isOrdoX) {
            moved = this.getMovedOrdo(cell1, cell2, dest);
        }
        if (moved === undefined) {
            return body;
        }
        const leftIdx = start.indexOf(left);
        if (leftIdx < 0) {
            return body;
        }
        const destLeft = moved[leftIdx]!;
        return `${left}:${right}-${destLeft}`;
    }

    private normalizeTurnMove(m: string): string {
        m = m.toLowerCase().replace(/\s+/g, "");
        if (m.length === 0) {
            return m;
        }
        return m.split(",")
            .filter((s) => s.length > 0)
            .map((leg) => {
                const { body, dropKey } = this.parseLegToken(leg);
                let norm = this.normalizeOrdoLegBody(body);
                const orderedOrdo = /^([a-z]\d):([a-z]\d)$/.exec(norm);
                if (orderedOrdo !== null) {
                    const [l, r] = this.ordoEndpointOrder(orderedOrdo[1]!, orderedOrdo[2]!);
                    norm = `${l}:${r}`;
                }
                return dropKey === undefined ? norm : `${norm}:${dropKey}`;
            })
            .join(",");
    }

    public getPlayerPieces(player: number): number {
        return [...this.board.values()].filter(p => p === player).length;
    }

    public sidebarScores(): IScores[] {
        return [
            { name: this.neutralAreaLabel("apgames:status.PIECESREMAINING"), scores: [this.getPlayerPieces(1), this.getPlayerPieces(2)] }
        ]
    }

    private get isOrdoX(): boolean {
        return this.variants.includes("ordox");
    }

    private opponent(player: playerid): playerid {
        return player === 1 ? 2 : 1;
    }

    private bearingIsSideways(bearing: Direction): boolean {
        return bearing === "E" || bearing === "W";
    }

    private bearingIsForward(bearing: Direction, player: playerid): boolean {
        return dirsForward[player - 1].includes(bearing) && !this.bearingIsSideways(bearing);
    }

    private legIsCapture(leg: string): boolean {
        return leg.includes("x");
    }

    /** Spielstein-style singles use `-` onto an enemy; AP notation uses `x`. */
    private normalizeDashCaptureNotation(m: string): string {
        return m.split(",")
            .filter((s) => s.length > 0)
            .map((leg) => {
                const { body, dropKey } = this.parseLegToken(leg);
                if (body.includes(":")) {
                    return dropKey === undefined ? body : `${body}:${dropKey}`;
                }
                const dash = /^([a-z]\d)-([a-z]\d)$/.exec(body);
                if (dash !== null) {
                    const to = dash[2]!;
                    if (this.board.has(to) && this.board.get(to) !== this.currplayer) {
                        const cap = `${dash[1]}x${to}`;
                        return dropKey === undefined ? cap : `${cap}:${dropKey}`;
                    }
                }
                return dropKey === undefined ? body : `${body}:${dropKey}`;
            })
            .join(",");
    }

  /** Parsed leg body (no :dropKey) and optional drop suffix on that leg. */
    private parseLegToken(token: string): { body: string; dropKey?: string } {
        const ordoSuffix = /^([a-z]\d:[a-z]\d-[a-z]\d):([a-z]\d+)$/.exec(token);
        if (ordoSuffix !== null) {
            return { body: ordoSuffix[1]!, dropKey: ordoSuffix[2] };
        }
        const singleSuffix = /^([a-z]\d(?:x|-)[a-z]\d):([a-z]\d+)$/.exec(token);
        if (singleSuffix !== null) {
            return { body: singleSuffix[1]!, dropKey: singleSuffix[2] };
        }
        return { body: token };
    }

    private appendSplitChoice(move: string, cell: string): string {
        if (move.includes(",")) {
            const parts = move.split(",");
            const lastTok = this.parseLegToken(parts[parts.length - 1]!);
            if (lastTok.dropKey === undefined) {
                parts[parts.length - 1] = `${lastTok.body}:${cell}`;
                return parts.join(",");
            }
            const firstTok = this.parseLegToken(parts[0]!);
            if (firstTok.dropKey === undefined) {
                parts[0] = `${firstTok.body}:${cell}`;
                return parts.join(",");
            }
            return move;
        }
        return `${move}:${cell}`;
    }

    private parseTurnMove(m: string): { legs: Array<{ body: string; dropKey?: string }> } {
        const parts = m.split(",").filter((s) => s.length > 0);
        return { legs: parts.map((p) => this.parseLegToken(p)) };
    }

    private ordoAxisHorizontal(cell1: string, cell2: string): boolean {
        const [x1, y1] = OrdoGame.algebraic2coords(cell1);
        const [x2, y2] = OrdoGame.algebraic2coords(cell2);
        const bearing = RectGrid.bearing(x1, y1, x2, y2);
        return bearing === "E" || bearing === "W";
    }

    /** Ordo X: E/W ordo slides (along rank for horizontal ordos, off the file for vertical). */
    private ordoSidewaysSlideDirs(): Direction[] {
        return ["E", "W"];
    }

    private connectedComponents(player: playerid, board: Map<string, playerid>): string[][] {
        const pieces = [...board.entries()].filter((e) => e[1] === player).map((e) => e[0]);
        if (pieces.length === 0) {
            return [];
        }
        const grid = new RectGrid(10, 8);
        const unvisited = new Set(pieces);
        const components: string[][] = [];
        while (unvisited.size > 0) {
            const start = unvisited.values().next().value!;
            const comp: string[] = [];
            const todo: string[] = [start];
            while (todo.length > 0) {
                const cell = todo.pop()!;
                if (!unvisited.has(cell)) {
                    continue;
                }
                unvisited.delete(cell);
                comp.push(cell);
                const [x, y] = OrdoGame.algebraic2coords(cell);
                for (const n of grid.adjacencies(x, y)) {
                    const nCell = OrdoGame.coords2algebraic(...n);
                    if (unvisited.has(nCell)) {
                        todo.push(nCell);
                    }
                }
            }
            components.push(comp);
        }
        return components;
    }

    /**
     * After a capture at captureSquare (mover already on that cell), return opponent cells to
     * remove per Ordo X split rules. `undefined` = tie among largest needs dropKey. `null` = bad key.
     */
    private splitRemovalCells(
        victim: playerid,
        board: Map<string, playerid>,
        dropKey?: string,
    ): string[] | undefined | null {
        const components = this.connectedComponents(victim, board);
        if (components.length <= 1) {
            return [];
        }
        const maxSize = Math.max(...components.map((c) => c.length));
        const largest = components.filter((c) => c.length === maxSize);
        const smaller = components.filter((c) => c.length < maxSize);
        const remove = [...smaller.flat()];
        if (largest.length === 1) {
            return remove;
        }
        if (dropKey === undefined) {
            return undefined;
        }
        const doomed = largest.find((c) => c.includes(dropKey));
        if (doomed === undefined) {
            return null;
        }
        remove.push(...doomed);
        return [...new Set(remove)];
    }

    private cloneForSim(): OrdoGame {
        const g = Object.assign(new OrdoGame(), cloneState(this) as OrdoGame);
        g.variants = [...this.variants];
        return g;
    }

    private firstLegToken(leg: { body: string; dropKey?: string }): string {
        return leg.dropKey === undefined ? leg.body : `${leg.body}:${leg.dropKey}`;
    }

    /** Board after applying the first leg of a compound Ordo X turn (comma-separated). */
    private simAfterFirstLeg(move: string): OrdoGame | undefined {
        const { legs } = this.parseTurnMove(this.normalizeTurnMove(move));
        if (legs.length === 0) {
            return;
        }
        const sim = this.cloneForSim();
        if (sim.applyLegBody(this.firstLegToken(legs[0]!), sim.currplayer) !== "ok") {
            return;
        }
        return sim;
    }

    /** True when `move` is a completed sideways leg that still needs a forward leg (Ordo X). */
    /** Ordo X turn with a comma still awaiting the rest of the compound (e.g. `d5-i5,i7:i5`). */
    private isOrdoXCompoundPartial(move: string): boolean {
        if (!this.isOrdoX || !move.includes(",")) {
            return false;
        }
        const norm = this.normalizeTurnMove(move.toLowerCase().replace(/\s+/g, ""));
        const v = this.validateMove(norm);
        return v.valid && v.complete === -1;
    }

    private needsForwardFollowUp(move: string): boolean {
        const norm = this.normalizeTurnMove(move.toLowerCase().replace(/\s+/g, ""));
        if (norm.includes(",")) {
            return false;
        }
        const { legs } = this.parseTurnMove(norm);
        if (legs.length !== 1) {
            return false;
        }
        const { body, dropKey } = legs[0]!;
        const vr = this.validateSingleLegOrdoX(body, true, dropKey, "any");
        return vr.valid && vr.complete === 1 && this.isSidewaysLeg(body);
    }

    /**
     * Ordo X compound-turn clicks (sideways then forward). Returns undefined when ordinary click rules apply.
     */
    private buildOrdoXClickMove(move: string, cell: string): string | undefined {
        const norm = move.toLowerCase().replace(/\s+/g, "");
        if (this.needsForwardFollowUp(norm)) {
            return this.buildForwardLegStartFromSideways(norm, cell);
        }

        const { legs } = this.parseTurnMove(norm);
        if (legs.length === 2) {
            const sim = this.simAfterFirstLeg(norm);
            if (sim === undefined) {
                return undefined;
            }
            const second = legs[1]!;
            const v2 = sim.validateSingleLegOrdoX(second.body, true, second.dropKey, "forward");
            if (v2.valid && v2.complete === -1) {
                return this.buildForwardLegContinuation(norm, cell, sim, second.body);
            }
        }
        return undefined;
    }

    /** After a completed sideways leg, the next click only selects the forward leg anchor (no destination dots yet). */
    private buildForwardLegStartFromSideways(sidewaysLeg: string, cell: string): string | undefined {
        const { body, dropKey } = this.parseLegToken(sidewaysLeg);
        const token = dropKey === undefined ? body : `${body}:${dropKey}`;
        const sim = this.cloneForSim();
        if (sim.applyLegBody(token, sim.currplayer) !== "ok") {
            return undefined;
        }
        if (!sim.board.has(cell) || sim.board.get(cell) !== sim.currplayer) {
            return undefined;
        }
        return `${sidewaysLeg},${cell}`;
    }

    private buildForwardLegContinuation(
        fullMove: string,
        cell: string,
        sim: OrdoGame,
        secondBody: string,
    ): string {
        const firstTok = this.parseTurnMove(fullMove).legs[0]!;
        const prefix = this.firstLegToken(firstTok);
        const ordoPartial = /^([a-z]\d):([a-z]\d)$/.exec(secondBody);
        if (ordoPartial !== null) {
            const [ordo1, ordo2] = [ordoPartial[1]!, ordoPartial[2]!];
            const [epLeft, epRight] = sim.ordoEndpointOrder(ordo1, ordo2);
            const slideDests = sim.ordoSlideDestinationCells(epLeft, epRight, "forward");
            if (slideDests.includes(cell)) {
                return this.normalizeTurnMove(`${prefix},${secondBody}-${cell}`);
            }
            if (ordo1 === cell || ordo2 === cell) {
                const canon = `${epLeft}:${epRight}`;
                if (secondBody === canon) {
                    return fullMove;
                }
                return `${prefix},${cell}`;
            }
            if (sim.board.has(cell) && sim.board.get(cell) === sim.currplayer) {
                return `${prefix},${ordo1}:${cell}`;
            }
            if (!sim.board.has(cell)) {
                return this.normalizeTurnMove(`${prefix},${secondBody}-${cell}`);
            }
            return `${fullMove}`;
        }
        if (/^[a-z]\d$/.test(secondBody)) {
            return this.buildForwardLegFromAnchor(prefix, secondBody, cell, sim);
        }
        return fullMove;
    }

    private forwardOrdoPairBody(sim: OrdoGame, anchor: string, partner: string): string | undefined {
        for (const named of [`${anchor}:${partner}`, `${partner}:${anchor}`]) {
            const [c1, c2] = named.split(":");
            if (c1 === undefined || c2 === undefined) {
                continue;
            }
            if (!sim.validateSingleLegOrdoX(named, true, undefined, "forward").valid) {
                continue;
            }
            const [left, right] = sim.ordoEndpointOrder(c1, c2);
            return `${left}:${right}`;
        }
        return undefined;
    }

    private buildForwardLegFromAnchor(prefix: string, anchor: string, cell: string, sim: OrdoGame): string {
        if (cell === anchor) {
            return `${prefix},${anchor}`;
        }
        if (sim.board.has(cell) && sim.board.get(cell) === sim.currplayer) {
            const ordoBody = this.forwardOrdoPairBody(sim, anchor, cell);
            if (ordoBody !== undefined) {
                return `${prefix},${ordoBody}`;
            }
            const slide = `${anchor}-${cell}`;
            const cap = `${anchor}x${cell}`;
            if (sim.validateSingleLegOrdoX(slide, false, undefined, "forward").valid) {
                return `${prefix},${slide}`;
            }
            if (sim.validateSingleLegOrdoX(cap, false, undefined, "forward").valid) {
                return `${prefix},${cap}`;
            }
        } else if (!sim.board.has(cell)) {
            const slide = `${anchor}-${cell}`;
            if (sim.validateSingleLegOrdoX(slide, false, undefined, "forward").valid) {
                return `${prefix},${slide}`;
            }
        } else if (sim.board.has(cell) && sim.board.get(cell) !== sim.currplayer) {
            const cap = `${anchor}x${cell}`;
            if (sim.validateSingleLegOrdoX(cap, false, undefined, "forward").valid) {
                return `${prefix},${cap}`;
            }
        }
        return "";
    }

    private parallelOrdoEnd(
        ordoStart: string[],
        bearing: Direction,
        distance: number,
    ): string[] | undefined {
        const grid = new RectGrid(10, 8);
        const ordoSet = new Set(ordoStart);
        const result: string[] = [];
        for (const cell of ordoStart) {
            const [x, y] = OrdoGame.algebraic2coords(cell);
            const ray = grid.ray(x, y, bearing).slice(0, distance).map((pt) => OrdoGame.coords2algebraic(...pt));
            if (ray.length < distance) {
                return;
            }
            for (const next of ray) {
                if (this.board.has(next) && !ordoSet.has(next)) {
                    return;
                }
            }
            result.push(ray[ray.length - 1]!);
        }
        for (let i = 0; i < result.length; i++) {
            const cell = result[i]!;
            if (this.board.has(cell) && !ordoSet.has(cell)) {
                return;
            }
        }
        return result;
    }

    /**
     * Bearing and distance for a parallel ordo slide to `destination`. Orth-aligned slides take priority
     * for `any`/`sideways`; `forward` prefers non-sideways bearings when the orth match would be E/W.
     */
    private ordoParallelSlideGeometry(
        ordo1: string,
        ordo2: string,
        destination: string,
        legDirMode: "any" | "forward" | "sideways" = "any",
    ): { bearing: Direction; distance: number; ordoStart: string[] } | undefined {
        const ordoStart = this.getOrdo(ordo1, ordo2);
        if (ordoStart === undefined) {
            return;
        }
        const [xDest, yDest] = OrdoGame.algebraic2coords(destination);
        const coords = ordoStart.map((c) => OrdoGame.algebraic2coords(c));
        const orth = coords.find((pt) => RectGrid.isOrth(...pt, xDest, yDest));
        const candidates: { bearing: Direction; distance: number }[] = [];
        const seen = new Set<string>();
        const push = (bearing: Direction | undefined, fromX: number, fromY: number): void => {
            if (bearing === undefined) {
                return;
            }
            const distance = RectGrid.distance(fromX, fromY, xDest, yDest);
            const key = `${bearing}:${distance}`;
            if (seen.has(key)) {
                return;
            }
            seen.add(key);
            candidates.push({ bearing, distance });
        };
        if (orth !== undefined) {
            push(RectGrid.bearing(...orth, xDest, yDest), orth[0], orth[1]);
        }
        for (const cell of ordoStart) {
            const [x, y] = OrdoGame.algebraic2coords(cell);
            push(RectGrid.bearing(x, y, xDest, yDest), x, y);
        }
        const order = legDirMode === "any" && orth !== undefined
            ? candidates
            : candidates;
        for (const c of order) {
            if (legDirMode === "forward" && this.bearingIsSideways(c.bearing)) {
                continue;
            }
            if (legDirMode === "sideways" && !this.bearingIsSideways(c.bearing)) {
                continue;
            }
            if (this.parallelOrdoEnd(ordoStart, c.bearing, c.distance) !== undefined) {
                return { bearing: c.bearing, distance: c.distance, ordoStart };
            }
        }
        return undefined;
    }

    private getMovedOrdoParallel(
        ordo1: string,
        ordo2: string,
        destination: string,
        legDirMode: "any" | "forward" | "sideways" = "any",
    ): string[] | undefined {
        if (!this.isOrdo(ordo1, ordo2)) {
            return;
        }
        const geom = this.ordoParallelSlideGeometry(ordo1, ordo2, destination, legDirMode);
        if (geom === undefined) {
            return;
        }
        return this.parallelOrdoEnd(geom.ordoStart, geom.bearing, geom.distance);
    }

    private canOrdoMoveParallel(
        ordo1: string,
        ordo2: string,
        destination: string,
        legDirMode: "any" | "forward" | "sideways" = "any",
    ): boolean {
        return this.getMovedOrdoParallel(ordo1, ordo2, destination, legDirMode) !== undefined;
    }

    public moves(): string[] {
        if (this.gameover) {
            return [];
        }
        return [];
    }

    public hasAnyLegalMove(player?: playerid): boolean {
        return this.findOneLegalMove(player) !== undefined;
    }

    public findOneLegalMove(player?: playerid): string | undefined {
        if (this.gameover) {
            return undefined;
        }
        if (player === undefined) {
            player = this.currplayer;
        }
        if (this.isOrdoX) {
            return this.findOneLegalMoveOrdoX(player);
        }
        return this.findOneLegalMoveClassic(player);
    }

    private movesClassic(player?: playerid, permissive = false): string[] {
        if (this.gameover) { return []; }
        if (player === undefined) {
            player = this.currplayer;
        }
        const moves: string[] = [];

        const playerPieces = [...this.board.entries()].filter(e => e[1] === player).map(e => e[0]);
        if (playerPieces.length === 0) { return []; }
        const grid = new RectGrid(10, 8);
        const connected = this.isConnected(player);

        // Single moves first
        const dirsSingle = [...dirsForward[player - 1]];
        if (! connected) {
            dirsSingle.push(...dirsBackward[player - 1]);
        }
        for (const cell of playerPieces) {
            const [xStart, yStart] = OrdoGame.algebraic2coords(cell);
            for (const dir of dirsSingle) {
                const ray = grid.ray(xStart, yStart, dir);
                for (const [xNext, yNext] of ray) {
                    const next = OrdoGame.coords2algebraic(xNext, yNext);
                    if (! this.board.has(next)) {
                        moves.push(`${cell}-${next}`);
                    } else {
                        if (! playerPieces.includes(next)) {
                            moves.push(`${cell}x${next}`);
                        }
                        break;
                    }
                }
            }
        }

        // Horizontal ordos
        for (const start of cellsByDist) {
            if (! playerPieces.includes(start)) { continue; }
            const [xStart, yStart] = OrdoGame.algebraic2coords(start);
            const ray = grid.ray(xStart, yStart, "E");
            for (let len = 0; len < ray.length; len++) {
                const [xNext, yNext] = ray[len];
                const next = OrdoGame.coords2algebraic(xNext, yNext);
                if (! playerPieces.includes(next)) { break; }
                const ordo: [number, number][] = [[xStart, yStart], ...ray.slice(0, len + 1)];
                const dirs: Direction[] = [dirsOrthForward[player - 1]];
                if (! connected) {
                    dirs.push(dirsOrthBackward[player - 1]);
                }
                for (const dir of dirs) {
                    const rays = ordo.map(p => grid.ray(...p, dir));
                    for (let dist = 0; dist < rays[0].length; dist++) {
                        let blocked = false;
                        for (const r of rays) {
                            if (this.board.has(OrdoGame.coords2algebraic(...r[dist]))) {
                                blocked = true;
                                break;
                            }
                        }
                        if (! blocked) {
                            const dest = OrdoGame.coords2algebraic(...rays[0][dist]);
                            moves.push(`${start}:${next}-${dest}`);
                            if (permissive) {
                                const otherDest = OrdoGame.coords2algebraic(...rays[rays.length - 1][dist]);
                                moves.push(`${next}:${start}-${otherDest}`);
                            }
                        } else {
                            break;
                        }
                    }
                }
            }
        }

        // Vertical ordos
        for (const start of cellsByDist) {
            if (! playerPieces.includes(start)) { continue; }
            const [xStart, yStart] = OrdoGame.algebraic2coords(start);
            const ray = grid.ray(xStart, yStart, "N");
            for (let len = 0; len < ray.length; len++) {
                const [xNext, yNext] = ray[len];
                const next = OrdoGame.coords2algebraic(xNext, yNext);
                if (! playerPieces.includes(next)) { break; }
                const ordo: [number, number][] = [[xStart, yStart], ...ray.slice(0, len + 1)];
                const dirs: Direction[] = ["E", "W"];
                for (const dir of dirs) {
                    const rays = ordo.map(p => grid.ray(...p, dir));
                    for (let dist = 0; dist < rays[0].length; dist++) {
                        let blocked = false;
                        for (const r of rays) {
                            if (this.board.has(OrdoGame.coords2algebraic(...r[dist]))) {
                                blocked = true;
                                break;
                            }
                        }
                        if (! blocked) {
                            const dest = OrdoGame.coords2algebraic(...rays[0][dist]);
                            moves.push(`${start}:${next}-${dest}`);
                            if (permissive) {
                                const otherDest = OrdoGame.coords2algebraic(...rays[rays.length - 1][dist]);
                                moves.push(`${next}:${start}-${otherDest}`);
                            }
                        } else {
                            break;
                        }
                    }
                }
            }
        }

        // Test each move to make sure the group is still connected
        return moves.filter(m => {
            if (m.includes(":")) {
                const [cell1, cell2, right] = m.split(/[:-]/);
                const ordoStart = this.getOrdo(cell1, cell2);
                const ordoEnd = this.getMovedOrdo(cell1, cell2, right);
                if ( (ordoStart === undefined) || (ordoEnd === undefined) ) {
                    throw new Error("An error occurred while calculating ordos.");
                }
                const cloned: OrdoGame = Object.assign(new OrdoGame(), cloneState(this) as OrdoGame);
                for (const cell of ordoStart) {
                    cloned.board.delete(cell);
                }
                for (const cell of ordoEnd) {
                    cloned.board.set(cell, this.currplayer);
                }
                return cloned.isConnected(this.currplayer);
            } else {
                const [from, to] = m.split(/[-x]/);
                const cloned: OrdoGame = Object.assign(new OrdoGame(), cloneState(this) as OrdoGame);
                cloned.board.delete(from);
                cloned.board.set(to, this.currplayer);
                return cloned.isConnected(this.currplayer);
            }
        });
    }

    private legStaysConnected(
        sim: OrdoGame,
        legBody: string,
        player: playerid,
        legDirMode: "any" | "forward" | "sideways" = "any",
    ): boolean {
        const trial = Object.assign(new OrdoGame(), cloneState(sim) as OrdoGame);
        trial.variants = [...sim.variants];
        trial.currplayer = player;
        if (trial.applyLegSlideOnly(legBody, player, legDirMode) !== "ok") {
            return false;
        }
        return trial.isConnected(player);
    }

    private ordoSlidePlacement(
        start: string,
        end: string,
        dest: string,
        legDirMode: "any" | "forward" | "sideways" = "any",
    ): { ordoStart: string[]; ordoEnd: string[] } | undefined {
        const ordoStart = this.getOrdo(start, end);
        if (ordoStart === undefined) {
            return;
        }
        const ordoEnd = this.isOrdoX
            ? this.getMovedOrdoParallel(start, end, dest, legDirMode)
            : this.getMovedOrdo(start, end, dest);
        if (ordoEnd === undefined) {
            return;
        }
        return { ordoStart, ordoEnd };
    }

    /** Slide or ordo move only; capture does not remove victim yet. */
    private applyLegSlideOnly(
        legBody: string,
        player: playerid,
        legDirMode: "any" | "forward" | "sideways" = "any",
    ): "ok" | "bad" {
        if (!legBody.includes(":")) {
            const [from, to] = legBody.split(/[-x]/);
            if (!this.board.has(from) || this.board.get(from) !== player) {
                return "bad";
            }
            this.board.delete(from);
            this.board.set(to, player);
            return "ok";
        }
        const [cell1, cell2, dest] = legBody.split(/[:-]/);
        const slide = this.ordoSlidePlacement(cell1, cell2, dest, legDirMode);
        if (slide === undefined) {
            return "bad";
        }
        for (const cell of slide.ordoStart) {
            this.board.delete(cell);
        }
        for (const cell of slide.ordoEnd) {
            this.board.set(cell, player);
        }
        return "ok";
    }

    private applySplitTrim(player: playerid, dropKey?: string): "ok" | "tie" | "bad" {
        const victim = this.opponent(player);
        const rem = this.splitRemovalCells(victim, this.board, dropKey);
        if (rem === undefined) {
            return "tie";
        }
        if (rem === null) {
            return "bad";
        }
        for (const cell of rem) {
            this.board.delete(cell);
        }
        return "ok";
    }

    private applyLegBody(
        legToken: string,
        player: playerid,
        dropKeyOverride?: string,
        legDirMode: "any" | "forward" | "sideways" = "any",
    ): "ok" | "tie" | "bad" {
        const { body, dropKey: parsedDrop } = this.parseLegToken(legToken);
        const dropKey = dropKeyOverride ?? parsedDrop;
        if (this.applyLegSlideOnly(body, player, legDirMode) !== "ok") {
            return "bad";
        }
        if (!this.legIsCapture(body)) {
            return this.isConnected(player) ? "ok" : "bad";
        }
        const trim = this.applySplitTrim(player, dropKey);
        if (trim !== "ok") {
            return trim;
        }
        return this.isConnected(player) ? "ok" : "bad";
    }

    private legSuffixVariants(legBody: string): string[] {
        if (!this.legIsCapture(legBody)) {
            return [legBody];
        }
        const sim = this.cloneForSim();
        if (sim.applyLegSlideOnly(legBody, sim.currplayer) !== "ok") {
            return [];
        }
        const victim = sim.opponent(sim.currplayer);
        const rem = sim.splitRemovalCells(victim, sim.board);
        if (rem === undefined) {
            const components = sim.connectedComponents(victim, sim.board);
            const maxSize = Math.max(...components.map((c) => c.length));
            const largest = components.filter((c) => c.length === maxSize);
            return largest.map((c) => `${legBody}:${c[0]!}`);
        }
        return [legBody];
    }

    private forwardOrdoDirs(player: playerid, horizontal: boolean): Direction[] {
        const diag = player === 1 ? (["NE", "NW"] as Direction[]) : (["SE", "SW"] as Direction[]);
        const orth = dirsOrthForward[player - 1];
        if (horizontal) {
            return [orth, ...diag, "E", "W"];
        }
        return [orth, ...diag, "E", "W"];
    }

    private listRawLegs(sim: OrdoGame, player: playerid, mode: "forward" | "sideways"): string[] {
        const legs: string[] = [];
        const board = sim.board;
        const playerPieces = [...board.entries()].filter((e) => e[1] === player).map((e) => e[0]);
        const grid = new RectGrid(10, 8);

        const singleDirs: Direction[] = [];
        if (mode === "forward") {
            for (const d of dirsForward[player - 1]) {
                if (sim.bearingIsForward(d, player)) {
                    singleDirs.push(d);
                }
            }
        } else {
            singleDirs.push("E", "W");
        }

        for (const cell of playerPieces) {
            const [xStart, yStart] = OrdoGame.algebraic2coords(cell);
            for (const dir of singleDirs) {
                const ray = grid.ray(xStart, yStart, dir);
                for (const [xNext, yNext] of ray) {
                    const next = OrdoGame.coords2algebraic(xNext, yNext);
                    if (!board.has(next)) {
                        legs.push(`${cell}-${next}`);
                    } else if (board.get(next) !== player) {
                        legs.push(`${cell}x${next}`);
                        break;
                    } else {
                        break;
                    }
                }
            }
        }

        for (const start of cellsByDist) {
            if (!playerPieces.includes(start)) { continue; }
            const [xStart, yStart] = OrdoGame.algebraic2coords(start);
            for (const axis of ["E", "N"] as Direction[]) {
                const ray = grid.ray(xStart, yStart, axis);
                for (let len = 0; len < ray.length; len++) {
                    const [xNext, yNext] = ray[len];
                    const next = OrdoGame.coords2algebraic(xNext, yNext);
                    if (!playerPieces.includes(next)) { break; }
                    const horizontal = axis === "E";
                    const dirs = mode === "forward"
                        ? sim.forwardOrdoDirs(player, horizontal).filter((d) => !sim.bearingIsSideways(d))
                        : sim.ordoSidewaysSlideDirs();
                    const ordoCells = new Set(
                        [[xStart, yStart], ...ray.slice(0, len + 1)].map((p) =>
                            OrdoGame.coords2algebraic(p[0]!, p[1]!),
                        ),
                    );
                    for (const dir of dirs) {
                        const ordo: [number, number][] = [[xStart, yStart], ...ray.slice(0, len + 1)];
                        const rays = ordo.map((p) => grid.ray(p[0]!, p[1]!, dir));
                        const rayLen = rays[0]?.length ?? 0;
                        for (let dist = 0; dist < rayLen; dist++) {
                            let blocked = false;
                            for (const r of rays) {
                                const step = r[dist];
                                if (step === undefined) {
                                    blocked = true;
                                    break;
                                }
                                const stepCell = OrdoGame.coords2algebraic(...step);
                                if (board.has(stepCell) && !ordoCells.has(stepCell)) {
                                    blocked = true;
                                    break;
                                }
                            }
                            if (!blocked) {
                                const dest = OrdoGame.coords2algebraic(...rays[0]![dist]!);
                                legs.push(`${start}:${next}-${dest}`);
                            } else {
                                break;
                            }
                        }
                    }
                }
            }
        }
        return legs;
    }

    private findOneLegalMoveClassic(player: playerid): string | undefined {
        const list = this.movesClassic(player);
        const first = list[0];
        return first === undefined ? undefined : this.normalizeTurnMove(first);
    }

    private findOneLegalMoveOrdoX(player: playerid): string | undefined {
        for (const leg of this.listRawLegs(this, player, "forward")) {
            if (!this.legStaysConnected(this, leg, player)) {
                continue;
            }
            for (const v of this.legSuffixVariants(leg)) {
                const sim = this.cloneForSim();
                if (sim.applyLegBody(v, player) === "ok") {
                    return this.normalizeTurnMove(v);
                }
            }
        }
        for (const side of this.listRawLegs(this, player, "sideways")) {
            if (!this.legStaysConnected(this, side, player)) {
                continue;
            }
            for (const first of this.legSuffixVariants(side)) {
                const sim = this.cloneForSim();
                if (sim.applyLegBody(first, player) !== "ok") {
                    continue;
                }
                for (const fwd of sim.listRawLegs(sim, player, "forward")) {
                    if (!sim.legStaysConnected(sim, fwd, player)) {
                        continue;
                    }
                    for (const fv of sim.legSuffixVariants(fwd)) {
                        const sim2 = this.cloneForSim();
                        if (sim2.applyLegBody(first, player) !== "ok") {
                            continue;
                        }
                        if (sim2.applyLegBody(fv, player) === "ok") {
                            return this.normalizeTurnMove(`${first},${fv}`);
                        }
                    }
                }
            }
        }
        return undefined;
    }

    private legDestinationCell(legBody: string): string | undefined {
        if (legBody.includes(":")) {
            const parts = legBody.split(/[:-]/);
            return parts[2];
        }
        const parts = legBody.split(/[-x]/);
        return parts[1];
    }

    private singletonDestinationCells(
        from: string,
        dirMode: "any" | "forward" | "sideways" = "any",
    ): string[] {
        const player = this.currplayer;
        const out = new Set<string>();
        if (this.isOrdoX) {
            const modes: Array<"forward" | "sideways"> =
                dirMode === "any" ? ["forward", "sideways"]
                : dirMode === "forward" ? ["forward"] : ["sideways"];
            for (const mode of modes) {
                for (const leg of this.listRawLegs(this, player, mode)) {
                    if (!leg.includes(":") && leg.startsWith(`${from}-`)) {
                        if (this.legStaysConnected(this, leg, player)) {
                            const dest = this.legDestinationCell(leg);
                            if (dest !== undefined) {
                                out.add(dest);
                            }
                        }
                    }
                    if (!leg.includes(":") && leg.startsWith(`${from}x`)) {
                        if (this.legStaysConnected(this, leg, player)) {
                            const dest = this.legDestinationCell(leg);
                            if (dest !== undefined) {
                                out.add(dest);
                            }
                        }
                    }
                }
            }
        } else {
            for (const m of this.movesClassic(player)) {
                if (m.includes(":")) {
                    continue;
                }
                const [fromCell, to] = m.split(/[-x]/);
                if (fromCell !== from || to === undefined) {
                    continue;
                }
                out.add(to);
            }
        }
        return [...out];
    }

    private isStraightOwnedLine(cell1: string, cell2: string, player: playerid): boolean {
        if (cell1 === cell2) {
            return false;
        }
        const [x1, y1] = OrdoGame.algebraic2coords(cell1);
        const [x2, y2] = OrdoGame.algebraic2coords(cell2);
        if (!RectGrid.isOrth(x1, y1, x2, y2) && !RectGrid.isDiag(x1, y1, x2, y2)) {
            return false;
        }
        if (this.board.get(cell1) !== player || this.board.get(cell2) !== player) {
            return false;
        }
        for (const pt of RectGrid.between(x1, y1, x2, y2)) {
            const c = OrdoGame.coords2algebraic(...pt);
            if (this.board.get(c) !== player) {
                return false;
            }
        }
        return true;
    }

    private isValidOrdoAnchorPair(anchor: string, other: string): boolean {
        if (this.isOrdoX) {
            return this.isStraightOwnedLine(anchor, other, this.currplayer);
        }
        return this.isOrdo(anchor, other);
    }

    private ordoPartnerCellsWithLegalSlide(
        anchor: string,
        dirMode: "any" | "forward" | "sideways" = "any",
    ): string[] {
        const player = this.currplayer;
        const out = new Set<string>();
        for (const [cell, owner] of this.board) {
            if (owner !== player || cell === anchor) {
                continue;
            }
            if (!this.isValidOrdoAnchorPair(anchor, cell)) {
                continue;
            }
            const [left, right] = this.ordoEndpointOrder(anchor, cell);
            if (this.ordoSlideDestinationCells(left, right, dirMode).length > 0) {
                out.add(cell);
            }
        }
        return [...out];
    }

    private hasLegalContinuationFromCell(anchor: string): boolean {
        return this.singletonDestinationCells(anchor).length > 0
            || this.ordoPartnerCellsWithLegalSlide(anchor).length > 0;
    }

    private ordoSlideDestinationCells(
        left: string,
        right: string,
        dirMode: "any" | "forward" | "sideways" = "any",
    ): string[] {
        const out = new Set<string>();
        for (let row = 0; row < 8; row++) {
            for (let col = 0; col < 10; col++) {
                const cell = OrdoGame.coords2algebraic(col, row);
                const trial = `${left}:${right}-${cell}`;
                const ok = this.isOrdoX
                    ? this.validateSingleLegOrdoX(trial, false, undefined, dirMode)
                    : this.validateMoveInternal(trial);
                if (ok.valid && ok.complete === 1) {
                    const destLeft = this.normalizeOrdoLegBody(trial).split("-")[1];
                    if (destLeft !== undefined) {
                        out.add(destLeft);
                    }
                }
            }
        }
        return [...out];
    }

    /** Leg string includes a committed destination (not anchor-only or `a:b` ordo pair pick). */
    private legBodyHasDestination(legBody: string): boolean {
        if (legBody.includes(":")) {
            return legBody.split(/[:-]/).length >= 3;
        }
        return /[-x][a-j]\d$/i.test(legBody);
    }

    /**
     * Ordo X capture with tied largest opponent groups — slide is fixed but removal suffix is missing.
     * Derived from notation + board, not validation copy.
     */
    private turnAwaitingSplitDrop(m: string): boolean {
        if (!this.isOrdoX) {
            return false;
        }
        const norm = this.normalizeTurnMove(m.toLowerCase().replace(/\s+/g, ""));
        if (norm === "") {
            return false;
        }
        const { legs } = this.parseTurnMove(norm);
        const awaitingOnLeg = (body: string, dropKey?: string): boolean => {
            if (!this.legIsCapture(body) || dropKey !== undefined) {
                return false;
            }
            const sim = this.cloneForSim();
            if (sim.applyLegSlideOnly(body, sim.currplayer) !== "ok") {
                return false;
            }
            return sim.splitRemovalCells(sim.opponent(sim.currplayer), sim.board) === undefined;
        };
        if (legs.length === 1) {
            const leg = legs[0]!;
            return awaitingOnLeg(leg.body, leg.dropKey);
        }
        if (legs.length === 2) {
            const first = legs[0]!;
            return awaitingOnLeg(first.body, first.dropKey);
        }
        return false;
    }

    /**
     * How much of an in-progress turn to apply on a `move(..., { partial: true })` preview clone
     * (playground, live `front`, exploration).
     */
    private partialPreviewBoardApply(m: string): "none" | "slide-only" | "first-leg" {
        const norm = this.normalizeTurnMove(m.toLowerCase().replace(/\s+/g, ""));
        if (norm === "") {
            return "none";
        }
        if (this.turnAwaitingSplitDrop(norm)) {
            return "slide-only";
        }
        if (!this.isOrdoX) {
            return "none";
        }
        if (this.needsForwardFollowUp(norm)) {
            return "first-leg";
        }
        const { legs } = this.parseTurnMove(norm);
        if (legs.length === 2) {
            const first = legs[0]!;
            if (!this.isSidewaysLeg(first.body) || !this.legBodyHasDestination(first.body)) {
                return "none";
            }
            const sim = this.simAfterFirstLeg(norm);
            if (sim === undefined) {
                return "none";
            }
            const second = legs[1]!;
            const v2 = sim.validateSingleLegOrdoX(second.body, true, second.dropKey, "forward");
            if (v2.valid && v2.complete === -1) {
                return "first-leg";
            }
        }
        return "none";
    }

    private legalDropKeysForPartial(partial: string): string[] {
        const { legs } = this.parseTurnMove(partial);
        const leg = legs[legs.length - 1]!;
        if (!this.legIsCapture(leg.body)) {
            return [];
        }
        const sim = this.cloneForSim();
        if (sim.applyLegSlideOnly(leg.body, sim.currplayer) !== "ok") {
            return [];
        }
        const victim = sim.opponent(sim.currplayer);
        if (sim.splitRemovalCells(victim, sim.board) !== undefined) {
            return [];
        }
        const components = sim.connectedComponents(victim, sim.board);
        const maxSize = Math.max(...components.map((c) => c.length));
        const largest = components.filter((c) => c.length === maxSize);
        const keys = new Set<string>();
        for (const comp of largest) {
            keys.add(comp[0]!);
        }
        return [...keys];
    }

    private syncDestinationHighlights(partial: string): void {
        this.clearDestinationHighlights();
        partial = partial.toLowerCase().replace(/\s+/g, "");
        if (partial.length === 0) {
            return;
        }
        if (this.turnAwaitingSplitDrop(partial)) {
            this.destinationHighlights = this.legalDropKeysForPartial(partial);
            return;
        }
        if (this.isOrdoX && this.needsForwardFollowUp(partial)) {
            return;
        }
        const compoundLegs = this.parseTurnMove(partial);
        if (compoundLegs.legs.length === 2) {
            const sim = this.simAfterFirstLeg(partial);
            if (sim !== undefined) {
                const secondDir = "forward" as const;
                const secondBody = compoundLegs.legs[1]!.body;
                const ordoPartial = /^([a-z]\d):([a-z]\d)$/.exec(secondBody);
                if (ordoPartial !== null) {
                    const [left, right] = sim.ordoEndpointOrder(ordoPartial[1]!, ordoPartial[2]!);
                    this.destinationHighlights = sim.ordoSlideDestinationCells(left, right, secondDir);
                    return;
                }
                const single = /^[a-z]\d$/.exec(secondBody);
                if (single !== null) {
                    const anchor = single[0]!;
                    const dests = sim.singletonDestinationCells(anchor, secondDir);
                    const partners = sim.ordoPartnerCellsWithLegalSlide(anchor, secondDir);
                    this.destinationHighlights = [...dests, ...partners];
                    return;
                }
            }
        }
        const ordoPartial = /^([a-z]\d):([a-z]\d)$/.exec(partial);
        if (ordoPartial !== null) {
            const [left, right] = this.ordoEndpointOrder(ordoPartial[1]!, ordoPartial[2]!);
            this.destinationHighlights = this.ordoSlideDestinationCells(left, right);
            return;
        }
        const single = /^[a-z]\d$/.exec(partial);
        if (single !== null) {
            const anchor = single[0]!;
            const dests = this.singletonDestinationCells(anchor);
            const partners = this.ordoPartnerCellsWithLegalSlide(anchor);
            this.destinationHighlights = [...dests, ...partners];
        }
    }

    private rejectImmobileOrdoPartial(cell1: string, cell2: string, result: IValidationResult): boolean {
        const [left, right] = this.ordoEndpointOrder(cell1, cell2);
        if (this.ordoSlideDestinationCells(left, right).length === 0) {
            result.valid = false;
            result.message = i18next.t("apgames:validation.ordo.ORDO_IMMOBILE");
            return true;
        }
        return false;
    }

    public randomMove(): string {
        if (this.gameover) {
            throw new Error("Cannot choose a random move after game over.");
        }
        const found = this.findOneLegalMove();
        if (found === undefined) {
            throw new Error("No legal moves.");
        }
        const maxAttempts = 120;
        for (let i = 0; i < maxAttempts; i++) {
            const candidate = this.sampleRandomCandidate();
            if (candidate === undefined) {
                continue;
            }
            const norm = this.normalizeTurnMove(candidate);
            const vr = this.validateMove(norm);
            if (vr.valid && vr.complete === 1) {
                return norm;
            }
        }
        return found;
    }

    private sampleRandomCandidate(): string | undefined {
        const player = this.currplayer;
        const pieces = [...this.board.entries()].filter((e) => e[1] === player).map((e) => e[0]);
        if (pieces.length === 0) {
            return undefined;
        }
        const from = pieces[Math.floor(Math.random() * pieces.length)]!;
        if (this.isOrdoX && Math.random() < 0.4) {
            const partner = pieces[Math.floor(Math.random() * pieces.length)]!;
            if (partner !== from && this.isOrdo(from, partner)) {
                const [left, right] = this.ordoEndpointOrder(from, partner);
                const dests = this.ordoSlideDestinationCells(left, right);
                if (dests.length > 0) {
                    const d = dests[Math.floor(Math.random() * dests.length)]!;
                    return `${left}:${right}-${d}`;
                }
            }
        }
        const dests = this.singletonDestinationCells(from);
        if (dests.length === 0) {
            return undefined;
        }
        const to = dests[Math.floor(Math.random() * dests.length)]!;
        if (this.board.has(to) && this.board.get(to) !== player) {
            return `${from}x${to}`;
        }
        return `${from}-${to}`;
    }

    private isOrdo(cell1: string, cell2: string): boolean {
        // both cells must exist and can't be the same
        if ( (! this.board.has(cell1)) || (! this.board.has(cell2)) || (cell1 === cell2) ) {
            return false;
        }

        // both must be owned by the same player
        const owner1 = this.board.get(cell1)!;
        const owner2 = this.board.get(cell2)!;
        if (owner1 !== owner2) {
            return false;
        }

        const [x1, y1] = OrdoGame.algebraic2coords(cell1);
        const [x2, y2] = OrdoGame.algebraic2coords(cell2);
        const bearing = RectGrid.bearing(x1, y1, x2, y2);
        // Must be orthogonal to each other
        if ( (bearing === undefined) || (bearing.length > 1) ) {
            return false;
        }
        const between = RectGrid.between(x1, y1, x2, y2).map(pt => OrdoGame.coords2algebraic(...pt));
        // each cell in between must exist and belong to the same player
        for (const next of between) {
            if (next === cell2) { break; }
            if ( (! this.board.has(next)) || (this.board.get(next)! !== owner1) ) {
                return false;
            }
        }

        return true;
    }

    private getOrdo(cell1: string, cell2: string): string[] | undefined {
        // both cells must exist and can't be the same
        if ( (! this.board.has(cell1)) || (! this.board.has(cell2)) || (cell1 === cell2) ) {
            return;
        }

        // both must be owned by the same player
        const owner1 = this.board.get(cell1)!;
        const owner2 = this.board.get(cell2)!;
        if (owner1 !== owner2) {
            return;
        }

        const [x1, y1] = OrdoGame.algebraic2coords(cell1);
        const [x2, y2] = OrdoGame.algebraic2coords(cell2);
        const bearing = RectGrid.bearing(x1, y1, x2, y2);
        // Must be orthogonal to each other
        if ( (bearing === undefined) || (bearing.length > 1) ) {
            return;
        }
        const between = RectGrid.between(x1, y1, x2, y2).map(pt => OrdoGame.coords2algebraic(...pt));
        // each cell in between must exist and belong to the same player
        for (const next of between) {
            if (next === cell2) { break; }
            if ( (! this.board.has(next)) || (this.board.get(next)! !== owner1) ) {
                return;
            }
        }

        return [cell1, ...between, cell2];
    }

    // assumes ordo is valid
    private getMovedOrdo(ordo1: string, ordo2: string, destination: string): string[] | undefined {
        const [x1, y1] = OrdoGame.algebraic2coords(ordo1);
        const [x2, y2] = OrdoGame.algebraic2coords(ordo2);
        const between = RectGrid.between(x1, y1, x2, y2);
        const ordoCoords: [number,number][] = [[x1,y1], ...between, [x2,y2]];
        // find the ordo cell that is directly orthogonal to the destination
        const [xDest, yDest] = OrdoGame.algebraic2coords(destination);
        const orth = ordoCoords.find(pt => RectGrid.isOrth(...pt, xDest, yDest));
        if (orth === undefined) {
            return;
        }
        // get the bearing between those cells
        const bearing = RectGrid.bearing(...orth, xDest, yDest);
        if ( (bearing === undefined) || (bearing.length > 1) ) {
            return;
        }
        // get the distance
        const distance = RectGrid.distance(...orth, xDest, yDest);

        // assumes the board is regular, so if the destination is in bounds, all other destinations will be in bounds
        const newordo: string[] = [];
        const grid = new RectGrid(10, 8);
        for (const cell of ordoCoords) {
            const ray = grid.ray(...cell, bearing).slice(0, distance).map(pt => OrdoGame.coords2algebraic(...pt));
            newordo.push(ray[ray.length - 1]);
        }
        return newordo;
    }

    private canOrdoMove(ordo1: string, ordo2: string, destination: string): boolean {
        // must be a valid ordo
        if (! this.isOrdo(ordo1, ordo2)) {
            return false;
        }
        // destination must be empty
        if (this.board.has(destination)) {
            return false;
        }

        const [x1, y1] = OrdoGame.algebraic2coords(ordo1);
        const [x2, y2] = OrdoGame.algebraic2coords(ordo2);
        const between = RectGrid.between(x1, y1, x2, y2);
        const ordoCoords: [number,number][] = [[x1,y1], ...between, [x2,y2]];
        // find the ordo cell that is directly orthogonal to the destination
        const [xDest, yDest] = OrdoGame.algebraic2coords(destination);
        const orth = ordoCoords.find(pt => RectGrid.isOrth(...pt, xDest, yDest));
        if (orth === undefined) {
            return false;
        }
        // get the bearing between those cells
        const bearing = RectGrid.bearing(...orth, xDest, yDest);
        if ( (bearing === undefined) || (bearing.length > 1) ) {
            return false;
        }
        // get the distance
        const distance = RectGrid.distance(...orth, xDest, yDest);

        // draw a ray from each ordo cell in the direction for the distance and make sure there are no obstructions
        // assumes the board is regular, so if the destination is in bounds, all other destinations will be in bounds
        const grid = new RectGrid(10, 8);
        for (const cell of ordoCoords) {
            const ray = grid.ray(...cell, bearing).slice(0, distance).map(pt => OrdoGame.coords2algebraic(...pt));
            for (const next of ray) {
                if (this.board.has(next)) {
                    return false;
                }
            }
        }

        return true;
    }

    public handleClick(move: string, row: number, col: number, piece?: string): IClickResult {
        try {
            const cell = OrdoGame.coords2algebraic(col, row);
            let newmove = "";
            let ordoxClick = false;
            if (this.isOrdoX && move.length > 0) {
                const built = this.buildOrdoXClickMove(move, cell);
                if (built !== undefined && built !== "") {
                    newmove = built;
                    ordoxClick = true;
                }
            }
            if (!ordoxClick && move.length > 0
                && !(this.isOrdoX && (this.needsForwardFollowUp(move) || this.isOrdoXCompoundPartial(move)))) {
                const [left,] = move.split(/[x-]/);
                // if there's an ordo move on the left
                if (left.includes(":")) {
                    const [ordo1, ordo2] = left.split(":");
                    const ordoAwaitingDest = /^[a-z]\d:[a-z]\d$/.test(left);
                    let slideDests: string[] | undefined;
                    if (ordoAwaitingDest) {
                        const [epLeft, epRight] = this.ordoEndpointOrder(ordo1, ordo2);
                        slideDests = this.ordoSlideDestinationCells(epLeft, epRight);
                    }
                    if (slideDests !== undefined && slideDests.includes(cell)) {
                        newmove = this.normalizeTurnMove(`${left}-${cell}`);
                    // if you click on one of those cells, reset
                    } else if ( (ordo1 === cell) || (ordo2 === cell) ) {
                        newmove = cell;
                    // if you click on another cell you own, set `ordo2` to it
                    } else if ( (this.board.has(cell)) && (this.board.get(cell)! === this.currplayer) ) {
                        newmove = `${ordo1}:${cell}`;
                    // if you click on an empty cell, assume you want to move there
                    } else if (! this.board.has(cell)) {
                        newmove = this.normalizeTurnMove(`${left}-${cell}`);
                    }
                // otherwise it must just be a single cell on the left
                } else {
                    // If you click on it again, clear the move
                    if (left === cell) {
                        this.syncDestinationHighlights("");
                        return {move: "", message: ""} as IClickResult;
                    }
                    // If it's your own piece, assume an ordo
                    if ( (this.board.has(cell)) && (this.board.get(cell)! === this.currplayer) ) {
                        newmove = `${left}:${cell}`;
                    // if it's an enemy piece, it's a capture
                    } else if (this.board.has(cell)) {
                        newmove = `${left}x${cell}`;
                    // otherwise it's a move
                    } else {
                        newmove = `${left}-${cell}`;
                    }
                }
            }
            if (!ordoxClick && move.length === 0) {
                if ( (! this.board.has(cell)) || (this.board.get(cell)! !== this.currplayer) ) {
                    this.syncDestinationHighlights("");
                    return {move: "", message: ""} as IClickResult;
                }
                newmove = cell;
            }
            if (this.isOrdoX && move.length > 0 && !ordoxClick && this.turnAwaitingSplitDrop(move)
                && this.board.has(cell) && this.board.get(cell) !== this.currplayer) {
                newmove = this.appendSplitChoice(move, cell);
            }
            if (newmove === "" && move.length > 0) {
                const pending = this.validateMove(move);
                if (pending.valid && pending.complete === -1) {
                    const kept = this.normalizeTurnMove(move);
                    this.syncDestinationHighlights(kept);
                    return {
                        ...pending,
                        move: kept,
                        canrender: true,
                    } as IClickResult;
                }
            }
            const result = this.validateMove(newmove) as IClickResult;
            if (! result.valid) {
                const pending = move.length > 0 ? this.validateMove(move) : undefined;
                const keepPartial = pending?.valid === true && pending.complete === -1;
                if (keepPartial) {
                    result.move = this.normalizeTurnMove(move);
                    this.syncDestinationHighlights(result.move);
                } else {
                    result.move = "";
                    this.syncDestinationHighlights("");
                }
            } else {
                result.move = this.normalizeTurnMove(newmove);
                this.syncDestinationHighlights(result.move);
                if (result.complete === -1) {
                    result.canrender = true;
                }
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

    private validateMoveInternal(m: string): IValidationResult {
        m = this.normalizeTurnMove(this.normalizeDashCaptureNotation(m.toLowerCase().replace(/\s+/g, "")));
        if (this.isOrdoX) {
            return this.validateMoveOrdoX(m);
        }
        return this.validateMoveClassic(m);
    }

    public validateMove(m: string): IValidationResult {
        return this.validateMoveInternal(m);
    }

    private validateMoveOrdoX(m: string): IValidationResult {
        const result: IValidationResult = {valid: false, message: i18next.t("apgames:validation._general.DEFAULT_HANDLER")};
        if (m === "") {
            result.valid = true;
            result.complete = -1;
            result.message = i18next.t("apgames:validation.ordo.INITIAL_INSTRUCTIONS");
            return result;
        }
        const { legs } = this.parseTurnMove(m);
        if (legs.length === 1) {
            const { body, dropKey } = legs[0]!;
            const vr = this.validateSingleLegOrdoX(body, true, dropKey, "any");
            if (!vr.valid) {
                return vr;
            }
            if (this.legIsCapture(body) && dropKey === undefined) {
                const sim = this.cloneForSim();
                if (sim.applyLegSlideOnly(body, sim.currplayer) === "ok") {
                    const victim = sim.opponent(sim.currplayer);
                    if (sim.splitRemovalCells(victim, sim.board) === undefined) {
                        result.valid = true;
                        result.complete = -1;
                        result.message = i18next.t("apgames:validation.ordo.SPLIT_CHOICE");
                        return result;
                    }
                }
            }
            if (vr.complete === 1 && this.isSidewaysLeg(body)) {
                result.valid = true;
                result.complete = -1;
                result.message = i18next.t("apgames:validation.ordo.NEED_FORWARD");
                return result;
            }
            return vr;
        }
        if (legs.length === 2) {
            const first = legs[0]!;
            const second = legs[1]!;
            if (second.dropKey !== undefined) {
                result.message = i18next.t("apgames:validation.ordo.INVALID_SPLIT_CHOICE");
                return result;
            }
            const v1 = this.validateSingleLegOrdoX(first.body, false, first.dropKey, "any");
            if (!v1.valid) { return v1; }
            if (!this.isSidewaysLeg(first.body)) {
                result.message = i18next.t("apgames:validation.ordo.NEED_FORWARD");
                return result;
            }
            if (first.dropKey === undefined && this.legIsCapture(first.body)) {
                const sim = this.cloneForSim();
                if (sim.applyLegSlideOnly(first.body, sim.currplayer) === "ok") {
                    const victim = sim.opponent(sim.currplayer);
                    if (sim.splitRemovalCells(victim, sim.board) === undefined) {
                        result.valid = true;
                        result.complete = -1;
                        result.message = i18next.t("apgames:validation.ordo.SPLIT_CHOICE");
                        return result;
                    }
                }
            }
            const sim = this.cloneForSim();
            const tok1 = this.firstLegToken(first);
            const tok2 = this.firstLegToken(second);
            if (sim.applyLegBody(tok1, sim.currplayer, undefined, "sideways") !== "ok") {
                result.message = i18next.t("apgames:validation._general.DEFAULT_HANDLER");
                return result;
            }
            const v2 = sim.validateSingleLegOrdoX(second.body, true, second.dropKey, "forward");
            if (!v2.valid) {
                return v2;
            }
            if (v2.complete === -1) {
                return v2;
            }
            if (v2.complete !== 1) {
                return v2;
            }
            if (sim.applyLegBody(tok2, sim.currplayer, undefined, "forward") !== "ok") {
                result.message = i18next.t("apgames:validation._general.DEFAULT_HANDLER");
                return result;
            }
            if (!sim.isConnected(sim.currplayer)) {
                result.message = i18next.t("apgames:validation.ordo.DISCONNECTED");
                return result;
            }
            result.valid = true;
            result.complete = 1;
            result.message = i18next.t("apgames:validation._general.VALID_MOVE");
            return result;
        }
        return result;
    }

    /** One-step vertical ordo advance along the file (Figure 9); not a sideways compound first leg. */
    private isOrdoVerticalSingleFileStep(cell1: string, cell2: string, dest: string): boolean {
        if (this.ordoAxisHorizontal(cell1, cell2)) {
            return false;
        }
        const [left] = this.ordoEndpointOrder(cell1, cell2);
        const [x0, y0] = OrdoGame.algebraic2coords(left);
        const [xD, yD] = OrdoGame.algebraic2coords(dest);
        if (x0 !== xD) {
            return false;
        }
        const step = RectGrid.bearing(x0, y0, xD, yD);
        if (step === undefined || step === "E" || step === "W") {
            return false;
        }
        return RectGrid.distance(x0, y0, xD, yD) === 1;
    }

    private isSidewaysLeg(legBody: string): boolean {
        if (legBody.includes(":")) {
            const [cell1, cell2, dest] = legBody.split(/[:-]/);
            if (cell2 === undefined || dest === undefined) {
                return false;
            }
            if (this.isOrdoVerticalSingleFileStep(cell1, cell2, dest)) {
                return false;
            }
            return this.ordoParallelSlideGeometry(cell1, cell2, dest, "sideways") !== undefined;
        }
        const [from, to] = legBody.split(/[-x]/);
        const bearing = RectGrid.bearing(
            ...OrdoGame.algebraic2coords(from),
            ...OrdoGame.algebraic2coords(to),
        );
        return bearing !== undefined && this.bearingIsSideways(bearing);
    }

    private validateSingleLegOrdoX(
        legBody: string,
        allowPartial: boolean,
        dropKey: string | undefined,
        dirMode: "any" | "forward" | "sideways",
    ): IValidationResult {
        const result: IValidationResult = {valid: false, message: i18next.t("apgames:validation._general.DEFAULT_HANDLER")};
        const classic = this.validateSingleLegClassicShape(legBody, allowPartial);
        if (!classic.valid) {
            return classic;
        }
        if (classic.complete === -1 && allowPartial) {
            const [ordoLeft, ordoRight] = legBody.split(/[-x]/);
            if (this.isOrdoX && ordoLeft.includes(":") && ordoRight === undefined) {
                const [cell1, cell2] = ordoLeft.split(":");
                const [l, r] = this.ordoEndpointOrder(cell1!, cell2!);
                if (this.ordoSlideDestinationCells(l, r, dirMode).length === 0) {
                    result.valid = false;
                    result.message = i18next.t("apgames:validation.ordo.ORDO_IMMOBILE");
                    return result;
                }
            }
            return classic;
        }
        if (dropKey !== undefined) {
            if (!this.legIsCapture(legBody)) {
                result.message = i18next.t("apgames:validation.ordo.REDUNDANT_SPLIT_SUFFIX");
                return result;
            }
            const sim = this.cloneForSim();
            if (sim.applyLegSlideOnly(legBody, sim.currplayer) !== "ok") {
                result.message = i18next.t("apgames:validation.ordo.INVALID_SPLIT_CHOICE");
                return result;
            }
            const victim = sim.opponent(sim.currplayer);
            const rem = sim.splitRemovalCells(victim, sim.board, dropKey);
            if (rem === null || rem === undefined) {
                result.message = i18next.t("apgames:validation.ordo.INVALID_SPLIT_CHOICE");
                return result;
            }
        }
        const dirsKey = "apgames:validation.ordo.WRONG_DIRECTION_X";
        if (legBody.includes(":")) {
            const [cell1, cell2, right] = legBody.split(/[:-]/);
            if (right === undefined) {
                return classic;
            }
            if (!this.canOrdoMoveParallel(cell1, cell2, right, dirMode)) {
                result.message = i18next.t("apgames:validation.ordo.INVALID_ORDO_MOVE", {ordo: `${cell1}:${cell2}`, destination: right});
                return result;
            }
            const horiz = this.ordoAxisHorizontal(cell1, cell2);
            let dirs = this.forwardOrdoDirs(this.currplayer, horiz);
            if (dirMode === "forward") {
                dirs = dirs.filter((d) => this.bearingIsForward(d, this.currplayer));
            } else if (dirMode === "sideways") {
                dirs = [...this.ordoSidewaysSlideDirs()];
            }
            const geom = this.ordoParallelSlideGeometry(cell1, cell2, right, dirMode);
            const bearing = geom?.bearing;
            const [leftEp] = this.ordoEndpointOrder(cell1, cell2);
            if (bearing === undefined || !dirs.includes(bearing)) {
                result.message = i18next.t(dirsKey, {from: leftEp, to: right});
                return result;
            }
        } else {
            const [left, right] = legBody.split(/[-x]/);
            if (right === undefined) {
                return classic;
            }
            let dirs = [...dirsForward[this.currplayer - 1]];
            if (dirMode === "forward") {
                dirs = dirs.filter((d) => this.bearingIsForward(d, this.currplayer));
            } else if (dirMode === "sideways") {
                dirs = dirs.filter((d) => this.bearingIsSideways(d));
            }
            const bearing = RectGrid.bearing(...OrdoGame.algebraic2coords(left), ...OrdoGame.algebraic2coords(right));
            if (bearing === undefined || !dirs.includes(bearing)) {
                result.message = i18next.t(dirsKey, {from: left, to: right});
                return result;
            }
        }
        if (!this.legStaysConnected(this, legBody, this.currplayer, dirMode)) {
            result.message = i18next.t("apgames:validation.ordo.DISCONNECTED");
            return result;
        }
        result.valid = true;
        result.complete = 1;
        result.message = i18next.t("apgames:validation._general.VALID_MOVE");
        return result;
    }

    /** Shared cell / obstruction checks (Classic disorganized rules for ordo). */
    private validateSingleLegClassicShape(legBody: string, allowPartial: boolean): IValidationResult {
        const result: IValidationResult = {valid: false, message: i18next.t("apgames:validation._general.DEFAULT_HANDLER")};
        const m = legBody;
        const [left, right] = m.split(/[-x]/);
        if (left.includes(":")) {
            if (m.includes("x")) {
                result.message = i18next.t("apgames:validation.ordo.NO_ORDO_CAPTURE", {where: left});
                return result;
            }
            const [cell1, cell2] = left.split(":");
            for (const cell of [cell1, cell2]) {
                try { OrdoGame.algebraic2coords(cell); } catch {
                    result.message = i18next.t("apgames:validation._general.INVALIDCELL", {cell});
                    return result;
                }
            }
            if (!this.isOrdo(cell1, cell2)) {
                result.message = i18next.t("apgames:validation.ordo.INVALID_ORDO", {ordo: left});
                return result;
            }
            if (this.board.get(cell1)! !== this.currplayer) {
                result.message = i18next.t("apgames:validation._general.UNCONTROLLED");
                return result;
            }
            if (right === undefined) {
                if (!allowPartial) {
                    return result;
                }
                if (this.rejectImmobileOrdoPartial(cell1!, cell2!, result)) {
                    return result;
                }
                result.valid = true;
                result.complete = -1;
                result.message = i18next.t("apgames:validation.ordo.PARTIAL");
                return result;
            }
            try { OrdoGame.algebraic2coords(right); } catch {
                result.message = i18next.t("apgames:validation._general.INVALIDCELL", {cell: right});
                return result;
            }
            result.valid = true;
            result.complete = 1;
            result.message = i18next.t("apgames:validation._general.VALID_MOVE");
            return result;
        }
        try { OrdoGame.algebraic2coords(left); } catch {
            result.message = i18next.t("apgames:validation._general.INVALIDCELL", {cell: left});
            return result;
        }
        if (!this.board.has(left) || this.board.get(left)! !== this.currplayer) {
            result.message = i18next.t("apgames:validation._general.UNCONTROLLED");
            return result;
        }
        if (right === undefined) {
            if (!allowPartial) { return result; }
            if (!this.hasLegalContinuationFromCell(left)) {
                result.message = i18next.t("apgames:validation.ordo.NO_LEGAL_MOVE_FROM");
                return result;
            }
            result.valid = true;
            result.complete = -1;
            result.message = i18next.t("apgames:validation.ordo.PARTIAL");
            return result;
        }
        try { OrdoGame.algebraic2coords(right); } catch {
            result.message = i18next.t("apgames:validation._general.INVALIDCELL", {cell: right});
            return result;
        }
        if ((m.includes("x")) && (!this.board.has(right))) {
            result.message = i18next.t("apgames:validation._general.CAPTURE4MOVE", {where: right});
            return result;
        }
        if ((m.includes("-")) && (this.board.has(right))) {
            result.message = i18next.t("apgames:validation._general.MOVE4CAPTURE", {where: right});
            return result;
        }
        if ((this.board.has(right)) && (this.board.get(right)! === this.currplayer)) {
            result.message = i18next.t("apgames:validation._general.SELFCAPTURE");
            return result;
        }
        if (!RectGrid.isOrth(...OrdoGame.algebraic2coords(left), ...OrdoGame.algebraic2coords(right))
            && !RectGrid.isDiag(...OrdoGame.algebraic2coords(left), ...OrdoGame.algebraic2coords(right))) {
            result.message = i18next.t("apgames:validation._general.NOT_ORTH_OR_DIAG", {from: left, to: right});
            return result;
        }
        const [x1, y1] = OrdoGame.algebraic2coords(left);
        const [x2, y2] = OrdoGame.algebraic2coords(right);
        const between = RectGrid.between(x1, y1, x2, y2).map((pt) => OrdoGame.coords2algebraic(...pt));
        for (const next of between) {
            if (this.board.has(next)) {
                result.message = i18next.t("apgames:validation._general.OBSTRUCTED", {obstruction: next, from: left, to: right});
                return result;
            }
        }
        result.valid = true;
        result.complete = 1;
        return result;
    }

    private validateMoveClassic(m: string): IValidationResult {
        const result: IValidationResult = {valid: false, message: i18next.t("apgames:validation._general.DEFAULT_HANDLER")};

        if (m === "") {
            result.valid = true;
            result.complete = -1;
            result.message = i18next.t("apgames:validation.ordo.INITIAL_INSTRUCTIONS");
            return result;
        }

        const [left, right] = m.split(/[-x]/);
        // is left-hand an ordo
        if (left.includes(":")) {
            if (m.includes("x")) {
                result.valid = false;
                result.message = i18next.t("apgames:validation.ordo.NO_ORDO_CAPTURE", {where: left});
                return result;
            }
            const [cell1, cell2] = left.split(":");
            // valid cells
            for (const cell of [cell1, cell2]) {
                try {
                    OrdoGame.algebraic2coords(cell);
                } catch {
                    result.valid = false;
                    result.message = i18next.t("apgames:validation._general.INVALIDCELL", {cell});
                    return result;
                }
            }
            // valid ordo
            if (! this.isOrdo(cell1, cell2)) {
                result.valid = false;
                result.message = i18next.t("apgames:validation.ordo.INVALID_ORDO", {ordo: left});
                return result;
            }
            // your ordo
            if (this.board.get(cell1)! !== this.currplayer) {
                result.valid = false;
                result.message = i18next.t("apgames:validation._general.UNCONTROLLED");
                return result;
            }

            // if there's no `right`, then valid partial
            if (right === undefined) {
                if (this.rejectImmobileOrdoPartial(cell1, cell2, result)) {
                    return result;
                }
                result.valid = true;
                result.complete = -1;
                result.message = i18next.t("apgames:validation.ordo.PARTIAL");
                return result;
            } else {
                // valid cell
                try {
                    OrdoGame.algebraic2coords(right);
                } catch {
                    result.valid = false;
                    result.message = i18next.t("apgames:validation._general.INVALIDCELL", {cell: right});
                    return result;
                }
                // move is "organized"
                if (! RectGrid.isOrth(...OrdoGame.algebraic2coords(cell1), ...OrdoGame.algebraic2coords(right)) ) {
                    result.valid = false;
                    result.message = i18next.t("apgames:validation.ordo.DISORGANIZED", {move: m});
                    return result;
                }
                // can the ordo move there (it's not obstructed)
                if (! this.canOrdoMove(cell1, cell2, right)) {
                    result.valid = false;
                    result.message = i18next.t("apgames:validation.ordo.INVALID_ORDO_MOVE", {ordo: left, destination: right});
                    return result;
                }
                // direction is correct
                const dirs: Direction[] = ["E", "W"]; // E/W movement always allowed
                dirs.push(dirsOrthForward[this.currplayer - 1]); // as is forward motion
                if (! this.isConnected(this.currplayer)) {
                    dirs.push(dirsOrthBackward[this.currplayer - 1]); // only if disconnected
                }
                const bearing = RectGrid.bearing(...OrdoGame.algebraic2coords(cell1), ...OrdoGame.algebraic2coords(right));
                if ( (bearing === undefined) || (! dirs.includes(bearing)) ) {
                    result.valid = false;
                    result.message = i18next.t("apgames:validation.ordo.WRONG_DIRECTION", {from: cell1, to: right});
                    return result;
                }
                // connection test
                const ordoStart = this.getOrdo(cell1, cell2);
                const ordoEnd = this.getMovedOrdo(cell1, cell2, right);
                if ( (ordoStart === undefined) || (ordoEnd === undefined) ) {
                    throw new Error("An error occurred while calculating ordos.");
                }
                const cloned: OrdoGame = Object.assign(new OrdoGame(), cloneState(this) as OrdoGame);
                for (const cell of ordoStart) {
                    cloned.board.delete(cell);
                }
                for (const cell of ordoEnd) {
                    cloned.board.set(cell, this.currplayer);
                }
                if (! cloned.isConnected(this.currplayer)) {
                    result.valid = false;
                    result.message = i18next.t("apgames:validation.ordo.DISCONNECTED");
                    return result;
                }

                // valid complete move
                result.valid = true;
                result.complete = 1;
                result.message = i18next.t("apgames:validation._general.VALID_MOVE");
                return result;
            }

        // otherwise it's a single cell
        } else {
            // valid cell
            try {
                OrdoGame.algebraic2coords(left);
            } catch {
                result.valid = false;
                result.message = i18next.t("apgames:validation._general.INVALIDCELL", {cell: left});
                return result;
            }
            // occupied
            if (! this.board.has(left)) {
                result.valid = false;
                result.message = i18next.t("apgames:validation._general.NONEXISTENT", {where: left});
                return result;
            }
            // yours
            if (this.board.get(left)! !== this.currplayer) {
                result.valid = false;
                result.message = i18next.t("apgames:validation._general.UNCONTROLLED");
                return result;
            }

            // if no `right`, valid partial
            if (right === undefined) {
                if (!this.hasLegalContinuationFromCell(left)) {
                    result.valid = false;
                    result.message = i18next.t("apgames:validation.ordo.NO_LEGAL_MOVE_FROM");
                    return result;
                }
                result.valid = true;
                result.complete = -1;
                result.message = i18next.t("apgames:validation.ordo.PARTIAL");
                return result;
            } else {
                // valid cell
                try {
                    OrdoGame.algebraic2coords(right);
                } catch {
                    result.valid = false;
                    result.message = i18next.t("apgames:validation._general.INVALIDCELL", {cell: right});
                    return result;
                }
                // correct operator used
                if ( (m.includes("x")) && (! this.board.has(right)) ) {
                    result.valid = false;
                    result.message = i18next.t("apgames:validation._general.CAPTURE4MOVE", {where: right});
                    return result;
                }
                if ( (m.includes("-")) && (this.board.has(right)) ) {
                    result.valid = false;
                    result.message = i18next.t("apgames:validation._general.MOVE4CAPTURE", {where: right});
                    return result;
                }
                // enemy piece
                if ( (this.board.has(right)) && (this.board.get(right)! === this.currplayer) ) {
                    result.valid = false;
                    result.message = i18next.t("apgames:validation._general.SELFCAPTURE");
                    return result;
                }
                // Orthogonal or diagonal
                if (! RectGrid.isOrth(...OrdoGame.algebraic2coords(left), ...OrdoGame.algebraic2coords(right)) && ! RectGrid.isDiag(...OrdoGame.algebraic2coords(left), ...OrdoGame.algebraic2coords(right))) {
                    result.valid = false;
                    result.message = i18next.t("apgames:validation._general.NOT_ORTH_OR_DIAG", {from: left, to: right});
                    return result;
                }
                // direction is correct
                const dirs: Direction[] = [...dirsForward[this.currplayer - 1]];
                if (! this.isConnected(this.currplayer)) {
                    dirs.push(...dirsBackward[this.currplayer - 1]);
                }
                const bearing = RectGrid.bearing(...OrdoGame.algebraic2coords(left), ...OrdoGame.algebraic2coords(right));
                if ( (bearing === undefined) || (! dirs.includes(bearing)) ) {
                    result.valid = false;
                    result.message = i18next.t("apgames:validation.ordo.WRONG_DIRECTION", {from: left, to: right});
                    return result;
                }
                // no obstructions
                const [x1, y1] = OrdoGame.algebraic2coords(left);
                const [x2, y2] = OrdoGame.algebraic2coords(right);
                const between = RectGrid.between(x1, y1, x2, y2).map(pt => OrdoGame.coords2algebraic(...pt));
                for (const next of between) {
                    if (this.board.has(next)) {
                        result.valid = false;
                        result.message = i18next.t("apgames:validation._general.OBSTRUCTED", {obstruction: next, from: left, to: right});
                        return result;
                    }
                }
                // connection test
                const cloned: OrdoGame = Object.assign(new OrdoGame(), cloneState(this) as OrdoGame);
                cloned.board.delete(left);
                cloned.board.set(right, this.currplayer);
                if (! cloned.isConnected(this.currplayer)) {
                    result.valid = false;
                    result.message = i18next.t("apgames:validation.ordo.DISCONNECTED");
                    return result;
                }

                // valid move
                result.valid = true;
                result.complete = 1;
                result.message = i18next.t("apgames:validation._general.VALID_MOVE");
                return result;
            }
        }
    }

    private pushGroupedRemoveResults(cells: string[]): void {
        if (cells.length === 0) {
            return;
        }
        const sorted = [...cells].sort((a, b) => a.localeCompare(b));
        if (sorted.length === 1) {
            this.results.push({ type: "remove", where: sorted[0]! });
            return;
        }
        this.results.push({ type: "remove", where: sorted.join(","), num: sorted.length });
    }

    private pushLegMoveResults(legBody: string): void {
        if (!legBody.includes(":")) {
            const [from, to] = legBody.split(/[-x]/);
            if (from === undefined || to === undefined) {
                return;
            }
            this.results.push({type: "move", from, to});
            if (legBody.includes("x")) {
                this.results.push({type: "capture", where: to});
            }
            return;
        }
        const [start, end, dest] = legBody.split(/[:-]/);
        if (start === undefined || end === undefined || dest === undefined) {
            return;
        }
        const slide = this.ordoSlidePlacement(start, end, dest);
        if (slide === undefined) {
            return;
        }
        for (let i = 0; i < slide.ordoStart.length; i++) {
            this.results.push({type: "move", from: slide.ordoStart[i]!, to: slide.ordoEnd[i]!});
        }
    }

    private applyLegToBoard(
        legBody: string,
        dropKey?: string,
        legDirMode: "any" | "forward" | "sideways" = "any",
    ): void {
        const player = this.currplayer;
        if (!legBody.includes(":")) {
            const [from, to] = legBody.split(/[-x]/);
            if (from === undefined || to === undefined) {
                return;
            }
            this.results.push({type: "move", from, to});
            this.board.delete(from);
            this.board.set(to, player);
            if (legBody.includes("x")) {
                this.results.push({type: "capture", where: to});
                if (this.isOrdoX) {
                    const rem = this.splitRemovalCells(this.opponent(player), this.board, dropKey);
                    if (rem === undefined || rem === null) {
                        throw new Error("Invalid Ordo X split removal.");
                    }
                    for (const cell of rem) {
                        this.board.delete(cell);
                    }
                    this.pushGroupedRemoveResults(rem);
                }
            }
            return;
        }
        const [start, end, dest] = legBody.split(/[:-]/);
        const slide = this.ordoSlidePlacement(start, end, dest, legDirMode);
        if (slide === undefined) {
            throw new Error("Invalid ordo slide placement.");
        }
        for (const cell of slide.ordoStart) {
            this.board.delete(cell);
        }
        for (let i = 0; i < slide.ordoEnd.length; i++) {
            const from = slide.ordoStart[i]!;
            const to = slide.ordoEnd[i]!;
            this.board.set(to, player);
            this.results.push({type: "move", from, to});
        }
    }

    // The partial flag enables dynamic connection checking.
    // It leaves the object in an invalid state, so only use it on cloned objects, or call `load()` before submitting again.
    public move(m: string, {partial = false, trusted = false} = {}): OrdoGame {
        if (this.gameover) {
            throw new UserFacingError("MOVES_GAMEOVER", i18next.t("apgames:validation._general.MOVES_GAMEOVER"));
        }

        m = this.normalizeTurnMove(this.normalizeDashCaptureNotation(m.toLowerCase().replace(/\s+/g, "")));
        if (! trusted) {
            const result = this.validateMove(m);
            if (! result.valid) {
                throw new UserFacingError("VALIDATION_GENERAL", result.message)
            }
            if (!partial && result.complete !== 1) {
                throw new UserFacingError("VALIDATION_FAILSAFE", i18next.t("apgames:validation._general.FAILSAFE", {move: m}))
            }
            if (partial && result.complete !== -1) {
                throw new UserFacingError("VALIDATION_FAILSAFE", i18next.t("apgames:validation._general.FAILSAFE", {move: m}))
            }
        }

        if (partial) {
            const previewApply = this.partialPreviewBoardApply(m);
            this.results = [];
            this.syncDestinationHighlights(m);
            if (previewApply === "none") {
                return this;
            }
            if (previewApply === "slide-only") {
                const { body } = this.parseLegToken(m);
                if (this.applyLegSlideOnly(body, this.currplayer) === "ok") {
                    this.pushLegMoveResults(body);
                }
                return this;
            }
        } else {
            this.results = [];
        }

        if (this.isOrdoX && m.includes(",")) {
            const legParts = this.parseTurnMove(m).legs;
            const limit = partial ? 1 : legParts.length;
            for (let i = 0; i < limit; i++) {
                const part = legParts[i]!;
                const legDir = legParts.length === 2
                    ? (i === 0 ? "sideways" as const : "forward" as const)
                    : "any" as const;
                this.applyLegToBoard(part.body, part.dropKey, legDir);
            }
        } else {
            const { body, dropKey } = this.parseLegToken(m);
            this.applyLegToBoard(body, dropKey);
        }

        if (partial) { return this; }

        this.clearDestinationHighlights();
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

    protected checkEOG(): OrdoGame {
        let prevPlayer: playerid = 1;
        if (this.currplayer === 1) {
            prevPlayer = 2;
        }
        const opp = this.opponent(this.currplayer);
        if (this.getPlayerPieces(opp) === 0) {
            this.gameover = true;
            this.winner = [prevPlayer];
        } else if (!this.isOrdoX && !this.hasAnyLegalMove(this.currplayer)) {
            this.gameover = true;
            this.winner = [prevPlayer];
        } else {
            const targetRows = ["8", "1"];
            const homePieces = [...this.board.entries()].filter(e => e[0].endsWith(targetRows[prevPlayer - 1]) && e[1] === prevPlayer);
            if (homePieces.length > 0) {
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

    public isConnected(player: playerid): boolean {
        const pieces = [...this.board.entries()].filter(e => e[1] === player).map(e => e[0]);
        const grid = new RectGrid(10, 8);
        const seen: Set<string> = new Set();
        const todo: string[] = [pieces[0]];
        while (todo.length > 0) {
            const cell = todo.pop();
            seen.add(cell!);
            const [x, y] = OrdoGame.algebraic2coords(cell!);
            const neighbours = grid.adjacencies(x, y);
            for (const n of neighbours) {
                const nCell = OrdoGame.coords2algebraic(...n);
                if (pieces.includes(nCell)) {
                    if (! seen.has(nCell)) {
                        todo.push(nCell);
                    }
                }
            }
        }
        return seen.size === pieces.length;
    }

    public state(): IOrdoState {
        return {
            game: OrdoGame.gameinfo.uid,
            numplayers: this.numplayers,
            variants: this.variants,
            gameover: this.gameover,
            winner: [...this.winner],
            stack: [...this.stack]
        };
    }

    public moveState(): IMoveState {
        return {
            _version: OrdoGame.gameinfo.version,
            _results: [...this.results],
            _timestamp: new Date(),
            currplayer: this.currplayer,
            lastmove: this.lastmove,
            board: new Map(this.board),
        };
    }

    public render(): APRenderRep {
        // Build piece string
        let pstr = "";
        for (let row = 0; row < 8; row++) {
            if (pstr.length > 0) {
                pstr += "\n";
            }
            const pieces: string[] = [];
            for (let col = 0; col < 10; col++) {
                const cell = OrdoGame.coords2algebraic(col, row);
                if (this.board.has(cell)) {
                    const contents = this.board.get(cell);
                    if (contents === undefined) {
                        throw new Error("Malformed cell contents.");
                    }
                    if (contents === 1) {
                        pieces.push("A");
                    } else {
                        pieces.push("B");
                    }
                } else {
                    pieces.push("-");
                }
            }
            pstr += pieces.join("");
        }
        pstr = pstr.replace(/-{10}/g, "_");

        // Build rep
        const rep: APRenderRep =  {
            board: {
                style: "squares-checkered",
                width: 10,
                height: 8,
                markers: [
                    {
                        type: "shading",
                        colour: 2,
                        points: [
                            {row: 0, col: 0},
                            {row: 0, col: 10},
                            {row: 1, col: 10},
                            {row: 1, col: 0}
                        ]
                    },
                    {
                        type: "shading",
                        colour: 1,
                        points: [
                            {row: 7, col: 0},
                            {row: 7, col: 10},
                            {row: 8, col: 10},
                            {row: 8, col: 0}
                        ]
                    }
                ]
            },
            legend: {
                A: {
                    name: "piece",
                    colour: 1
                },
                B: {
                    name: "piece",
                    colour: 2
                }
            },
            pieces: pstr
        };

        // Add annotations
        // if (this.stack[this.stack.length - 1]._results.length > 0) {
        if (this.results.length > 0) {
            rep.annotations = [];
            // for (const move of this.stack[this.stack.length - 1]._results) {
            for (const move of this.results) {
                if (move.type === "move") {
                    if (move.from === undefined || move.to === undefined) {
                        continue;
                    }
                    const [fromX, fromY] = OrdoGame.algebraic2coords(move.from);
                    const [toX, toY] = OrdoGame.algebraic2coords(move.to);
                    rep.annotations.push({type: "move", targets: [{row: fromY, col: fromX}, {row: toY, col: toX}]});
                } else if (move.type === "capture" || move.type === "remove") {
                    if (move.where === undefined) {
                        continue;
                    }
                    const cells = move.where.includes(",")
                        ? move.where.split(",").map((c) => c.trim()).filter((c) => c.length > 0)
                        : [move.where];
                    for (const cell of cells) {
                        const [x, y] = OrdoGame.algebraic2coords(cell);
                        rep.annotations.push({type: "exit", targets: [{row: y, col: x}]});
                    }
                }
            }
        }

        if (this.destinationHighlights.length > 0) {
            if (rep.annotations === undefined) {
                rep.annotations = [];
            }
            const points: Array<{ row: number; col: number }> = [];
            for (const cell of this.destinationHighlights) {
                if (cell === undefined || cell.length < 2) {
                    continue;
                }
                const [x, y] = OrdoGame.algebraic2coords(cell);
                points.push({ row: y, col: x });
            }
            if (points.length > 0) {
                rep.annotations.push({
                    type: "dots",
                    targets: points as [{ row: number; col: number }, ...{ row: number; col: number }[]],
                });
            }
        }

        return rep;
    }

    public clone(): OrdoGame {
        return new OrdoGame(this.serialize());
    }
}


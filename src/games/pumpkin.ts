import { GameBase, IAPGameState, IClickResult, IIndividualState, IStatus, IValidationResult } from "./_base.js";
import { APGamesInformation } from "../schemas/gameinfo.js";
import { APRenderRep, Colourfuncs, RowCol } from "@abstractplay/renderer/build/schemas/schema";
import { APMoveResult } from "../schemas/moveresults.js";
import { RectGrid, reviver, UserFacingError } from "../common/index.js";
import i18next from "i18next";

export const gameApgamesEn = {
    variants: {
        "#trees": {
            name: "Standard trees",
        },
        "trees-alt": {
            name: "Alternative trees",
            description: "The six trees are placed in the alternative layout given in the rules.",
        },
    },
    validation: {
        INITIAL_INSTRUCTIONS_PLACE_PIG: "Place a pig on an empty cell. It may not be adjacent to a pumpkin (diagonals included), if at all possible.",
        INITIAL_INSTRUCTIONS_PLACE_PUMPKIN: "Plant a pumpkin on any empty cell.",
        INITIAL_INSTRUCTIONS_BITE: "Every pig next to a pumpkin must eat one. Select a pig or a pumpkin.",
        INITIAL_INSTRUCTIONS_RUN: "Choose the direction in which the pigs run.",
        TOO_CLOSE: "You may not place a pig next to a pumpkin while other cells are available.",
        BITE_TARGET: "Select the pumpkin this pig eats.",
        BITE_MORE: "Some pigs still have a pumpkin to eat.",
        BITE_FIRST: "Choose which pumpkins are eaten before choosing a direction.",
        BITE_INVALID: "The pig at {{pig}} can't eat a pumpkin at {{where}}.",
        NO_BITE: "There is no pig that can eat there.",
    },
    status: {
        TO_PLANT: "Pumpkins left to plant",
        ON_BOARD: "Pumpkins on the board",
    },
};

export const gameApresultsEn = {
    EOG: {
        eaten: "The game has ended because two or fewer pumpkins are left on the board.",
        planted: "The game has ended because the last pumpkin has been planted.",
    },
};

export type playerid = 1 | 2;
// Seat 1 is the Herd (pigs), seat 2 is the Farmer (pumpkins). Trees belong to nobody.
export type CellContents = "pig" | "pumpkin" | "tree";
type RunDir = "n" | "e" | "s" | "w";
type Bite = [pig: string, pumpkin: string];

const SIZE = 8;
const PIGS = 5;
const PUMPKINS = 20;
const HERD_WINS_AT = 2;
const DIRS: RunDir[] = ["n", "e", "s", "w"];
const DELTAS: Record<RunDir, [number, number]> = { n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] };
const TREES = {
    standard: ["f8", "b7", "d5", "e4", "c3", "g2"],
    alternative: ["e8", "c7", "g6", "f4", "b3", "d1"],
};

/**
 * Icons from https://game-icons.net, used under CC BY 3.0 (https://creativecommons.org/licenses/by/3.0/):
 * "Pig" by Skoll, "Pumpkin" by Delapouite, "Pine tree" by Lorc.
 * Changes: background removed, outline added, colours set by the legend.
 */
const ICONS = {
    pig: "M213.705 344.935l2.7 53.87h-26.24l-19.46-55.41zm150.56.33l-.34 4.38 18.15 49.16h24.44l-5.66-56.51a326.16 326.16 0 0 1-36.57 2.97zm32.79-164.08a90.06 90.06 0 0 0 13.05-1.12c51.2-7.62 36.49-49.56 36.49-49.56s-40.36 9-52.83 23.42c.02 0-28.12 27.26 3.31 27.26zm81.85-25.33s-6.81 0-15.92.82a47 47 0 0 1-13.28 22.9 116.55 116.55 0 0 1 7.44 14.09c25.25-9.43 21.79-37.81 21.79-37.81zm11.8 100.18v41.49s-53.15 31.9-134.5 31.9c-2.19 0-4.44-.15-6.67-.2l-5.48 69.58h-19l-24.45-66.86-162.59-5.87-9.4 72.73h-22.63s-48.15-101.58-23.18-182.06c-5.55-3.84-11.38-8.17-16.73-12.7-5.13 2.65-10.26 4.11-15 3.85-15.76-.85-28.37-12.73-29.78-14.09l11.16-11.46c2.6 2.5 11.21 9.13 19.48 9.57a7.93 7.93 0 0 0 1.7-.11 46.36 46.36 0 0 1-4.59-6.47c-5.65-9.83-7-20.32-3.84-28.79a25.1 25.1 0 0 1 15.94-14.87c11.29-3.81 26.85-3.35 34.75 4.9 2.94 3.07 7.24 9.84 3 20.7-3.59 9.29-10.85 19.34-19.36 27.12 2.87 2.3 5.94 4.61 9.09 6.87 9.46-20.85 24.84-39.58 48.52-53.76a238.9 238.9 0 0 1 124-34.31 259.14 259.14 0 0 1 120.54 30.12 80.94 80.94 0 0 0-7.77 9.25c-7.6 10.67-9.67 20.49-6.15 29.19 2.85 7 10.23 15.42 29.24 15.42a105 105 0 0 0 15.41-1.3 80.49 80.49 0 0 0 24-7.18c15.75 25.72 17.22 58.67 28 61 12.79 2.72 26.29 6.34 26.29 6.34zm-406.69-94.52c.43-1.12 1.05-3.11.32-3.87-1.32-1.38-4.81-2.26-8.92-2.26a29.18 29.18 0 0 0-9.16 1.42c-3.13 1.05-5.12 2.81-6.09 5.38-1.46 3.95-.46 9.62 2.75 15.19a36.3 36.3 0 0 0 4.79 6.25c6.66-5.82 13.19-14.04 16.31-22.11zm331.14 81.55a9.05 9.05 0 1 0-9.05 9.05 9.05 9.05 0 0 0 9.05-9.05z",
    pumpkin: "M293.5 25.08c-19.9 21.16-44 43.18-75.6 51.3 9.6 13.18 16.6 28.02 22.6 40.22 4.7-.8 9.4-1.3 14.2-1.3 1.8 0 3.6.1 5.4.2-4.6-8.7-7.1-17.98-8.3-25.81l-.7-4.73 3.5-3.23c15.3-14.1 36.1-22.27 57.8-30.82-8.1-8.47-14.2-17.16-18.9-25.83zM254.7 133.3c-27.1 0-52.6 18.2-71.9 50.1-19.3 31.9-31.7 76.9-31.7 126.7s12.4 94.8 31.7 126.7c19.3 31.9 44.8 50.1 71.9 50.1 27.1 0 52.6-18.2 71.9-50.1 19.3-31.9 31.7-76.9 31.7-126.7s-12.4-94.8-31.7-126.7c-19.3-31.9-44.8-50.1-71.9-50.1zm-98.5 12.1c-18.1 0-36.8 16-51.2 45.9-14.42 29.8-23.69 72.2-23.69 119.1 0 46.9 9.27 89.3 23.69 119.1 14.4 29.9 33.1 45.9 51.2 45.9 8.3 0 16.8-3.4 24.9-9.9-4.9-6-9.5-12.5-13.7-19.4-21.4-35.3-34.3-83.2-34.3-136s12.9-100.7 34.3-136c4.1-6.8 8.6-13.2 13.4-19-8-6.4-16.4-9.7-24.6-9.7zm205.4 2.4c-9.6 0-19.3 4.5-28.5 13.1 3.1 4.2 6.1 8.6 8.9 13.2 21.4 35.3 34.3 83.2 34.3 136s-12.9 100.7-34.3 136c-3.5 5.8-7.2 11.2-11.2 16.3 9.8 10.1 20.4 15.4 30.8 15.4 18.1 0 36.8-16 51.2-45.9 14.4-29.8 23.7-72.2 23.7-119.1 0-46.9-9.3-89.3-23.7-119.1-14.4-29.9-33.1-45.9-51.2-45.9zm-267.77.9c-17.89 0-36.02 14.8-50.05 42.4-14.02 27.6-23.07 66.8-23.07 110.2 0 43.4 9.05 82.6 23.07 110.2 14.03 27.6 32.16 42.4 50.05 42.4 1.32 0 2.63-.1 3.95-.3-3.22-5-6.23-10.5-9.01-16.3-15.96-33.1-25.46-77.7-25.46-126.9s9.5-93.8 25.46-126.9c5.76-12 12.53-22.6 20.13-31.3-5-2.3-10.06-3.5-15.07-3.5zm324.37 1.5c-3.8 0-7.6.7-11.4 2 8.5 9.1 15.9 20.6 22.2 33.7 16 33.1 25.5 77.7 25.5 126.9S445 406.6 429 439.7c-2.6 5.5-5.5 10.7-8.5 15.6 17.1-1.2 34.3-15.9 47.7-42.3 14.1-27.6 23.1-66.8 23.1-110.2 0-43.4-9-82.6-23.1-110.2-14-27.6-32.1-42.4-50-42.4z",
    tree: "M249.28 19.188v.25c-18.114 38.634-45.065 72.36-77.686 102.937l37.72-3.938-51.345 65.032 24.81-7.907-33.624 54.875 16.53 9.843-65.25 92.157 36.095.188-51.686 83.594 63.562-8.126 12 32.094 66.438-25.282L215.5 493.28h52.938l-6.532-68.217 38.188 16.406 10.187-24.783 44.283 20.97 56.406-20.75-37.064-64.094-12.437-2.282 6.78 17.19 7.844 19.905-19.938-7.78-50.906-19.908V395.688l-14.156-8.594-69.375-42-21.595 21.25-18.03 17.75 2.155-25.22 2.125-24.655 18.188 1.56 9.218-9.092 5.19-5.094 6.218 3.75 61.375 37.156v-29.906l12.75 4.97 43.718 17.092-5.092-12.906-6.157-15.656 16.533 3.03 45.468 8.345-34.53-38.94-23.625 14.033-6.688 3.968-5.125-5.874-14.28-16.437.218 1.217-18.406 3.22-5.97-34.313-5.75-33.063 22 25.345 31.188 35.875 43.907-26.03c-24.67-19.543-39.507-33.87-49.658-48.814l.813 12.656 1.97 31-18.75-24.75-34.47-45.437-22.25 46.813-13.844 29.125-3.843-32.032-3.5-28.843 16.532-1.968 16.624-34.97 6.594-13.875 9.28 12.22 25 32.936-.75-11.53-.906-14.28 13.47 4.936L341.81 188l-26.125-35.156-55.843-28.875-8.938 20.218-9.656 21.937-7.72-22.688-7.468-21.875 16.97-5.78 3.718-8.438 4-9.125 8.844 4.593 49.375 25.53 16.467-5.562c-43.42-34.31-64.63-68.886-76.156-103.593z",
};
const iconDef = (d: string) => ({
    viewBox: [-20, -20, 552, 552] as [number, number, number, number],
    markup: `<path data-slot-stroke="border" fill="none" stroke="#000" stroke-width="26" stroke-linejoin="round" d="${d}"/><path data-slot-fill="fill" fill="#fff" d="${d}"/>`,
});

export interface IMoveState extends IIndividualState {
    currplayer: playerid;
    board: Map<string, CellContents>;
    planted: number;
    lastmove?: string;
};

export interface IPumpkinState extends IAPGameState {
    winner: playerid[];
    stack: Array<IMoveState>;
};

export class PumpkinGame extends GameBase {

    public static readonly gameinfo: APGamesInformation = {
        name: "Bite the Pumpkin!",
        uid: "pumpkin",
        playercounts: [2],
        version: "20270101",
        dateAdded: "2027-01-01",
        description: "A herd of pigs runs across the field, eating every pumpkin it ends up next to, while a tenacious farmer keeps planting new ones.",
        notes: "The first player is always the Herd. The Farmer wins immediately on planting the 20th pumpkin. Icons by Skoll, Delapouite and Lorc (game-icons.net, CC BY 3.0).",
        urls: [
            "https://www.formikaio.it/blog/wp-content/uploads/2020/06/bite_the_pumpkin_2020.pdf",
            "https://boardgamegeek.com/boardgame/292036/bite-the-pumpkin",
        ],
        people: [
            {
                type: "designer",
                name: "Giuliano Polverari",
                urls: ["https://www.formikaio.it/blog/azzanna-la-zucca/"],
            },
        ],
        variants: [
            { uid: "#trees" },
            { uid: "trees-alt", group: "trees" },
        ],
        categories: [
            "goal>cripple",
            "goal>vigil",
            "mechanic>asymmetry",
            "mechanic>place",
            "mechanic>move>group",
            "mechanic>capture",
            "board>shape>rect",
            "board>connect>rect",
            "components>simple>1per",
        ],
        flags: ["experimental", "custom-colours"],
        customizations: [
            {
                num: 1,
                default: "#f29ca3",
                explanation: "Colour of the pigs",
                player: 1,
            },
            {
                num: 2,
                default: "#f57c00",
                explanation: "Colour of the pumpkins",
                player: 2,
            },
            {
                num: 3,
                default: "#3a7d34",
                explanation: "Colour of the trees",
            },
        ],
    };

    public static coords2algebraic(x: number, y: number): string {
        return GameBase.coords2algebraic(x, y, SIZE);
    }
    public static algebraic2coords(cell: string): [number, number] {
        return GameBase.algebraic2coords(cell, SIZE);
    }

    private static readonly grid = new RectGrid(SIZE, SIZE);

    public numplayers = 2;
    public currplayer: playerid = 1;
    public board!: Map<string, CellContents>;
    public planted = 0;
    public gameover = false;
    public winner: playerid[] = [];
    public variants: string[] = [];
    public stack!: Array<IMoveState>;
    public results: Array<APMoveResult> = [];
    // Only for displaying a move in progress
    private lying: string[] = [];
    private dots: string[] = [];

    constructor(state?: IPumpkinState | string, variants?: string[]) {
        super();
        if (state === undefined) {
            if (variants !== undefined) {
                this.variants = this.applyVariantConstraints(variants);
            }
            const trees = this.variants.includes("trees-alt") ? TREES.alternative : TREES.standard;
            const fresh: IMoveState = {
                _version: PumpkinGame.gameinfo.version,
                _results: [],
                _timestamp: new Date(),
                currplayer: 1,
                board: new Map(trees.map((cell) => [cell, "tree"])),
                planted: 0,
            };
            this.stack = [fresh];
        } else {
            if (typeof state === "string") {
                state = JSON.parse(state, reviver) as IPumpkinState;
            }
            if (state.game !== PumpkinGame.gameinfo.uid) {
                throw new Error(`The Bite the Pumpkin! engine cannot process a game of '${state.game}'.`);
            }
            this.gameover = state.gameover;
            this.winner = [...state.winner];
            this.variants = state.variants;
            this.stack = [...state.stack];
        }
        this.load();
    }

    public load(idx = -1): PumpkinGame {
        if (idx < 0) {
            idx += this.stack.length;
        }
        if (idx < 0 || idx >= this.stack.length) {
            throw new Error("Could not load the requested state from the stack.");
        }
        const state = this.stack[idx];
        this.currplayer = state.currplayer;
        this.board = new Map(state.board);
        this.planted = state.planted;
        this.lastmove = state.lastmove;
        this.results = [...state._results];
        this.lying = [];
        this.dots = [];
        return this;
    }

    private static neighbours(cell: string): string[] {
        const [x, y] = PumpkinGame.algebraic2coords(cell);
        return PumpkinGame.grid.adjacencies(x, y, true).map(([nx, ny]) => PumpkinGame.coords2algebraic(nx, ny));
    }

    private cellsWith(contents: CellContents): string[] {
        return [...this.board.entries()].filter(([, c]) => c === contents).map(([cell]) => cell).sort();
    }

    private nextToPumpkin(cell: string): boolean {
        return PumpkinGame.neighbours(cell).some((n) => this.board.get(n) === "pumpkin");
    }

    /** The Herd is still placing its pigs. */
    private isPlacingPigs(): boolean {
        return this.currplayer === 1 && this.cellsWith("pig").length < PIGS;
    }

    private placements(): string[] {
        const empty: string[] = [];
        for (let y = 0; y < SIZE; y++) {
            for (let x = 0; x < SIZE; x++) {
                const cell = PumpkinGame.coords2algebraic(x, y);
                if (!this.board.has(cell)) {
                    empty.push(cell);
                }
            }
        }
        if (this.currplayer === 1) {
            const away = empty.filter((cell) => !this.nextToPumpkin(cell));
            if (away.length > 0) {
                return away;
            }
        }
        return empty;
    }

    /** Pumpkins that `pig` may still eat once `bites` have been carried out. */
    private targets(pig: string, bites: Bite[]): string[] {
        if (this.board.get(pig) !== "pig" || bites.some(([p]) => p === pig) || this.herdWinsWith(bites)) {
            return [];
        }
        return PumpkinGame.neighbours(pig)
            .filter((n) => this.board.get(n) === "pumpkin" && !bites.some(([, t]) => t === n))
            .sort();
    }

    private herdWinsWith(bites: Bite[]): boolean {
        return this.cellsWith("pumpkin").length - bites.length <= HERD_WINS_AT;
    }

    /** No bite is due any more, so that the Herd may run. */
    private bitesDone(bites: Bite[]): boolean {
        return this.cellsWith("pig").every((pig) => this.targets(pig, bites).length === 0);
    }

    /** With no bite due, whether the turn also needs a direction. */
    private needsRun(bites: Bite[]): boolean {
        return !this.herdWinsWith(bites) && bites.length < PIGS;
    }

    /**
     * Every complete way to carry out the bites. The order of the bites makes no difference to the result,
     * so each set of bites appears only once, sorted by pig.
     */
    private biteSets(): Bite[][] {
        const pigs = this.cellsWith("pig");
        const sets: Bite[][] = [];
        const extend = (i: number, bites: Bite[]) => {
            if (i === pigs.length || this.herdWinsWith(bites)) {
                if (this.bitesDone(bites)) {
                    sets.push(bites);
                }
                return;
            }
            for (const target of this.targets(pigs[i], bites)) {
                extend(i + 1, [...bites, [pigs[i], target]]);
            }
            // This pig may go without if the others eat all it can reach; `bitesDone` checks that they did.
            extend(i + 1, bites);
        };
        extend(0, []);
        return sets;
    }

    private static notation(bites: Bite[], dir?: RunDir): string {
        const parts = [...bites].sort(([a], [b]) => a.localeCompare(b)).map(([pig, target]) => `${pig}x${target}`);
        if (dir !== undefined) {
            parts.push(dir);
        }
        return parts.join(",");
    }

    public moves(): string[] {
        if (this.gameover) { return []; }
        if (this.currplayer === 2 || this.isPlacingPigs()) {
            return this.placements();
        }
        const moves: string[] = [];
        for (const bites of this.biteSets()) {
            if (this.needsRun(bites)) {
                moves.push(...DIRS.map((dir) => PumpkinGame.notation(bites, dir)));
            } else {
                moves.push(PumpkinGame.notation(bites));
            }
        }
        return moves;
    }

    /**
     * Splits a Herd turn such as `a7xa6,b6xc7,s`. The last part may also be an unfinished bite (`b6x`).
     * Returns undefined if the text isn't shaped like one.
     */
    private static parse(m: string): { bites: Bite[]; pig?: string; dir?: RunDir } | undefined {
        const bites: Bite[] = [];
        const parts = m === "" ? [] : m.split(",");
        for (const [i, part] of parts.entries()) {
            const bite = /^([a-h][1-8])x([a-h][1-8])?$/.exec(part);
            const last = i === parts.length - 1;
            if (bite !== null && bite[2] !== undefined) {
                bites.push([bite[1], bite[2]]);
            } else if (bite !== null && last) {
                return { bites, pig: bite[1] };
            } else if (last && DIRS.includes(part as RunDir)) {
                return { bites, dir: part as RunDir };
            } else {
                return undefined;
            }
        }
        return { bites };
    }

    public handleClick(move: string, row: number, col: number, piece?: string): IClickResult {
        try {
            const newmove = this.clickToMove(move, row, col, piece);
            const result = this.validateMove(newmove) as IClickResult;
            result.move = result.valid ? newmove : move;
            return result;
        } catch (e) {
            return {
                move,
                valid: false,
                message: i18next.t("apgames:validation._general.GENERIC", { move, row, col, piece, emessage: (e as Error).message }),
            };
        }
    }

    private clickToMove(move: string, row: number, col: number, piece?: string): string {
        if (this.currplayer === 2 || this.isPlacingPigs()) {
            return piece?.startsWith("_btn_") ? move : PumpkinGame.coords2algebraic(col, row);
        }
        const { bites, pig } = PumpkinGame.parse(move) ?? { bites: [] };
        if (piece?.startsWith("_btn_")) {
            const dir = piece.substring("_btn_".length) as RunDir;
            // Bites that leave no choice needn't be clicked.
            const chosen = PumpkinGame.notation(bites).split(",").filter((b) => b !== "");
            const matching = this.biteSets().filter((set) => {
                const all = PumpkinGame.notation(set).split(",");
                return chosen.every((b) => all.includes(b));
            });
            return PumpkinGame.notation(matching.length === 1 ? matching[0] : bites, dir);
        }
        const cell = PumpkinGame.coords2algebraic(col, row);
        // Clicking either end of a bite takes it back.
        const others = bites.filter((b) => !b.includes(cell));
        if (others.length < bites.length) {
            return PumpkinGame.notation(others);
        }
        const prefix = bites.length > 0 ? `${PumpkinGame.notation(bites)},` : "";
        if (this.board.get(cell) === "pig") {
            if (cell === pig) {
                return PumpkinGame.notation(bites);
            }
            const targets = this.targets(cell, bites);
            return targets.length === 1 ? PumpkinGame.notation([...bites, [cell, targets[0]]]) : `${prefix}${cell}x`;
        }
        if (pig !== undefined) {
            return PumpkinGame.notation([...bites, [pig, cell]]);
        }
        const eaters = this.cellsWith("pig").filter((p) => this.targets(p, bites).includes(cell));
        if (eaters.length === 1) {
            return PumpkinGame.notation([...bites, [eaters[0], cell]]);
        }
        // Nothing to go by: let validateMove explain.
        return `${prefix}${cell}x`;
    }

    public validateMove(m: string): IValidationResult {
        const result: IValidationResult = { valid: false, message: i18next.t("apgames:validation._general.DEFAULT_HANDLER") };
        m = m.toLowerCase().replace(/\s+/g, "");

        if (this.currplayer === 2 || this.isPlacingPigs()) {
            if (m === "") {
                result.valid = true;
                result.complete = -1;
                result.message = this.currplayer === 1
                    ? i18next.t("apgames:validation.pumpkin.INITIAL_INSTRUCTIONS_PLACE_PIG")
                    : i18next.t("apgames:validation.pumpkin.INITIAL_INSTRUCTIONS_PLACE_PUMPKIN");
                return result;
            }
            if (!/^[a-h][1-8]$/.test(m)) {
                result.message = i18next.t("apgames:validation._general.INVALIDCELL", { cell: m });
                return result;
            }
            if (this.board.has(m)) {
                result.message = i18next.t("apgames:validation._general.OCCUPIED", { where: m });
                return result;
            }
            if (!this.placements().includes(m)) {
                result.message = i18next.t("apgames:validation.pumpkin.TOO_CLOSE");
                return result;
            }
            result.valid = true;
            result.complete = 1;
            result.message = i18next.t("apgames:validation._general.VALID_MOVE");
            return result;
        }

        const parsed = PumpkinGame.parse(m);
        if (parsed === undefined) {
            result.message = i18next.t("apgames:validation._general.INVALID_MOVE", { move: m });
            return result;
        }
        const { bites, pig, dir } = parsed;
        for (const [i, [eater, target]] of bites.entries()) {
            if (!this.targets(eater, bites.slice(0, i)).includes(target)) {
                result.message = i18next.t("apgames:validation.pumpkin.BITE_INVALID", { pig: eater, where: target });
                return result;
            }
        }
        if (pig !== undefined) {
            if (this.targets(pig, bites).length === 0) {
                result.message = i18next.t("apgames:validation.pumpkin.NO_BITE");
                return result;
            }
            result.valid = true;
            result.complete = -1;
            result.canrender = true;
            result.message = i18next.t("apgames:validation.pumpkin.BITE_TARGET");
            return result;
        }
        if (!this.bitesDone(bites)) {
            if (dir !== undefined) {
                result.message = i18next.t("apgames:validation.pumpkin.BITE_FIRST");
                return result;
            }
            result.valid = true;
            result.complete = -1;
            result.canrender = true;
            result.message = bites.length === 0
                ? i18next.t("apgames:validation.pumpkin.INITIAL_INSTRUCTIONS_BITE")
                : i18next.t("apgames:validation.pumpkin.BITE_MORE");
            return result;
        }
        if (this.needsRun(bites) && dir === undefined) {
            result.valid = true;
            result.complete = -1;
            result.canrender = true;
            result.message = i18next.t("apgames:validation.pumpkin.INITIAL_INSTRUCTIONS_RUN");
            return result;
        }
        if (!this.needsRun(bites) && dir !== undefined) {
            result.message = i18next.t("apgames:validation._general.INVALID_MOVE", { move: m });
            return result;
        }
        result.valid = true;
        result.complete = 1;
        result.canrender = true;
        result.message = i18next.t("apgames:validation._general.VALID_MOVE");
        return result;
    }

    public move(m: string, { partial = false, trusted = false } = {}): PumpkinGame {
        if (this.gameover) {
            throw new UserFacingError("MOVES_GAMEOVER", i18next.t("apgames:validation._general.MOVES_GAMEOVER"));
        }

        m = m.toLowerCase().replace(/\s+/g, "");
        const herdTurn = this.currplayer === 1 && !this.isPlacingPigs();
        if (!trusted) {
            const result = this.validateMove(m);
            if (!result.valid) {
                throw new UserFacingError("VALIDATION_GENERAL", result.message);
            }
        }
        const parsed = herdTurn ? PumpkinGame.parse(m)! : undefined;
        if (!partial) {
            if (parsed !== undefined && parsed.pig === undefined) {
                // Bites may be typed in any order
                m = PumpkinGame.notation(parsed.bites, parsed.dir);
            }
            if (!trusted && !this.moves().includes(m)) {
                throw new UserFacingError("VALIDATION_FAILSAFE", i18next.t("apgames:validation._general.FAILSAFE", { move: m }));
            }
        }

        this.results = [];
        this.lying = [];
        this.dots = [];
        if (parsed === undefined) {
            if (m === "") { return this; }
            const contents = this.currplayer === 1 ? "pig" : "pumpkin";
            this.board.set(m, contents);
            if (contents === "pumpkin") {
                this.planted++;
            }
            this.results.push({ type: "place", where: m, what: contents });
        } else {
            if (parsed.pig !== undefined) {
                this.dots = this.targets(parsed.pig, parsed.bites);
            }
            for (const [pig, target] of parsed.bites) {
                this.board.delete(target);
                this.lying.push(pig);
                this.results.push({ type: "capture", where: target, what: "pumpkin" });
            }
            if (parsed.dir !== undefined) {
                this.run(parsed.dir);
            }
        }
        if (partial) { return this; }

        this.lying = [];
        this.lastmove = m;
        this.currplayer = this.currplayer === 1 ? 2 : 1;
        this.checkEOG();
        this.saveState();
        return this;
    }

    /** All standing pigs run until blocked. The one in front goes first, so that the others queue up behind it. */
    private run(dir: RunDir): void {
        const [dx, dy] = DELTAS[dir];
        const ahead = (cell: string) => {
            const [x, y] = PumpkinGame.algebraic2coords(cell);
            return x * dx + y * dy;
        };
        const standing = this.cellsWith("pig").filter((pig) => !this.lying.includes(pig));
        standing.sort((a, b) => ahead(b) - ahead(a));
        for (const from of standing) {
            let [x, y] = PumpkinGame.algebraic2coords(from);
            while (PumpkinGame.grid.inBounds(x + dx, y + dy) && !this.board.has(PumpkinGame.coords2algebraic(x + dx, y + dy))) {
                x += dx;
                y += dy;
            }
            const to = PumpkinGame.coords2algebraic(x, y);
            if (to !== from) {
                this.board.delete(from);
                this.board.set(to, "pig");
                this.results.push({ type: "move", from, to, what: "pig" });
            }
        }
    }

    protected checkEOG(): PumpkinGame {
        const justPlayed: playerid = this.currplayer === 1 ? 2 : 1;
        const inSetup = this.planted < PIGS;
        if (justPlayed === 1 && !inSetup && this.cellsWith("pumpkin").length <= HERD_WINS_AT) {
            this.gameover = true;
            this.winner = [1];
            this.results.push({ type: "eog", reason: "eaten" });
        } else if (justPlayed === 2 && this.planted === PUMPKINS) {
            this.gameover = true;
            this.winner = [2];
            this.results.push({ type: "eog", reason: "planted" });
        }
        if (this.gameover) {
            this.results.push({ type: "winners", players: [...this.winner] });
        }
        return this;
    }

    public state(): IPumpkinState {
        return {
            game: PumpkinGame.gameinfo.uid,
            numplayers: this.numplayers,
            variants: this.variants,
            gameover: this.gameover,
            winner: [...this.winner],
            stack: [...this.stack],
        };
    }

    public moveState(): IMoveState {
        return {
            _version: PumpkinGame.gameinfo.version,
            _results: [...this.results],
            _timestamp: new Date(),
            currplayer: this.currplayer,
            lastmove: this.lastmove,
            board: new Map(this.board),
            planted: this.planted,
        };
    }

    public getPlayerColour(p: playerid): Colourfuncs {
        return p === 1
            ? { func: "custom", default: "#f29ca3", palette: 1 }
            : { func: "custom", default: "#f57c00", palette: 2 };
    }

    public render(): APRenderRep {
        const rows: string[] = [];
        for (let y = 0; y < SIZE; y++) {
            const row: string[] = [];
            for (let x = 0; x < SIZE; x++) {
                const cell = PumpkinGame.coords2algebraic(x, y);
                switch (this.board.get(cell)) {
                    case "pig": row.push(this.lying.includes(cell) ? "L" : "P"); break;
                    case "pumpkin": row.push("O"); break;
                    case "tree": row.push("T"); break;
                    default: row.push("-");
                }
            }
            rows.push(row.join(""));
        }

        const rep: APRenderRep = {
            board: {
                style: "squares-checkered",
                width: SIZE,
                height: SIZE,
            },
            glyphDefs: {
                pig: iconDef(ICONS.pig),
                pumpkin: iconDef(ICONS.pumpkin),
                tree: iconDef(ICONS.tree),
            },
            legend: {
                P: { def: "pig", paint: { fill: this.getPlayerColour(1) }, scale: 1.1, orientation: "vertical" },
                // Lying down after a meal
                L: { def: "pig", paint: { fill: this.getPlayerColour(1) }, scale: 1.1, orientation: "vertical", rotate: 90 },
                O: { def: "pumpkin", paint: { fill: this.getPlayerColour(2) }, orientation: "vertical" },
                T: { def: "tree", paint: { fill: { func: "custom", default: "#3a7d34", palette: 3 } }, orientation: "vertical" },
            },
            pieces: rows.join("\n"),
        };
        // The buttons are always there, dimmed when of no use, so that the board keeps its size and position.
        const canRun = !this.gameover && this.currplayer === 1 && !this.isPlacingPigs();
        const buttons = [["↑ N", "n"], ["→ E", "e"], ["↓ S", "s"], ["← W", "w"]].map(([label, value]) => ({
            label,
            value,
            ...(canRun ? {} : { attributes: [{ name: "opacity", value: "0.25" }] as [{ name: string; value: string }] }),
        }));
        rep.areas = [
            {
                type: "buttonBar",
                position: "right",
                buttons: buttons as [typeof buttons[0], ...typeof buttons],
            },
        ];

        const at = (cell: string): RowCol => {
            const [col, row] = PumpkinGame.algebraic2coords(cell);
            return { row, col };
        };
        rep.annotations = [];
        for (const r of this.results) {
            if (r.type === "place") {
                rep.annotations.push({ type: "enter", targets: [at(r.where!)] });
            } else if (r.type === "capture") {
                rep.annotations.push({ type: "exit", targets: [at(r.where!)] });
            } else if (r.type === "move") {
                rep.annotations.push({ type: "move", targets: [at(r.from), at(r.to)] });
            }
        }
        if (this.dots.length > 0) {
            rep.annotations.push({ type: "dots", targets: this.dots.map(at) as [RowCol, ...RowCol[]] });
        }
        return rep;
    }

    public sidebarStatuses(): IStatus[] {
        return [
            { key: this.neutralAreaLabel("apgames:status.pumpkin.ON_BOARD"), value: [this.cellsWith("pumpkin").length.toString()] },
            { key: this.neutralAreaLabel("apgames:status.pumpkin.TO_PLANT"), value: [(PUMPKINS - this.planted).toString()] },
        ];
    }

    public clone(): PumpkinGame {
        return new PumpkinGame(this.serialize());
    }
}

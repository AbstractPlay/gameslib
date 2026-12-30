import type { Colourfuncs, MarkerFlood, RowCol } from "@abstractplay/renderer/build/schemas/schema";
import { columnLabelToIndex } from "../../common/columnLabels.js";

export const SUFF_WIDTH = 17;
export const SUFF_HEIGHT = 17;

/** Main playfield columns (excludes prison and hospital files). */
export const SUFF_MAIN_COL0 = 1;
export const SUFF_MAIN_COL1 = 15;

export const SUFF_PRISON_COL = 0;
export const SUFF_HOSPITAL_COL = 16;

export type playerid = 1 | 2;
export type rank = 1 | 2;

export const SUFF_P1_GREEN = "#007f00";

export const COLOUR_BUILDING: Colourfuncs = { func: "custom", default: "#ffffff", palette: 3 };
export const COLOUR_CUSTODY: Colourfuncs = { func: "custom", default: "#b6b4cc", palette: 4 };
export const COLOUR_YARD: Colourfuncs = { func: "custom", default: "#e1f0e0", palette: 7 };
export const COLOUR_ARENA: Colourfuncs = { func: "custom", default: "#fbe4ee", palette: 5 };
export const COLOUR_APPROACH: Colourfuncs = { func: "custom", default: "#fffbe6", palette: 6 };
export const COLOUR_P1: Colourfuncs = { func: "custom", default: SUFF_P1_GREEN, palette: 1 };

export const COLOUR_LABEL: Colourfuncs = {
    func: "flatten",
    fg: "_context_strokes",
    bg: "_context_board",
    opacity: 0.5,
};

const LINE_COLOUR = "_context_strokes";

export function cellKey(col: number, row: number): string {
    return `${col},${row}`;
}

export function parseCellKey(key: string): [number, number] {
    const [c, r] = key.split(",").map(n => parseInt(n, 10));
    return [c!, r!];
}

export function inRect(col: number, row: number, c0: number, r0: number, c1: number, r1: number): boolean {
    return col >= c0 && col <= c1 && row >= r0 && row <= r1;
}

export function isCommons(col: number, row: number): boolean {
    return inRect(col, row, 7, 3, 9, 4);
}

export function isAlbertHall(col: number, row: number): boolean {
    return inRect(col, row, 7, 12, 9, 13);
}

/** Police captives held by Suffragettes (P1): entire left file. */
export function isPrisonFile(col: number): boolean {
    return col === SUFF_PRISON_COL;
}

/** Suffragette captives held by Police (P2): entire right file. */
export function isHospitalFile(col: number): boolean {
    return col === SUFF_HOSPITAL_COL;
}

/** Former blocked cells beside Prison (shifted main-board corner). */
export function isPrisonAnnex(col: number, row: number): boolean {
    return col === 1 && row >= 0 && row <= 3;
}

/** Former blocked cells beside Hospital (shifted main-board corner). */
export function isHospitalAnnex(col: number, row: number): boolean {
    return col === SUFF_MAIN_COL1 && row >= 13 && row <= 16;
}

export function isPrisonCustody(col: number, row: number): boolean {
    return isPrisonFile(col) || isPrisonAnnex(col, row);
}

export function isHospitalCustody(col: number, row: number): boolean {
    return isHospitalFile(col) || isHospitalAnnex(col, row);
}

/** Empty cells where exchanged Suffragettes re-enter play. */
export function isPrisonYard(col: number, row: number): boolean {
    return col === 1 && row >= 11 && row <= 16;
}

/** Empty cells where exchanged Police re-enter play. */
export function isHospitalGrounds(col: number, row: number): boolean {
    return col === SUFF_MAIN_COL1 && row >= 0 && row <= 5;
}

export function isArena(col: number, row: number): boolean {
    return inRect(col, row, 4, 0, 12, 16);
}

export function isHoldingYard(col: number, row: number): boolean {
    return isPrisonYard(col, row) || isHospitalGrounds(col, row);
}

export function opponentBuilding(player: playerid, col: number, row: number): boolean {
    return player === 1 ? isCommons(col, row) : isAlbertHall(col, row);
}

export function ownHallForbidden(player: playerid, col: number, row: number): boolean {
    return player === 1 ? isAlbertHall(col, row) : isCommons(col, row);
}

/** P1 captives (Prison, left): b17–b14 then a17 down to a1. */
export function prisonSlotKeys(): string[] {
    const cells: string[] = [];
    for (let row = 0; row <= 3; row++) {
        cells.push(cellKey(1, row));
    }
    for (let row = 0; row < SUFF_HEIGHT; row++) {
        cells.push(cellKey(SUFF_PRISON_COL, row));
    }
    return cells;
}

/** P2 captives (Hospital, right): p1–p4 then q1–q17 (p17–p14 are Hospital Grounds, not custody). */
export function hospitalSlotKeys(): string[] {
    const cells: string[] = [];
    for (let rank = 1; rank <= 4; rank++) {
        cells.push(cellKey(SUFF_MAIN_COL1, SUFF_HEIGHT - rank));
    }
    for (let rank = 1; rank <= SUFF_HEIGHT; rank++) {
        cells.push(cellKey(SUFF_HOSPITAL_COL, SUFF_HEIGHT - rank));
    }
    return cells;
}

/** @deprecated Use {@link prisonSlotKeys}. */
export const prisonFileSlotKeys = prisonSlotKeys;

/** @deprecated Use {@link hospitalSlotKeys}. */
export const hospitalFileSlotKeys = hospitalSlotKeys;

export function yardCellsFor(player: playerid): string[] {
    const cells: string[] = [];
    if (player === 1) {
        for (let row = 11; row <= 16; row++) {
            cells.push(cellKey(1, row));
        }
    } else {
        for (let row = 0; row <= 5; row++) {
            cells.push(cellKey(SUFF_MAIN_COL1, row));
        }
    }
    return cells;
}

export function blockedRowCols(): RowCol[] {
    return [];
}

type RegionKind = "building" | "custody" | "yard" | "arena" | "approach";

function regionKind(col: number, row: number): RegionKind {
    if (isPrisonCustody(col, row) || isHospitalCustody(col, row)) {
        return "custody";
    }
    if (isHoldingYard(col, row)) {
        return "yard";
    }
    if (isCommons(col, row) || isAlbertHall(col, row)) {
        return "building";
    }
    if (isArena(col, row)) {
        return "arena";
    }
    return "approach";
}

export function floodMarkers(): MarkerFlood[] {
    const byKind: Record<RegionKind, RowCol[]> = {
        building: [],
        custody: [],
        yard: [],
        arena: [],
        approach: [],
    };
    for (let row = 0; row < SUFF_HEIGHT; row++) {
        for (let col = 0; col < SUFF_WIDTH; col++) {
            const kind = regionKind(col, row);
            byKind[kind].push({ row, col });
        }
    }
    const colourFor: Record<RegionKind, Colourfuncs> = {
        building: COLOUR_BUILDING,
        custody: COLOUR_CUSTODY,
        yard: COLOUR_YARD,
        arena: COLOUR_ARENA,
        approach: COLOUR_APPROACH,
    };
    const markers: MarkerFlood[] = [];
    for (const kind of ["building", "custody", "yard", "arena", "approach"] as const) {
        const pts = byKind[kind];
        if (pts.length > 0) {
            markers.push({
                type: "flood",
                belowGrid: true,
                colour: colourFor[kind],
                opacity: 1,
                points: pts as [RowCol, ...RowCol[]],
            });
        }
    }
    return markers;
}

function line(
    r0: number,
    c0: number,
    r1: number,
    c1: number,
    width = 5,
): { type: "line"; width: number; colour: string; points: [RowCol, RowCol] } {
    return {
        type: "line",
        width,
        colour: LINE_COLOUR,
        points: [{ row: r0, col: c0 }, { row: r1, col: c1 }],
    };
}

/** Rectangle border at outer edges of inclusive cell range (corner coords). */
export function frameLines(r0: number, c0: number, r1: number, c1: number, width = 5) {
    const top = r0;
    const bottom = r1 + 1;
    const left = c0;
    const right = c1 + 1;
    return [
        line(top, left, top, right, width),
        line(bottom, left, bottom, right, width),
        line(top, left, bottom, left, width),
        line(top, right, bottom, right, width),
    ];
}

/** Prison file + top annex (cols 0–1 rows 0–3) without a seam between a14–a17 and b14–b17. */
function prisonCustodyBorder(width = 5) {
    const bottom = SUFF_HEIGHT;
    return [
        line(0, 0, bottom, 0, width),
        line(0, 0, 0, 2, width),
        line(4, 1, 4, 2, width),
        line(0, 2, 4, 2, width),
        line(4, 1, bottom, 1, width),
        line(bottom, 0, bottom, 1, width),
    ];
}

/** Hospital file + bottom annex (cols 15–16 rows 13–16) without a seam between p/q ranks 1–4. */
function hospitalCustodyBorder(width = 5) {
    const bottom = SUFF_HEIGHT;
    return [
        line(0, bottom, bottom, bottom, width),
        line(0, SUFF_HOSPITAL_COL, 13, SUFF_HOSPITAL_COL, width),
        line(13, SUFF_MAIN_COL1, 13, SUFF_HOSPITAL_COL, width),
        line(13, SUFF_MAIN_COL1, bottom, SUFF_MAIN_COL1, width),
        line(bottom, SUFF_MAIN_COL1, bottom, bottom, width),
    ];
}

/**
 * Arena outline on the renderer square corner grid: integer row/col is a cell edge;
 * N.5 falls on the centre of file/rank N (not the seam). Seams d|e and m|n are cols e and n.
 */
const ARENA_FILE_WEST = columnLabelToIndex("e");
const ARENA_FILE_EAST = columnLabelToIndex("n");

export function borderLineMarkers(): Array<{ type: "line"; width: number; colour: string; points: [RowCol, RowCol] }> {
    const bottom = SUFF_HEIGHT;
    return [
        ...prisonCustodyBorder(),
        ...hospitalCustodyBorder(),
        ...frameLines(11, 1, 16, 1),
        ...frameLines(0, 15, 5, 15),
        ...frameLines(3, 7, 4, 9),
        ...frameLines(12, 7, 13, 9),
        line(0, ARENA_FILE_WEST, bottom, ARENA_FILE_WEST, 5),
        line(0, ARENA_FILE_EAST, bottom, ARENA_FILE_EAST, 5),
    ];
}

export type SetupPiece = { col: number; row: number; player: playerid; leader: boolean };

export const STARTING_PIECES: SetupPiece[] = (() => {
    const pieces: SetupPiece[] = [];
    const addRow = (row: number, player: playerid, leaderCols: number[]) => {
        for (let col = 2; col <= 14; col++) {
            pieces.push({ col, row, player, leader: leaderCols.includes(col) });
        }
    };
    addRow(11, 1, [2, 8, 14]);
    for (const col of [4, 12]) {
        pieces.push({ col, row: 12, player: 1, leader: true });
    }
    for (const col of [5, 6, 10, 11]) {
        pieces.push({ col, row: 12, player: 1, leader: false });
    }
    for (const col of [6, 10]) {
        pieces.push({ col, row: 13, player: 1, leader: false });
    }
    addRow(5, 2, [2, 8, 14]);
    for (const col of [4, 12]) {
        pieces.push({ col, row: 4, player: 2, leader: true });
    }
    for (const col of [5, 6, 10, 11]) {
        pieces.push({ col, row: 4, player: 2, leader: false });
    }
    for (const col of [6, 10]) {
        pieces.push({ col, row: 3, player: 2, leader: false });
    }
    return pieces;
})();
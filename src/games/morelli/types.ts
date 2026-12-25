import type { Colourfuncs } from "@abstractplay/renderer/build/schemas/schema";

export type playerid = 1 | 2;

/** Chebyshev distance 0 = violet throne inward through red at max distance. */
export const BAND_LETTERS = ["V", "I", "B", "G", "Y", "O", "R"] as const;

export const BAND_RGB = [
  "#ab82ff",
  "#5a529b",
  "#5c91fb",
  "#66cd00",
  "#ffcc00",
  "#ff8c00",
  "#cc0000",
] as const;

export const MORELLI_P1 = "#000";
export const MORELLI_P2 = "#fff";

export const BOARD_VARIANTS = {
  "#board": 13,
  "size-11": 11,
  "size-9": 9,
  "size-7": 7,
} as const;

export type BoardVariantUid = keyof typeof BOARD_VARIANTS;

export function boardSizeFromVariants(variants: string[]): number {
  for (const v of variants) {
    const n = BOARD_VARIANTS[v as BoardVariantUid];
    if (n !== undefined) {
      return n;
    }
  }
  return BOARD_VARIANTS["#board"];
}

export function piecesPerPlayer(boardSize: number): number {
  return 2 * (boardSize - 1);
}

export function maxChebyshev(boardSize: number): number {
  return (boardSize - 1) / 2;
}

/** Band letter at Chebyshev distance `d` from centre (0 = violet). */
export function bandLetter(d: number): string {
  return BAND_LETTERS[d] ?? "?";
}

/** Customization slot index (1-based) for band at distance d. */
export function bandCustomizationNum(d: number): number {
  return 3 + d;
}

/** Renderer palette binding for a band flood (not a raw palette index). */
export function bandColour(d: number): Colourfuncs {
  return { func: "custom", default: BAND_RGB[d] ?? "#ab82ff", palette: bandCustomizationNum(d) };
}
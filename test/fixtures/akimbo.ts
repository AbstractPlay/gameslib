/** Okimba 9×9 after …g6, h8; player 2 to move — e5 replaces the sole naked diagonal (prod bug). */
export const okimboReplaceNakedDiagonalState = {
    variants: ["size-9", "okimba"] as string[],
    currplayer: 2 as const,
    board: new Map<string, 1 | 2>([
        ["b2", 1], ["d5", 2], ["f5", 1], ["e4", 2], ["f4", 1],
        ["f2", 2], ["h2", 1], ["f6", 2], ["h6", 1], ["g6", 2], ["h8", 1],
    ]),
    nakedDiagonalP1: [] as string[],
    nakedDiagonalP2: ["e4", "d5"],
};

/** Player 2 east–west win on 9×9; legacy connPath extended along the full east column. */
export const player2EastWestWinBoard: Array<[string, 1 | 2]> = [
    ["a5", 1], ["b6", 2], ["a6", 1], ["a4", 2], ["d5", 1], ["b4", 2], ["d4", 1],
    ["d3", 2], ["e3", 1], ["b3", 2], ["e4", 1], ["c3", 2], ["d6", 1], ["d7", 2],
    ["c6", 1], ["i9", 2], ["a7", 1], ["i8", 2], ["a8", 1], ["i7", 2], ["a9", 1],
    ["i6", 2], ["b9", 1], ["i5", 2], ["b8", 1], ["i4", 2], ["c8", 1], ["i3", 2],
    ["d8", 1], ["i2", 2], ["d9", 1], ["h2", 2], ["e5", 1], ["g2", 2], ["f5", 1],
    ["f2", 2], ["f4", 1], ["e2", 2], ["f6", 1], ["d2", 2],
];
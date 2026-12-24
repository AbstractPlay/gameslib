import { punctFromColumns } from "./state.js";

/** Playground repro: T@e5 slide to m9 should allow multiple orients. */
export function tE5M9Fixture(currplayer: 1 | 2 = 2) {
    return punctFromColumns(
        [
            { id: "p1", code: "T", owner: 1, punct: "l8", orient: 4 },
            { id: "p2", code: "T", owner: 2, punct: "f7", orient: 1 },
            { id: "p3", code: "T", owner: 1, punct: "l7", orient: 3 },
            { id: "p4", code: "AM", owner: 2, punct: "d6", orient: 0 },
            { id: "p5", code: "SE", owner: 1, punct: "n8", orient: 0 },
            { id: "p6", code: "T", owner: 2, punct: "e5", orient: 1 },
            { id: "p7", code: "AM", owner: 1, punct: "m5", orient: 2 },
            { id: "p8", code: "AM", owner: 2, punct: "m9", orient: 2 },
            { id: "p9", code: "AM", owner: 1, punct: "f5", orient: 0 },
        ],
        [
            ["l8", [{ pieceId: "p1", owner: 1, level: 0, punct: true }]],
            ["l9", [{ pieceId: "p1", owner: 1, level: 0 }]],
            ["m8", [{ pieceId: "p1", owner: 1, level: 0 }]],
            ["f7", [{ pieceId: "p2", owner: 2, level: 0, punct: true }]],
            ["f6", [{ pieceId: "p2", owner: 2, level: 0 }]],
            ["e6", [{ pieceId: "p2", owner: 2, level: 0 }]],
            ["l7", [{ pieceId: "p3", owner: 1, level: 0, punct: true }]],
            ["m7", [{ pieceId: "p3", owner: 1, level: 0 }]],
            ["m6", [{ pieceId: "p3", owner: 1, level: 0 }]],
            ["d5", [{ pieceId: "p4", owner: 2, level: 0 }]],
            ["d6", [{ pieceId: "p4", owner: 2, level: 0, punct: true }]],
            ["e7", [{ pieceId: "p4", owner: 2, level: 0 }]],
            ["n6", [{ pieceId: "p5", owner: 1, level: 0 }]],
            ["n7", [{ pieceId: "p5", owner: 1, level: 0 }]],
            ["n8", [{ pieceId: "p5", owner: 1, level: 0, punct: true }]],
            ["e5", [{ pieceId: "p6", owner: 2, level: 0, punct: true }]],
            ["e4", [{ pieceId: "p6", owner: 2, level: 0 }]],
            ["d4", [{ pieceId: "p6", owner: 2, level: 0 }]],
            ["n5", [{ pieceId: "p7", owner: 1, level: 0 }]],
            ["m5", [{ pieceId: "p7", owner: 1, level: 0, punct: true }]],
            ["l6", [{ pieceId: "p7", owner: 1, level: 0 }]],
            ["n9", [{ pieceId: "p8", owner: 2, level: 0 }]],
            ["m9", [{ pieceId: "p8", owner: 2, level: 0, punct: true }]],
            ["l10", [{ pieceId: "p8", owner: 2, level: 0 }]],
            ["f4", [{ pieceId: "p9", owner: 1, level: 0 }]],
            ["f5", [{ pieceId: "p9", owner: 1, level: 0, punct: true }]],
            ["g6", [{ pieceId: "p9", owner: 1, level: 0 }]],
        ],
        currplayer,
    );
}
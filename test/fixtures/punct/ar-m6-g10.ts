import { punctFromColumns } from "./state.js";

/** AR@m6 stacked on SE; AL@g10; SC on f10/e10 — only f8–g10 bridge to g10 is legal. */
export function arM6G10Fixture(currplayer: 1 | 2 = 2) {
    return punctFromColumns(
        [
            { id: "p1", code: "SE", owner: 1, punct: "l9", orient: 0 },
            { id: "p2", code: "SE", owner: 2, punct: "m6", orient: 5 },
            { id: "p3", code: "T", owner: 1, punct: "l5", orient: 1 },
            { id: "p4", code: "AR", owner: 2, punct: "m6", orient: 4 },
            { id: "p5", code: "SE", owner: 1, punct: "l4", orient: 3 },
            { id: "p6", code: "T", owner: 1, punct: "f8", orient: 0 },
            { id: "p7", code: "AL", owner: 2, punct: "g10", orient: 0 },
            { id: "p8", code: "SC", owner: 1, punct: "e10", orient: 1 },
        ],
        [
            ["l7", [{ pieceId: "p1", owner: 1, level: 0 }]],
            ["l8", [{ pieceId: "p1", owner: 1, level: 0 }, { pieceId: "p4", owner: 2, level: 1 }]],
            ["l9", [{ pieceId: "p1", owner: 1, level: 0, punct: true }]],
            ["k6", [{ pieceId: "p2", owner: 2, level: 0 }]],
            ["l6", [{ pieceId: "p2", owner: 2, level: 0 }, { pieceId: "p5", owner: 1, level: 1 }]],
            [
                "m6",
                [
                    { pieceId: "p2", owner: 2, level: 0, punct: true },
                    { pieceId: "p4", owner: 2, level: 1, punct: true },
                ],
            ],
            ["l5", [{ pieceId: "p3", owner: 1, level: 0, punct: true }, { pieceId: "p5", owner: 1, level: 1 }]],
            ["l4", [{ pieceId: "p3", owner: 1, level: 0 }, { pieceId: "p5", owner: 1, level: 1, punct: true }]],
            ["k5", [{ pieceId: "p3", owner: 1, level: 0 }]],
            ["f8", [{ pieceId: "p6", owner: 1, level: 0, punct: true }]],
            ["e7", [{ pieceId: "p6", owner: 1, level: 0 }]],
            ["e8", [{ pieceId: "p6", owner: 1, level: 0 }]],
            ["m7", [{ pieceId: "p4", owner: 2, level: 1, bridgeGap: true }]],
            ["g10", [{ pieceId: "p7", owner: 2, level: 0, punct: true }]],
            ["g11", [{ pieceId: "p7", owner: 2, level: 0 }]],
            ["h12", [{ pieceId: "p7", owner: 2, level: 0 }]],
            ["f10", [{ pieceId: "p8", owner: 1, level: 0 }]],
            ["e10", [{ pieceId: "p8", owner: 1, level: 0, punct: true }]],
            ["d10", [{ pieceId: "p8", owner: 1, level: 0 }]],
        ],
        currplayer,
    );
}
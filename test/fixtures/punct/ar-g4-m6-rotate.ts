import { punctFromColumns } from "./state.js";

/** Mid-game: AR@g4 can stack on SE@m6 in two orients; partial preview must not break rotation. */
export function arG4M6RotateFixture(currplayer: 1 | 2 = 2) {
    return punctFromColumns(
        [
            { id: "p1", code: "SE", owner: 1, punct: "l9", orient: 0 },
            { id: "p2", code: "SE", owner: 2, punct: "m6", orient: 5 },
            { id: "p3", code: "T", owner: 1, punct: "l5", orient: 1 },
            { id: "p4", code: "AR", owner: 2, punct: "g4", orient: 1 },
            { id: "p5", code: "SE", owner: 1, punct: "e3", orient: 0 },
        ],
        [
            ["l7", [{ pieceId: "p1", owner: 1, level: 0 }]],
            ["l8", [{ pieceId: "p1", owner: 1, level: 0 }]],
            ["l9", [{ pieceId: "p1", owner: 1, level: 0, punct: true }]],
            ["k6", [{ pieceId: "p2", owner: 2, level: 0 }]],
            ["l6", [{ pieceId: "p2", owner: 2, level: 0 }]],
            ["m6", [{ pieceId: "p2", owner: 2, level: 0, punct: true }]],
            ["l5", [{ pieceId: "p3", owner: 1, level: 0, punct: true }]],
            ["l4", [{ pieceId: "p3", owner: 1, level: 0 }]],
            ["k5", [{ pieceId: "p3", owner: 1, level: 0 }]],
            ["h3", [{ pieceId: "p4", owner: 2, level: 0 }]],
            ["g3", [{ pieceId: "p4", owner: 2, level: 0 }]],
            ["g4", [{ pieceId: "p4", owner: 2, level: 0, punct: true }]],
            ["e1", [{ pieceId: "p5", owner: 1, level: 0 }]],
            ["e2", [{ pieceId: "p5", owner: 1, level: 0 }]],
            ["e3", [{ pieceId: "p5", owner: 1, level: 0, punct: true }]],
        ],
        currplayer,
    );
}
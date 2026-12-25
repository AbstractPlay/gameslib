import { punctFromColumns } from "./state.js";

/** AR p19 cannot slide to f12/e10/e11 when f12 is open after vacating but end heights were fudged as uniform. */
export function punctArG13InvalidBridgeGame() {
    return punctFromColumns(
        [
            { id: "p19", code: "AR", owner: 1, punct: "g13", orient: 0 },
            { id: "p15", code: "T", owner: 1, punct: "f10", orient: 0 },
        ],
        [
            ["g13", [{ pieceId: "p19", owner: 1, punct: true, level: 0 }]],
            ["f11", [{ pieceId: "p19", owner: 1, level: 0 }]],
            ["f12", [{ pieceId: "p19", owner: 1, level: 0 }]],
            ["f10", [{ pieceId: "p15", owner: 1, punct: true, level: 0 }]],
            ["e9", [{ pieceId: "p15", owner: 1, level: 0 }]],
            ["e10", [{ pieceId: "p15", owner: 1, level: 0 }]],
            ["e11", [{ pieceId: "p15", owner: 1, level: 0 }]],
        ],
        1,
    );
}
import { punctFromColumns } from "./state.js";

/** T p11 at f11 may slide punct along the ray to e10 or e11 (level-0 vacated footprint). */
export function punctTf11SlideGame() {
    return punctFromColumns(
        [{ id: "p11", code: "T", owner: 2, punct: "f11", orient: 0 }],
        [
            ["f11", [{ pieceId: "p11", owner: 2, punct: true, level: 0 }]],
            ["e10", [{ pieceId: "p11", owner: 2, level: 0 }]],
            ["e11", [{ pieceId: "p11", owner: 2, level: 0 }]],
        ],
        2,
    );
}
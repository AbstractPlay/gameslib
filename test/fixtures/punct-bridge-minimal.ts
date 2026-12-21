import { PunctGame } from "../../src/games/punct.js";
import { punctFromColumns } from "./punct/state.js";

/** Smallest board for AL@l10>l11/j12/k11: bridge ends l11 and j12 both at display height 1 after vacating p3. */
export function punctBridgeMinimalGame(): PunctGame {
    return punctFromColumns(
        [
            { id: "p3", code: "AL", owner: 1, punct: "l10", orient: 0 },
            { id: "p4", code: "T", owner: 2, punct: "j12", orient: 0 },
            { id: "p5", code: "T", owner: 1, punct: "h11", orient: 0 },
        ],
        [
            ["l10", [{ pieceId: "p3", owner: 1, punct: true, level: 0 }]],
            [
                "l11",
                [
                    { pieceId: "p5", owner: 1, punct: true, level: 0 },
                    { pieceId: "p3", owner: 1, level: 1 },
                ],
            ],
            ["m11", [{ pieceId: "p3", owner: 1, level: 0 }]],
            ["j12", [{ pieceId: "p4", owner: 2, punct: true, level: 0 }]],
            ["i12", [{ pieceId: "p4", owner: 2, level: 0 }]],
            ["i13", [{ pieceId: "p4", owner: 2, level: 0 }]],
        ],
        1,
    );
}
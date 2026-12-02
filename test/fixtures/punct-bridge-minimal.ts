import { PunctGame } from "../../src/games/punct.js";
import { punctFromColumns } from "./punct/state.js";

/** Smallest board that admits the AL@l10>l11/j12/k11 bridge jump (p3 over j12 support). */
export function punctBridgeMinimalGame(): PunctGame {
    return punctFromColumns(
        [
            { id: "p3", code: "AL", owner: 1, punct: "l10", orient: 0 },
            { id: "p4", code: "T", owner: 2, punct: "j12", orient: 0 },
        ],
        [
            ["l10", [{ pieceId: "p3", owner: 1, role: "punct", level: 0 }]],
            ["l11", [{ pieceId: "p3", owner: 1, role: "minor", level: 0 }]],
            ["m11", [{ pieceId: "p3", owner: 1, role: "minor", level: 0 }]],
            ["j12", [{ pieceId: "p4", owner: 2, role: "punct", level: 0 }]],
            ["i12", [{ pieceId: "p4", owner: 2, role: "minor", level: 0 }]],
            ["i13", [{ pieceId: "p4", owner: 2, role: "minor", level: 0 }]],
        ],
        1,
    );
}
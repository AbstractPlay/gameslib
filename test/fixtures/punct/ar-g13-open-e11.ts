import { punctFromColumns } from "./state.js";

/** Playground repro: p15 triangle leaves e11 open while e10 is stacked — minors must match height. */
export function punctArG13OpenE11Game() {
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
        ],
        1,
    );
}
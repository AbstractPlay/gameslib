import { PunctGraph } from "../../../src/games/punct/graph.js";
import { classifyBridgeDots, distinctOrients, pieceDots } from "../../../src/games/punct/pieces.js";
import type { PieceCode } from "../../../src/games/punct/types.js";

export interface OrientedTriple {
    code: PieceCode;
    orient: number;
    punct: string;
    cells: [string, string, string];
    ends: [string, string];
    middle: string;
}

const playableList = (graph: PunctGraph): string[] => [...graph.playable];

/** First legal triple in a straight line useful for bridge/stack tests. */
export function findOrientedTriple(graph: PunctGraph, code: PieceCode): OrientedTriple | undefined {
    for (const punct of playableList(graph)) {
        for (const orient of distinctOrients(code)) {
            const dots = pieceDots(graph, code, orient, punct);
            if (dots.length !== 3) {
                continue;
            }
            const shape = classifyBridgeDots(graph, dots);
            if (shape === undefined) {
                continue;
            }
            const path = graph.path(shape.ends[0].cell, shape.ends[1].cell);
            if (path === null || path.length < 3) {
                continue;
            }
            const minors = dots.filter((d) => d.role === "minor").map((d) => d.cell).sort();
            return {
                code,
                orient,
                punct,
                cells: [dots.find((d) => d.role === "punct")!.cell, minors[0]!, minors[1]!],
                ends: [shape.ends[0].cell, shape.ends[1].cell],
                middle: shape.middle.cell,
            };
        }
    }
    return undefined;
}

/** Colinear triple where the PÜNCT sits on an end (can stack onto support under the punct). */
export function findBridgeStackTriple(graph: PunctGraph, code: PieceCode): OrientedTriple | undefined {
    for (const punct of playableList(graph)) {
        for (const orient of distinctOrients(code)) {
            const dots = pieceDots(graph, code, orient, punct);
            if (dots.length !== 3) {
                continue;
            }
            const shape = classifyBridgeDots(graph, dots);
            if (shape === undefined) {
                continue;
            }
            if (punct !== shape.ends[0].cell && punct !== shape.ends[1].cell) {
                continue;
            }
            const path = graph.path(shape.ends[0].cell, shape.ends[1].cell);
            if (path === null || path.length < 3) {
                continue;
            }
            const minors = dots.filter((d) => d.role === "minor").map((d) => d.cell).sort();
            return {
                code,
                orient,
                punct,
                cells: [dots.find((d) => d.role === "punct")!.cell, minors[0]!, minors[1]!],
                ends: [shape.ends[0].cell, shape.ends[1].cell],
                middle: shape.middle.cell,
            };
        }
    }
    return undefined;
}
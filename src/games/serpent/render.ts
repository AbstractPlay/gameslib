import type { AnnotationBasic, APRenderRep, MarkerLine, RowCol } from "@abstractplay/renderer/build/schemas/schema";
import type { APMoveResult } from "../../schemas/moveresults.js";
import type { HexTriGraph } from "../../common/graphs/hextri.js";
import type { IRenderOpts } from "../_base.js";
import type { SerpentGroup } from "./types.js";
import {
    SERPENT_HEAD_GLYPH_P1,
    SERPENT_HEAD_GLYPH_P2,
    boardToPolypieces,
    serpentHeadDotGlyph,
} from "./polyomatrix.js";

export interface SerpentRenderUi {
    newHeadDots: string[];
    survivalMarkerLines: string[][];
    side: number;
}

const HEX_CELL_SHAPE = "hexp" as const;

function rowCol(graph: HexTriGraph, cell: string): RowCol {
    const [col, row] = graph.algebraic2coords(cell);
    return { row, col };
}

function appendResultAnnotations(
    graph: HexTriGraph,
    annotations: AnnotationBasic[],
    results: APMoveResult[],
): void {
    const exitCells = new Set<string>();
    for (const r of results) {
        if (r.type === "place" && r.where !== undefined) {
            annotations.push({
                type: "enter",
                shape: HEX_CELL_SHAPE,
                targets: [rowCol(graph, r.where)],
            });
        } else if (r.type === "move" && r.from !== undefined && r.to !== undefined) {
            annotations.push({
                type: "move",
                targets: [rowCol(graph, r.from), rowCol(graph, r.to)],
                arrow: true,
            });
        } else if (r.type === "capture" && r.where !== undefined) {
            for (const c of r.where.split(",")) {
                if (c.length > 0) {
                    exitCells.add(c);
                }
            }
        }
    }
    if (exitCells.size > 0) {
        annotations.push({
            type: "exit",
            shape: HEX_CELL_SHAPE,
            targets: [...exitCells]
                .sort((a, b) => a.localeCompare(b))
                .map(c => rowCol(graph, c)) as [RowCol, ...RowCol[]],
        });
    }
}

export function buildSerpentRender(
    graph: HexTriGraph,
    groups: SerpentGroup[],
    ui: SerpentRenderUi,
    results: APMoveResult[],
    opts: IRenderOpts,
    hasDisplay: (opts: IRenderOpts, uid: string) => boolean,
): APRenderRep {
    const showSurvival = !hasDisplay(opts, "hide-survival-paths");
    const pieces = boardToPolypieces(graph, groups);

    const legend: NonNullable<APRenderRep["legend"]> = {
        [SERPENT_HEAD_GLYPH_P1]: serpentHeadDotGlyph(1),
        [SERPENT_HEAD_GLYPH_P2]: serpentHeadDotGlyph(2),
    };

    const markers: MarkerLine[] = [];
    if (showSurvival) {
        for (const path of ui.survivalMarkerLines) {
            for (let i = 0; i < path.length - 1; i++) {
                const a = path[i]!;
                const b = path[i + 1]!;
                markers.push({
                    type: "line",
                    points: [rowCol(graph, a), rowCol(graph, b)],
                    style: "dashed",
                    width: 2,
                    colour: "_context_strokes",
                });
            }
        }
    }

    const rep: APRenderRep = {
        renderer: "polyomino",
        board: {
            style: "hex-of-hex",
            minWidth: ui.side,
            maxWidth: ui.side * 2 - 1,
            markers: markers.length > 0 ? markers : undefined,
        },
        legend,
        pieces,
    };

    const annotations: AnnotationBasic[] = [];
    if (ui.newHeadDots.length > 0) {
        annotations.push({
            type: "dots",
            targets: ui.newHeadDots.map(c => rowCol(graph, c)) as [RowCol, ...RowCol[]],
        });
    } else {
        appendResultAnnotations(graph, annotations, results);
    }
    if (annotations.length > 0) {
        rep.annotations = annotations;
    }

    return rep;
}
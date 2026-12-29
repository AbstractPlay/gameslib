import type { Glyph, Polypiece } from "@abstractplay/renderer/build/schemas/schema";
import type { HexTriGraph } from "../../common/graphs/hextri.js";
import type { PolymatrixHex } from "../../common/polymatrixHexTypes.js";
import { axialCoordsForCellsFromAnchor } from "../../common/axialToBoardFootprint.js";
import { polymatrixHexOriginCell, translatePolymatrixHexToOrigin } from "../../common/hexPolymatrix.js";
import { punctDotGlyph } from "../punct/pieces.js";
import type { SerpentGroup } from "./types.js";

/** Head marker on length ≥ 2 serpents (larger than Pünct stash dots). */
export const SERPENT_HEAD_DOT_SCALE = 0.72;

export function serpentHeadDotGlyph(player: 1 | 2): Glyph {
    return { ...punctDotGlyph(player), scale: SERPENT_HEAD_DOT_SCALE };
}

/** Board cell aligned with renderer `polymatrixHexOriginCell` after translate. */
function rendererAnchorCell(
    cells: Set<string>,
    provisionalAxial: Map<string, [number, number]>,
    matrix: PolymatrixHex,
): string {
    let minQ = Infinity;
    let minR = Infinity;
    for (const [, [q, r]] of provisionalAxial.entries()) {
        minQ = Math.min(minQ, q);
        minR = Math.min(minR, r);
    }
    const origin = polymatrixHexOriginCell(matrix);
    for (const [cell, [q, r]] of provisionalAxial.entries()) {
        if (q - minQ === origin.q && r - minR === origin.r) {
            return cell;
        }
    }
    const first = cells.values().next().value as string;
    return first;
}

export const SERPENT_HEAD_GLYPH_P1 = "SERPENT_HEAD_P1";
export const SERPENT_HEAD_GLYPH_P2 = "SERPENT_HEAD_P2";

export function headGlyphKey(player: 1 | 2): string {
    return player === 1 ? SERPENT_HEAD_GLYPH_P1 : SERPENT_HEAD_GLYPH_P2;
}

export function groupToPolypiece(graph: HexTriGraph, group: SerpentGroup): Polypiece {
    const tailAxial = axialCoordsForCellsFromAnchor(graph, group.cells, group.tail);
    const probeTriple: PolymatrixHex[number][] = [];
    for (const cell of group.cells) {
        const coords = tailAxial.get(cell);
        if (coords === undefined) {
            continue;
        }
        probeTriple.push([coords[0], coords[1], group.player]);
    }
    const probeMatrix = translatePolymatrixHexToOrigin(probeTriple as PolymatrixHex);
    const boardOrigin = rendererAnchorCell(group.cells, tailAxial, probeMatrix);

    const axial = axialCoordsForCellsFromAnchor(graph, group.cells, boardOrigin);
    const headKey = headGlyphKey(group.player);
    const triples: PolymatrixHex[number][] = [];
    for (const cell of group.cells) {
        const coords = axial.get(cell);
        if (coords === undefined) {
            continue;
        }
        const [q, r] = coords;
        if (group.length >= 2 && cell === group.head) {
            triples.push([q, r, { fill: group.player, glyph: headKey }]);
        } else {
            triples.push([q, r, { fill: group.player }]);
        }
    }
    const matrix = translatePolymatrixHexToOrigin(triples as PolymatrixHex);
    const [col, row] = graph.algebraic2coords(boardOrigin);
    return { row, col, matrix, id: group.id };
}

export function boardToPolypieces(graph: HexTriGraph, groups: SerpentGroup[]): Polypiece[] {
    return groups.map(g => groupToPolypiece(graph, g));
}
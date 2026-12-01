import type {
    APRenderRep,
    Glyph,
    IsometricPieces,
    IsoPiece,
    MarkerFlood,
    RowCol,
} from "@abstractplay/renderer/build/schemas/schema";
import { boardPieceDotsToHexLintels } from "../../common/hexPolyToLintels.js";
import { legalMovePunctTargets } from "./moveLegality.js";
import type { IRenderOpts, StructuredRenderLabel } from "../_base.js";
import type { PunctGame } from "../punct.js";
import { parsePunctMove } from "./notation.js";
import type { PunctGraph } from "./graph.js";
import { PUNCT_CENTER_ZONE_FILL } from "./colours.js";
import { PUNCT_BLOCKED_RENDER } from "./graph.js";
import {
    matrixForRender,
    matrixForStashLegend,
    PIECE_TEMPLATES,
    pieceDots,
    punctDotGlyph,
    punctDotLegendKey,
    stashLegendKey,
} from "./pieces.js";
import type { PieceCode } from "./types.js";
import type { StackDot } from "./types.js";

/** Hex isometric piece height (matches druid.ts). */
const CUBE_HEIGHT = 50;
const HEX_SCALE = 1.1765;
/** Flat overhead: hex-pointy board glyphs slightly larger than the cell. */
const FLAT_BOARD_HEX_SCALE = 1.17;
const SPACER_KEY = "PUNCT_SPACER";
/** Isometric hex-of-hex: heavier strokes so shallow-projection edges stay solid at playground scale. */
const BOARD_STROKE_WEIGHT_ISO = 5;
/** Scroll slice: transparent face fill; edges stay opaque via renderer `isoPiece.opacity`. */
const SHELL_FACE_OPACITY = 0;

type LintelDraw = "solid" | "shell";

function stackMaxLayer(stacks: PunctGame["stacks"]): number {
    return Math.max(
        0,
        ...[...stacks.columns.values()].flatMap((c) => c.map((d) => d.level)),
    );
}

function lintelDrawMode(level: number, sliceCurrent: number | undefined, maxLayer: number): LintelDraw {
    if (sliceCurrent === undefined || sliceCurrent > maxLayer) {
        return "solid";
    }
    if (sliceCurrent <= 0) {
        return "shell";
    }
    if (level < sliceCurrent) {
        return "solid";
    }
    return "shell";
}

function pieceLevels(stacks: PunctGame["stacks"], pieceId: string): number[] {
    const levels: number[] = [];
    for (const col of stacks.columns.values()) {
        for (const d of col) {
            if (d.pieceId === pieceId) {
                levels.push(d.level);
            }
        }
    }
    return levels;
}

function pieceBaseLevel(levels: number[]): number {
    return levels.length > 0 ? Math.min(...levels) : 0;
}

function topDotAtCell(stacks: PunctGame["stacks"], cell: string): StackDot | undefined {
    const col = stacks.columns.get(cell);
    if (col === undefined || col.length === 0) {
        return undefined;
    }
    return col[col.length - 1];
}

function registerLintelLegend(
    legend: NonNullable<APRenderRep["legend"]>,
    key: string,
    lintelName: string,
    owner: 1 | 2,
    level: number,
    punctTop: boolean,
    draw: "solid" | "shell",
): void {
    if (legend[key] !== undefined) {
        return;
    }
    const entry: IsoPiece = {
        piece: lintelName as IsometricPieces,
        colour: owner,
        height: CUBE_HEIGHT * (level + 1),
        scale: HEX_SCALE,
        ...(draw === "shell" ? { opacity: SHELL_FACE_OPACITY } : {}),
    };
    if (punctTop && draw !== "shell") {
        entry.top = [punctDotGlyph(owner)];
    }
    legend[key] = entry;
}

function isoLegendDrawHeight(
    legend: NonNullable<APRenderRep["legend"]>,
    glyphKey: string,
): number {
    if (glyphKey === SPACER_KEY) {
        return CUBE_HEIGHT - 1;
    }
    const entry = legend[glyphKey];
    if (entry !== undefined && typeof entry === "object" && !Array.isArray(entry) && "height" in entry) {
        return (entry as IsoPiece).height ?? CUBE_HEIGHT;
    }
    return 0;
}

function pushPunctMoveArrow(
    out: NonNullable<APRenderRep["annotations"]>,
    graph: PunctGraph,
    from: string,
    to: string,
): void {
    if (from === to) {
        return;
    }
    if (graph.lineBetween(from, to) === undefined) {
        return;
    }
    out.push({
        type: "move",
        targets: [graph.rowCol(from), graph.rowCol(to)] as [RowCol, RowCol],
    });
}

function registerFlatHexLegend(
    legend: NonNullable<APRenderRep["legend"]>,
    key: string,
    owner: 1 | 2,
    punct: boolean,
): void {
    if (legend[key] !== undefined) {
        return;
    }
    const hex: Glyph = { name: "hex-pointy", colour: owner, scale: FLAT_BOARD_HEX_SCALE };
    legend[key] = punct ? [hex, punctDotGlyph(owner)] : hex;
}

const DEFAULT_SELECTED_PIECE_LABEL: StructuredRenderLabel = {
    textKey: "apgames:validation.punct.LABEL_SELECTED",
    actor: { kind: "none" },
};

export function buildPunctRender(
    game: PunctGame,
    opts: IRenderOpts,
    areaLabels?: { selectedPiece: StructuredRenderLabel },
): APRenderRep {
    const flat = game.hasDisplay(opts, "flat");
    const maxLayer = stackMaxLayer(game.stacks);
    const sliceCurrent = flat ? undefined : opts.hideLayer;

    const cells = game.graph.listCells(true) as string[][];
    const stacks = game.stacks;

    const legend: NonNullable<APRenderRep["legend"]> = {
        [SPACER_KEY]: {
            piece: "spaceHex",
            height: CUBE_HEIGHT,
            colour: 1,
            scale: HEX_SCALE,
        },
        [punctDotLegendKey(1)]: punctDotGlyph(1),
        [punctDotLegendKey(2)]: punctDotGlyph(2),
    };

    for (const code of Object.keys(PIECE_TEMPLATES)) {
        const pieceCode = code as PieceCode;
        legend[stashLegendKey(1, pieceCode)] = matrixForStashLegend(pieceCode, 1);
        legend[stashLegendKey(2, pieceCode)] = matrixForStashLegend(pieceCode, 2);
    }

    const cellIndex = new Map<string, { row: number; col: number }>();
    for (let row = 0; row < cells.length; row++) {
        const line = cells[row]!;
        for (let col = 0; col < line.length; col++) {
            const cell = line[col];
            if (cell !== undefined) {
                cellIndex.set(cell, { row, col });
            }
        }
    }

    const pstr: (string | { glyph: string })[][][] = [];
    for (let row = 0; row < cells.length; row++) {
        pstr.push(cells[row]!.map(() => []));
    }

    if (flat) {
        for (let row = 0; row < cells.length; row++) {
            const line = cells[row]!;
            for (let col = 0; col < line.length; col++) {
                const cell = line[col];
                if (cell === undefined || !game.graph.isPlayable(cell)) {
                    continue;
                }
                const top = topDotAtCell(stacks, cell);
                if (top === undefined) {
                    continue;
                }
                if (!game.onBoard.some((p) => p.id === top.pieceId)) {
                    continue;
                }
                const key = `F${top.pieceId}_${cell}`;
                registerFlatHexLegend(legend, key, top.owner, top.role === "punct");
                pstr[row]![col]!.push(key);
            }
        }
    } else {
        for (const piece of game.onBoard) {
            const levels = pieceLevels(stacks, piece.id);
            const dots = pieceDots(
                game.graph,
                piece.code,
                piece.orient,
                piece.punct,
            );
            for (const cellLint of boardPieceDotsToHexLintels(game.graph, dots)) {
                const idx = cellIndex.get(cellLint.cell);
                if (idx === undefined) {
                    continue;
                }
                const col = stacks.columns.get(cellLint.cell);
                const stackDot = col?.find((d) => d.pieceId === piece.id);
                const level = stackDot?.level ?? pieceBaseLevel(levels);
                const draw = lintelDrawMode(level, sliceCurrent, maxLayer);
                const stackIdx =
                    col === undefined ? -1 : col.findIndex((d) => d.pieceId === piece.id);
                const stack: ({ glyph: string } | string)[] = pstr[idx.row]![idx.col]!;
                if (stackDot?.bridgeGap === true && stackIdx >= 0) {
                    const pad = level - stackIdx;
                    for (let p = 0; p < pad; p++) {
                        stack.push({ glyph: SPACER_KEY });
                    }
                }
                const key =
                    draw === "shell"
                        ? `Is${piece.id}_${cellLint.cell}`
                        : `I${piece.id}_${cellLint.cell}`;
                registerLintelLegend(
                    legend,
                    key,
                    cellLint.lintel,
                    piece.owner,
                    level,
                    cellLint.punct,
                    draw,
                );
                stack.push({ glyph: key });
            }
        }
        for (const row of pstr) {
            for (const stack of row) {
                stack.sort((a, b) => {
                    const ka = typeof a === "string" ? a : a.glyph;
                    const kb = typeof b === "string" ? b : b.glyph;
                    const ha = isoLegendDrawHeight(legend, ka);
                    const hb = isoLegendDrawHeight(legend, kb);
                    if (ha !== hb) {
                        return ha - hb;
                    }
                    return ka.localeCompare(kb);
                });
            }
        }
    }

    const centerPoints: RowCol[] = [];
    for (const cell of game.graph.centerZone) {
        centerPoints.push(game.graph.rowCol(cell));
    }
    const markers: MarkerFlood[] = [];
    if (centerPoints.length > 0) {
        markers.push({
            type: "flood",
            colour: PUNCT_CENTER_ZONE_FILL,
            opacity: 1,
            belowGrid: true,
            points: centerPoints as [RowCol, ...RowCol[]],
        });
    }

    const board: APRenderRep["board"] = {
        style: "hex-of-hex",
        minWidth: 9,
        maxWidth: 17,
        ...(flat ? {} : { strokeWeight: BOARD_STROKE_WEIGHT_ISO }),
        blocked: PUNCT_BLOCKED_RENDER as [RowCol, ...RowCol[]],
        markers: markers.length > 0 ? markers : undefined,
        ...(!flat ? { projection: "shallow" as const } : {}),
    };

    const rep: APRenderRep = {
        board,
        legend,
        pieces: pstr as APRenderRep["pieces"],
        ...(!flat ? { renderer: "isometric" as const } : {}),
    };

    const stagingMatrix =
        game.selectedCode !== undefined
            ? matrixForRender(game.selectedCode, game.selectedOrient, game.currplayer)
            : game.selectedMatrix;

    const stashAreaScale = 2;
    rep.areas = [];
    if (stagingMatrix !== undefined) {
        rep.areas.push({
            type: "polyomino",
            label: areaLabels?.selectedPiece ?? DEFAULT_SELECTED_PIECE_LABEL,
            lattice: "hex",
            matrix: stagingMatrix,
        });
    }
    const stashRowWidth = 6;
    const stashAreas: { player: 1 | 2; label: string; stash: PieceCode[] }[] = [
        { player: 1, label: "Player 1 stash", stash: game.stashes[0] },
        { player: 2, label: "Player 2 stash", stash: game.stashes[1] },
    ];
    for (const { player, label, stash } of stashAreas) {
        const stashPieces = stash.map((c) => stashLegendKey(player, c));
        if (stashPieces.length === 0) {
            continue;
        }
        rep.areas.push({
            type: "pieces",
            label,
            width: stashRowWidth,
            scale: stashAreaScale,
            pieces: stashPieces as [string, ...string[]],
        });
    }
    if (!flat) {
        rep.areas.push({
            type: "scrollBar",
            position: "left",
            min: 0,
            max: maxLayer + 1,
            current: sliceCurrent !== undefined ? sliceCurrent : maxLayer + 1,
        });
    }

    const annotations: NonNullable<APRenderRep["annotations"]> = [];

    if (game.phase === "idle" && game.lastmove !== undefined) {
        const last = parsePunctMove(game.lastmove);
        if (last?.kind === "move") {
            pushPunctMoveArrow(annotations, game.graph, last.fromPunct, last.toPunct);
        }
    }

    if (game.phase === "move-select" && game.movePieceId !== undefined) {
        const piece = game.onBoard.find((p) => p.id === game.movePieceId);
        if (piece !== undefined) {
            const fromPunct = game.moveFromPunct ?? piece.punct;
            pushPunctMoveArrow(annotations, game.graph, fromPunct, piece.punct);

            const targets = legalMovePunctTargets(
                game.graph,
                game.stacks,
                piece,
                game.selectedOrient,
                game.currplayer,
                game.moveFromPunct,
            );
            if (targets.length > 0) {
                annotations.push({
                    type: "enter",
                    shape: "circle",
                    targets: targets.map((c) => game.graph.rowCol(c)) as [RowCol, ...RowCol[]],
                });
            }
        }
    }

    if (annotations.length > 0) {
        rep.annotations = annotations;
    }

    return rep;
}
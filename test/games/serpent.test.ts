import { expect } from "chai";
import i18next from "i18next";
import { addResource } from "../../src/i18n-node.js";
import { SerpentGame, type ISerpentState } from "../../src/games/serpent.js";
import { makeGraph } from "../../src/games/serpent/layout.js";
import type { playerid } from "../../src/games/serpent/layout.js";
import { UserFacingError } from "../../src/common/index.js";
import {
    allLegalMoves,
    groupsWithHeadPreference,
    isLegalPlacement,
    legalCommittedNewHeads,
    legalNewHeads,
    onlyPlacedStoneRemoved,
    simulatePlace,
    violatesSuperko,
} from "../../src/games/serpent/moves.js";
import { enumerateGroups, isValidSerpentCells } from "../../src/games/serpent/groups.js";
import { resolveRemovals } from "../../src/games/serpent/resolve.js";
import {
    groupIsAlive,
    shortestHeadPathLength,
    survivalPathMarkersForGroup,
    survivalPathsBetweenEnds,
} from "../../src/games/serpent/survival.js";
import { AXIAL_STEP_TO_DIR } from "../../src/common/axialToBoardFootprint.js";
import type { HexTriGraph } from "../../src/common/graphs/hextri.js";
import { polymatrixHexOriginCell } from "../../src/common/hexPolymatrix.js";
import { groupToPolypiece } from "../../src/games/serpent/polyomatrix.js";
import type { PolymatrixHex } from "../../src/common/polymatrixHexTypes.js";
import { SERPENT_GRAPH, serpentBoard, TWO_EGG_BRIDGE } from "../fixtures/serpent.js";

function boardCellAtAxialOffset(
    graph: HexTriGraph,
    anchorCell: string,
    dq: number,
    dr: number,
): string | undefined {
    const [pc, pr] = graph.algebraic2coords(anchorCell);
    type Node = { aq: number; ar: number; col: number; row: number };
    const key = (aq: number, ar: number) => `${aq},${ar}`;
    const queue: Node[] = [{ aq: 0, ar: 0, col: pc, row: pr }];
    const seen = new Set([key(0, 0)]);
    while (queue.length > 0) {
        const cur = queue.shift()!;
        if (cur.aq === dq && cur.ar === dr) {
            return graph.coords2algebraic(cur.col, cur.row);
        }
        for (const step of AXIAL_STEP_TO_DIR) {
            const sk = key(cur.aq + step.dq, cur.ar + step.dr);
            if (seen.has(sk)) {
                continue;
            }
            const moved = graph.move(cur.col, cur.row, step.dir);
            if (moved === undefined) {
                continue;
            }
            seen.add(sk);
            queue.push({
                aq: cur.aq + step.dq,
                ar: cur.ar + step.dr,
                col: moved[0],
                row: moved[1],
            });
        }
    }
    return undefined;
}

function boardCellsCoveredByPolypiece(
    graph: HexTriGraph,
    piece: { col: number; row: number; matrix: PolymatrixHex },
): Set<string> {
    const anchor = graph.coords2algebraic(piece.col, piece.row);
    const origin = polymatrixHexOriginCell(piece.matrix);
    const out = new Set<string>();
    for (const [q, r] of piece.matrix) {
        const cell = boardCellAtAxialOffset(graph, anchor, q - origin.q, r - origin.r);
        if (cell !== undefined) {
            out.add(cell);
        }
    }
    return out;
}

function gameFrom(
    board: Map<string, playerid>,
    currplayer: playerid,
    overrides: Partial<{
        canPlace: [boolean, boolean];
        splitSeat: [boolean, boolean];
    }> = {},
    variants: string[] = [],
): SerpentGame {
    const state: ISerpentState = {
        game: "serpent",
        numplayers: 2,
        variants,
        gameover: false,
        winner: [],
        stack: [
            {
                _version: SerpentGame.gameinfo.version,
                _results: [],
                _timestamp: new Date(),
                currplayer,
                board,
                canPlace: overrides.canPlace ?? [true, true],
                splitSeat: overrides.splitSeat ?? [false, false],
            },
        ],
    };
    return new SerpentGame(state);
}

describe("Serpent", () => {
    before(() => {
        addResource("en");
    });

    it("exposes automove for single-option serpent slides", () => {
        expect(SerpentGame.gameinfo.flags).to.include("automove");
    });

    it("starts with legal placements and no stones", () => {
        const g = new SerpentGame(undefined, []);
        expect(g.board.size).to.equal(0);
        expect(g.currplayer).to.equal(1);
        expect(g.moves().length).to.be.greaterThan(0);
        expect(g.moves().every(m => !m.includes("-"))).to.equal(true);
    });

    it("randomMove returns a wire in moves()", () => {
        const board = serpentBoard([
            ["d3", 1],
            ["f4", 1],
            ["d5", 2],
            ["e9", 2],
        ]);
        const g = gameFrom(board, 1, { splitSeat: [true, false] });
        const mv = g.randomMove();
        expect(g.moves()).to.include(mv);
        expect(g.validateMove(mv).valid).to.equal(true);
    });

    it("does not end after the opening placement while the opponent has never played", () => {
        const g = new SerpentGame(undefined, []);
        const place = g.moves()[0]!;
        g.move(place);
        expect(g.gameover).to.equal(false);
        expect(g.winner).to.deep.equal([]);
        expect(g.currplayer).to.equal(2);
    });

    it("rejects placement adjacent to own stone", () => {
        const board = serpentBoard([["e5", 1]]);
        const g = gameFrom(board, 1);
        const adjacent = g.graph.neighbours("e5").find(c => !g.board.has(c));
        expect(adjacent).to.not.equal(undefined);
        expect(isLegalPlacement(g.board, g.graph, 1, adjacent!)).to.equal(false);
    });

    it("partial destination dots match committed slides in moves()", () => {
        const board = serpentBoard([
            ["d3", 1],
            ["f4", 1],
            ["d5", 2],
            ["e9", 2],
        ]);
        const g = gameFrom(board, 1, { splitSeat: [true, false] });
        const stackBoards = g.stack.map(s => ({ board: s.board, currplayer: s.currplayer }));
        const committed = legalCommittedNewHeads(g.board, g.graph, 1, "f4", g.splitSeat, stackBoards);
        expect(committed).to.include("e4");
        expect(g.moves()).to.include("f4-e4");
        g.validateMove("f4-");
        const dotCells = (
            (g.render().annotations ?? []).find(a => a.type === "dots") as
                | { targets: { row: number; col: number }[] }
                | undefined
        )?.targets.map(t => SERPENT_GRAPH.coords2algebraic(t.col, t.row));
        expect(dotCells).to.include("e4");
    });

    it("partial dots list only committed new heads", () => {
        const board = serpentBoard([
            ["c4", 1],
            ["d4", 1],
        ]);
        const g = gameFrom(board, 1, { splitSeat: [false, false] });
        const tail = groupsWithHeadPreference(g.board, g.graph, 1, g.splitSeat)[0]!.tail;
        const stackBoards = g.stack.map(s => ({ board: s.board, currplayer: s.currplayer }));
        const committed = legalCommittedNewHeads(g.board, g.graph, 1, tail, g.splitSeat, stackBoards);
        expect(committed.length).to.be.greaterThan(0);
        g.validateMove(`${tail}-`);
        const dots = (g.render().annotations ?? []).find(a => a.type === "dots");
        const dotCells = (dots as { targets: { row: number; col: number }[] }).targets
            .map(t => SERPENT_GRAPH.coords2algebraic(t.col, t.row))
            .sort((a, b) => a.localeCompare(b));
        expect(dotCells).to.deep.equal([...committed].sort((a, b) => a.localeCompare(b)));
    });

    it("validateMove rejects tail- when the serpent has no legal slide", () => {
        const g = gameFrom(serpentBoard([["d3", 1], ["e9", 2]]), 1, { splitSeat: [false, false] });
        const v = g.validateMove("d3-");
        expect(v.valid).to.equal(false);
        expect(v.complete).to.equal(undefined);
        expect(v.message).to.equal(i18next.t("apgames:validation.serpent.NO_DESTINATIONS"));
    });

    it("handleClick keeps partial annotations after an illegal destination click", () => {
        const board = serpentBoard([
            ["g5", 2],
            ["f5", 2],
            ["e5", 2],
            ["d5", 2],
            ["b5", 2],
            ["b6", 2],
            ["i3", 2],
        ]);
        const g = gameFrom(board, 2, { splitSeat: [true, true] });
        const tail = groupsWithHeadPreference(g.board, g.graph, 2, g.splitSeat).find((x) => x.cells.has("g5"))!.tail;
        g.validateMove(`${tail}-`);
        const dotsBefore = (g.render().annotations ?? []).filter((a) => a.type === "dots");
        expect(dotsBefore.length).to.be.greaterThan(0);
        const [cx, cy] = SERPENT_GRAPH.algebraic2coords("c4");
        const click = g.handleClick(`${tail}-`, cy, cx);
        expect(click.valid).to.equal(false);
        expect(click.move).to.equal(`${tail}-`);
        expect(click.canrender).to.equal(true);
        expect(click.complete).to.equal(-1);
        const dotsAfter = (g.render().annotations ?? []).filter((a) => a.type === "dots");
        expect(dotsAfter.length).to.equal(dotsBefore.length);
    });

    it("handleClick does not retain tail- when the serpent cannot move", () => {
        const g = gameFrom(serpentBoard([["d3", 1], ["e9", 2]]), 1, { splitSeat: [false, false] });
        const [x, y] = SERPENT_GRAPH.algebraic2coords("d3");
        const click = g.handleClick("", y, x);
        expect(click.valid).to.equal(false);
        expect(click.move).to.equal("");
        expect(click.message).to.equal(i18next.t("apgames:validation.serpent.NO_DESTINATIONS"));
    });

    it("validateMove uses complete -1 for tail- partial", () => {
        const graph = SERPENT_GRAPH;
        const board = serpentBoard([
            ["c4", 1],
            ["d4", 1],
        ]);
        const g = gameFrom(board, 1, { splitSeat: [false, false] });
        const groups = groupsWithHeadPreference(board, graph, 1, g.splitSeat);
        const tail = groups[0]!.tail;
        const v = g.validateMove(`${tail}-`);
        expect(v.valid).to.equal(true);
        expect(v.complete).to.equal(-1);
    });

    it("canonical slide completes with complete 1", () => {
        const board = serpentBoard([
            ["c4", 1],
            ["d4", 1],
        ]);
        const g = gameFrom(board, 1);
        const tail = groupsWithHeadPreference(g.board, g.graph, 1, g.splitSeat)[0]!.tail;
        const stackBoards = g.stack.map(s => ({ board: s.board, currplayer: s.currplayer }));
        const dests = legalCommittedNewHeads(g.board, g.graph, 1, tail, g.splitSeat, stackBoards);
        expect(dests.length).to.be.greaterThan(0);
        const wire = `${tail}-${dests[0]!}`;
        const v = g.validateMove(wire);
        expect(v.valid).to.equal(true);
        expect(v.complete).to.equal(1);
    });

    it("rejects slide teleports that committed validation used to allow without listing in moves()", () => {
        const g = gameFrom(serpentBoard([["b1", 2], ["d3", 2]]), 2, { splitSeat: [false, true] }, ["hex-6"]);
        const legal = g.moves();
        const eggSlides = legal.filter(wire => wire.startsWith("b1-"));
        expect(eggSlides.length).to.be.greaterThan(0);
        expect(legal).to.not.include("b1-h9");
        expect(g.validateMove("b1-h9").valid).to.equal(false);
        expect(() => g.move("b1-h9")).to.throw(UserFacingError);
    });

    it("partial selection shows destination dots only, not enter highlights", () => {
        const board = serpentBoard([
            ["c4", 1],
            ["d4", 1],
        ]);
        const g = gameFrom(board, 1, { splitSeat: [false, false] });
        const tail = groupsWithHeadPreference(g.board, g.graph, 1, g.splitSeat)[0]!.tail;
        g.validateMove(`${tail}-`);
        const annotations = g.render().annotations ?? [];
        expect(annotations.some((a) => a.type === "dots")).to.equal(true);
        expect(annotations.some((a) => a.type === "enter")).to.equal(false);
    });

    it("render uses hexp enter for placement results", () => {
        const g = new SerpentGame(undefined, []);
        const place = g.moves()[0]!;
        g.move(place);
        const enter = (g.render().annotations ?? []).find((a) => a.type === "enter");
        expect(enter).to.not.equal(undefined);
        expect((enter as { shape?: string }).shape).to.equal("hexp");
    });

    it("render uses polyomino renderer with head glyph on length-2 serpent", () => {
        const board = serpentBoard([
            ["c4", 1],
            ["d4", 1],
        ]);
        const g = gameFrom(board, 1);
        const rep = g.render();
        expect(rep.renderer).to.equal("polyomino");
        const pieces = rep.pieces as { matrix: unknown[] }[];
        expect(pieces.length).to.equal(1);
        const matrix = pieces[0]!.matrix as [number, number, unknown][];
        const withGlyph = matrix.some(row => typeof row[2] === "object" && row[2] !== null && "glyph" in (row[2] as object));
        expect(withGlyph).to.equal(true);
    });

    it("egg render has no head glyph", () => {
        const board = serpentBoard([["e5", 1]]);
        const g = gameFrom(board, 1);
        const rep = g.render();
        const pieces = rep.pieces as { matrix: unknown[] }[];
        const matrix = pieces[0]!.matrix as [number, number, unknown][];
        const withGlyph = matrix.some(row => typeof row[2] === "object" && row[2] !== null && "glyph" in (row[2] as object));
        expect(withGlyph).to.equal(false);
    });

    it("shortestHeadPathLength uses the whole group, not head/tail endpoints only", () => {
        const board = serpentBoard([
            ["g5", 2],
            ["f5", 2],
            ["e6", 2],
            ["d5", 2],
            ["g3", 2],
            ["b6", 2],
            ["e8", 2],
        ]);
        const graph = makeGraph(5);
        const cells = new Set(["d5", "e6", "f5", "g5"]);
        expect(shortestHeadPathLength(board, graph, 2, true, cells, "g5")).to.equal(2);
        expect(shortestHeadPathLength(board, graph, 2, true, new Set(["d5", "g5"]), "g5")).to.equal(Infinity);
    });

    it("split slide must shorten survival distance measured from the new head", () => {
        const board = serpentBoard([
            ["g5", 2],
            ["f5", 2],
            ["e5", 2],
            ["d5", 2],
            ["b5", 2],
            ["b6", 2],
            ["i3", 2],
        ]);
        const graph = makeGraph(5);
        const split: [boolean, boolean] = [true, true];
        const stack = [{ board, currplayer: 2 as const }];
        const dests = legalCommittedNewHeads(board, graph, 2, "g5", split, stack);
        expect(dests).to.include("c5");
        expect(dests).to.not.include("c4");
    });

    it("g5 cannot reach g3 in one empty cell on the merged chain (g4 would fork g5)", () => {
        const board = serpentBoard([
            ["g5", 2],
            ["f5", 2],
            ["e6", 2],
            ["d5", 2],
            ["g3", 2],
            ["h4", 1],
        ]);
        const graph = makeGraph(5);
        const paths = survivalPathsBetweenEnds(board, graph, 2, "g5", "g3", 8);
        const oneEmpty = paths.filter(p => p.length - 2 === 1);
        expect(oneEmpty).to.deep.equal([]);
    });

    it("merged length-3 group polypiece covers the same board cells", () => {
        const board = serpentBoard([
            ["g5", 2],
            ["f5", 2],
            ["e6", 2],
        ]);
        const graph = makeGraph(5);
        const group = groupsWithHeadPreference(board, graph, 2, [true, true]).find(g => g.length === 3)!;
        const piece = groupToPolypiece(graph, group);
        const covered = boardCellsCoveredByPolypiece(graph, piece);
        expect([...covered].sort()).to.deep.equal([...group.cells].sort());
    });

    it("hide-survival-paths display omits line markers", () => {
        const board = serpentBoard([
            ["d4", 1],
            ["f4", 1],
        ]);
        const g = gameFrom(board, 1, { splitSeat: [false, false] });
        const paths = survivalPathMarkersForGroup(g.board, g.graph, 1, "d4", new Set(["d4"]));
        expect(paths.length).to.be.greaterThan(0);
        g.validateMove("d4-");
        const withPaths = g.render();
        const markers = (withPaths.board as { markers?: unknown[] }).markers ?? [];
        expect(markers.some(m => typeof m === "object" && m !== null && (m as { type: string }).type === "line")).to.equal(
            true,
        );
        const hidden = g.render({ altDisplay: "hide-survival-paths" });
        const markers2 = (hidden.board as { markers?: unknown[] }).markers ?? [];
        expect(markers2.filter(m => typeof m === "object" && m !== null && (m as { type: string }).type === "line").length).to.equal(0);
    });

    it("invalid fork fails serpent shape check", () => {
        const graph = makeGraph(5);
        const cells = new Set(["c4", "d4", "d5", "e4"]);
        expect(isValidSerpentCells(graph, cells)).to.equal(false);
    });

    it("dead groups are removed after resolve (enemy then friendly lists)", () => {
        const board = serpentBoard([
            ["e5", 2],
            ["g5", 1],
        ]);
        const { removedEnemy, removedFriendly, board: after } = resolveRemovals(
            board,
            SERPENT_GRAPH,
            1,
            [true, true],
        );
        expect(removedEnemy).to.deep.equal(["e5"]);
        expect(removedFriendly).to.deep.equal(["g5"]);
        expect(after.size).to.equal(0);
    });

    it("isolated split egg is dead without another friendly group", () => {
        const board = serpentBoard([["e5", 1]]);
        const group = groupsWithHeadPreference(board, SERPENT_GRAPH, 1, [true, false])[0]!;
        expect(groupIsAlive(board, SERPENT_GRAPH, 1, true, group)).to.equal(false);
    });

    it("egg slides one step along a survival path when unsplit", () => {
        const g = gameFrom(new Map(TWO_EGG_BRIDGE), 1, { splitSeat: [false, false] });
        const dests = legalNewHeads(g.board, g.graph, 1, "d4");
        expect(dests).to.include("e4");
        g.move("d4-e4");
        expect(g.board.has("d4")).to.equal(false);
        expect(g.board.get("e4")).to.equal(1);
    });

    it("handleClick autocompletes when a merged serpent has only one legal slide", () => {
        const board = serpentBoard([
            ["g5", 2],
            ["f5", 2],
            ["e5", 2],
            ["d5", 2],
            ["b5", 2],
            ["b6", 2],
            ["i3", 2],
        ]);
        const g = gameFrom(board, 2, { splitSeat: [true, true] });
        expect(g.moves().filter(w => w.startsWith("g5-"))).to.deep.equal(["g5-c5"]);
        const v = g.validateMove("g5-");
        expect(v.autocomplete).to.equal("g5-c5");
        const [cx, cy] = SERPENT_GRAPH.algebraic2coords("g5");
        const click = g.handleClick("", cy, cx);
        expect(click.valid).to.equal(true);
        expect(click.complete).to.equal(1);
        expect(click.move).to.equal("g5-c5");
    });

    it("handleClick keeps partial selection when the serpent has multiple legal slides", () => {
        const board = serpentBoard([
            ["c4", 1],
            ["d4", 1],
        ]);
        const g = gameFrom(board, 1, { splitSeat: [false, false] });
        const tail = groupsWithHeadPreference(g.board, g.graph, 1, g.splitSeat)[0]!.tail;
        expect(g.moves().filter(w => w.startsWith(`${tail}-`)).length).to.be.greaterThan(1);
        const [cx, cy] = SERPENT_GRAPH.algebraic2coords(tail);
        const click = g.handleClick("", cy, cx);
        expect(click.valid).to.equal(true);
        expect(click.complete).to.equal(-1);
        expect(click.move).to.equal(`${tail}-`);
    });

    it("rejects suicide placement when only the new stone would be removed", () => {
        const board = serpentBoard([
            ["e5", 1],
            ["f5", 2],
        ]);
        const legal = allLegalMoves(board, SERPENT_GRAPH, 2, [true, true], [true, false], []);
        const lonePlace = SERPENT_GRAPH.listCells().find(
            c =>
                !board.has(c as string) &&
                !legal.includes(c as string) &&
                isLegalPlacement(board, SERPENT_GRAPH, 2, c as string),
        );
        expect(lonePlace).to.equal(undefined);
    });

    it("onlyPlacedStoneRemoved detects suicide when the new cell was never on the board before", () => {
        const before = serpentBoard([
            ["e5", 1],
            ["g5", 2],
        ]);
        const after = serpentBoard([
            ["e5", 1],
            ["g5", 2],
        ]);
        expect(onlyPlacedStoneRemoved(before, after, "f1")).to.equal(true);
        expect(onlyPlacedStoneRemoved(before, after, "e5")).to.equal(false);
    });

    it("rejects suicide placement when split and the new egg dies alone", () => {
        const g = gameFrom(new Map(), 1, { splitSeat: [true, true] });
        expect(
            onlyPlacedStoneRemoved(
                g.board,
                simulatePlace(g.board, g.graph, 1, "e5", g.splitSeat).board,
                "e5",
            ),
        ).to.equal(true);
        expect(g.validateMove("e5").valid).to.equal(false);
        expect(g.moves()).to.not.include("e5");
        expect(() => g.move("e5")).to.throw(UserFacingError);
    });

    it("rejects superko repeat of own prior board", () => {
        const board = serpentBoard([["e5", 1], ["g5", 2]]);
        const stack = [{ board: new Map(board), currplayer: 2 as const }];
        expect(violatesSuperko(new Map(board), 1, stack)).to.equal(true);
    });

    it("ends when last opposing stone is removed", () => {
        const board = serpentBoard([["e5", 2]]);
        const g = gameFrom(board, 1, { splitSeat: [false, true] });
        g.move("g5");
        expect(g.gameover).to.equal(true);
        expect(g.winner).to.deep.equal([1]);
    });

    it("handleClick switches partial move to a different serpent", () => {
        const board = serpentBoard([
            ["c4", 1],
            ["d4", 1],
            ["g4", 1],
        ]);
        const g = gameFrom(board, 1, { splitSeat: [false, false] });
        const [cx, cy] = SERPENT_GRAPH.algebraic2coords("c4");
        const [gx, gy] = SERPENT_GRAPH.algebraic2coords("g4");
        g.handleClick("c4-", cy, cx);
        const switched = g.handleClick("c4-", gy, gx);
        expect(switched.valid).to.equal(true);
        expect(switched.complete).to.equal(-1);
        expect(switched.move).to.equal("g4-");
    });

    it("egg step onto a bridge merges and is legal when split", () => {
        const board = serpentBoard([
            ["h6", 2],
            ["g5", 2],
            ["d1", 1],
            ["h4", 1],
        ]);
        const g = gameFrom(board, 2, { splitSeat: [true, true] });
        expect(g.moves()).to.include("h6-h5");
    });

    it("survival markers only reach endpoints at the shortest path length", () => {
        const board = serpentBoard([
            ["h5", 1],
            ["h6", 2],
            ["d1", 1],
            ["b6", 2],
            ["f4", 1],
            ["b1", 2],
            ["e9", 1],
            ["g1", 2],
            ["b5", 1],
            ["e6", 2],
            ["i1", 1],
            ["c4", 2],
            ["c2", 1],
            ["h4", 2],
            ["d4", 1],
            ["e3", 2],
            ["d6", 1],
        ]);
        const paths = survivalPathMarkersForGroup(board, SERPENT_GRAPH, 2, "h4", new Set(["h4"]));
        const endpoints = new Set(paths.map(p => p[p.length - 1]!));
        expect(endpoints.has("h6")).to.equal(true);
        expect(endpoints.has("e6")).to.equal(true);
        expect(endpoints.has("g1")).to.equal(false);
        expect(endpoints.has("e3")).to.equal(false);
        for (const p of paths) {
            expect(p.length - 2).to.equal(paths[0]!.length - 2);
        }
    });

    it("partial render draws a line marker per tied shortest survival path", () => {
        const board = new Map(TWO_EGG_BRIDGE);
        const paths = survivalPathMarkersForGroup(board, SERPENT_GRAPH, 1, "d4", new Set(["d4"]));
        expect(paths.length).to.equal(2);
        const g = gameFrom(board, 1, { splitSeat: [false, false] });
        g.validateMove("d4-");
        const rep = g.render();
        const lines =
            ((rep.board as { markers?: { type: string }[] }).markers ?? []).filter(m => m.type === "line");
        expect(lines.length).to.be.greaterThan(1);
    });

    it("partial d6- draws survival lines when head preference differs from default orientation", () => {
        const board = serpentBoard([
            ["b2", 1],
            ["d6", 2],
            ["e2", 2],
            ["c3", 1],
            ["f8", 2],
            ["f7", 1],
            ["b6", 2],
            ["c1", 1],
            ["e7", 1],
            ["d4", 1],
            ["a3", 2],
            ["i2", 1],
            ["e4", 1],
            ["c5", 2],
            ["g5", 2],
            ["f5", 2],
            ["f4", 2],
            ["f3", 2],
            ["e3", 2],
            ["g3", 1],
            ["h1", 2],
            ["g6", 1],
        ]);
        const g = gameFrom(board, 2, { splitSeat: [true, true] });
        const groups = groupsWithHeadPreference(g.board, g.graph, 2, g.splitSeat);
        const d6 = groups.find(grp => grp.tail === "d6")!;
        const naive = enumerateGroups(g.board, g.graph, 2).find(grp => grp.cells.has("d6"))!;
        expect(d6.head).to.not.equal(naive.head);
        g.validateMove("d6-");
        const lines =
            ((g.render().board as { markers?: { type: string }[] }).markers ?? []).filter(m => m.type === "line");
        expect(lines.length).to.be.greaterThan(0);
    });

    it("partial survival lines for player 2 match head preference on the selected group", () => {
        const board = serpentBoard([
            ["d4", 2],
            ["f4", 2],
        ]);
        const g = gameFrom(board, 2, { splitSeat: [false, false] });
        g.validateMove("d4-");
        const rep = g.render();
        const lines =
            ((rep.board as { markers?: { type: string }[] }).markers ?? []).filter(m => m.type === "line");
        expect(lines.length).to.be.greaterThan(0);
    });

    it("capture revokes placement right for the capturer only", () => {
        const board = serpentBoard([["e5", 2]]);
        const g = gameFrom(board, 1, { splitSeat: [false, true], canPlace: [true, true] });
        g.move("g5");
        expect(g.canPlace[0]).to.equal(false);
        expect(g.canPlace[1]).to.equal(true);
    });

    it("validateMove explains placement is forbidden after capture", () => {
        const board = serpentBoard([
            ["e5", 1],
            ["g5", 2],
            ["a1", 2],
        ]);
        const g = gameFrom(board, 1, { splitSeat: [false, false], canPlace: [false, true] });
        const v = g.validateMove("c1");
        expect(v.valid).to.equal(false);
        expect(v.message).to.equal(
            i18next.t("apgames:validation.serpent.NO_PLACE_AFTER_CAPTURE"),
        );
    });
});
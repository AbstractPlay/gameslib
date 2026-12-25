import { expect } from "chai";
import { PunctGraph } from "../../src/games/punct/graph.js";
import { PunctGame, type IPunctState } from "../../src/games/punct.js";
import {
    formatFromPiece,
    formatMoveSelectPartial,
    formatMoveSelectPending,
    formatStagingMove,
    parseMoveSelectPartial,
    parsePunctMove,
    parseStagingMove,
} from "../../src/games/punct/notation.js";
import {
    legalBoardMoveOrients,
    legalMovePunctTargets,
    orientFromCells,
    planStackPlacement,
    vacatedStackOptions,
} from "../../src/games/punct/moveLegality.js";
import { punctArG13InvalidBridgeGame } from "../fixtures/punct/ar-g13-bridge.js";
import { punctArG13OpenE11Game } from "../fixtures/punct/ar-g13-open-e11.js";
import { arG4M6RotateFixture } from "../fixtures/punct/ar-g4-m6-rotate.js";
import { arM6G10Fixture } from "../fixtures/punct/ar-m6-g10.js";
import { tE5M9Fixture } from "../fixtures/punct/t-e5-m9.js";
import { punctTf11SlideGame } from "../fixtures/punct/t-f11-slide.js";
import { punctBridgeL11State } from "../fixtures/punct-bridge-l11.js";
import { punctBridgeMinimalGame } from "../fixtures/punct-bridge-minimal.js";
import { buildPunctRender } from "../../src/games/punct/render.js";
import {
    countPolymatrixHexCells,
    normalizeAxialShapeKey,
} from "../../src/common/hexPolymatrix.js";
import {
    distinctOrients,
    initialStash,
    matrixForRender,
    matrixForStashLegend,
    normalizeOrient,
    parseStashLegendKey,
    canBridge,
    pieceDots,
    rotatedAxialTemplate,
    stepOrient,
} from "../../src/games/punct/pieces.js";
import { StackModel } from "../../src/games/punct/stacks.js";
import type { PlacedPiece, StackDot } from "../../src/games/punct/types.js";
import { punctFromColumns } from "../fixtures/punct/state.js";
import {
    findBridgeStackTriple,
    findOrientedTriple,
    type OrientedTriple,
} from "../fixtures/punct/scenarios.js";

describe("PÜNCT graph", () => {
    it("blocks corners and has 19-cell center zone", () => {
        const g = new PunctGraph();
        expect(g.blocked.size).to.equal(6);
        expect(g.centerZone.size).to.equal(19);
        expect(g.isPlayable("a1")).to.equal(false);
    });

    it("traces straight lines through playable cells", () => {
        const g = new PunctGraph();
        const center = g.coords2algebraic(8, g.midrow);
        const line = g.traceLine(center, "E");
        expect(line.length).to.be.greaterThan(5);
        expect(line[0]).to.equal(center);
    });

    it("numbers hex columns left-to-right without reverse-numbers", () => {
        const g = new PunctGraph();
        expect(g.reverseNumbers).to.equal(false);
        const cells = g.listCells(true) as string[][];
        const eRow = cells.find((row) => row.some((c) => c.startsWith("e")));
        expect(eRow).to.not.equal(undefined);
        expect(eRow![0]).to.equal("e1");
        expect(eRow![eRow!.length - 1]).to.equal(`e${eRow!.length}`);
    });
});

describe("PÜNCT stash templates", () => {
    it("deals the standard 18-piece inventory per player", () => {
        const stash = initialStash();
        const n = (c: string) => stash.filter((x) => x === c).length;
        expect(stash).to.have.length(18);
        expect(n("T")).to.equal(6);
        expect(n("SC")).to.equal(2);
        expect(n("SE")).to.equal(4);
        expect(n("AM")).to.equal(2);
        expect(n("AR")).to.equal(2);
        expect(n("AL")).to.equal(2);
    });

    it("gives each angular type a distinct axial shape at orient 0", () => {
        const key = (code: "AM" | "AR" | "AL") => normalizeAxialShapeKey(rotatedAxialTemplate(code, 0));
        expect(key("AM")).to.not.equal(key("AR"));
        expect(key("AM")).to.not.equal(key("AL"));
        expect(key("AR")).to.not.equal(key("AL"));
    });

    it("uses canonical orient-0 axial coordinates for every piece type", () => {
        const roles = (code: Parameters<typeof rotatedAxialTemplate>[0]) =>
            rotatedAxialTemplate(code, 0)
                .map(([q, r, d]) => {
                    const role =
                        typeof d === "object" && d !== null && "glyph" in d && d.glyph !== undefined
                            ? ("punct" as const)
                            : ("minor" as const);
                    return [q, r, role] as const;
                })
                .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
        expect(roles("T")).to.deep.equal([
            [-1, 1, "minor"],
            [0, 0, "punct"],
            [0, 1, "minor"],
        ]);
        expect(roles("SC")).to.deep.equal([
            [0, 0, "minor"],
            [1, 0, "punct"],
            [2, 0, "minor"],
        ]);
        expect(roles("SE")).to.deep.equal([
            [0, 0, "minor"],
            [1, 0, "minor"],
            [2, 0, "punct"],
        ]);
        expect(roles("AM")).to.deep.equal([
            [-1, 0, "minor"],
            [0, 0, "punct"],
            [1, -1, "minor"],
        ]);
        expect(roles("AR")).to.deep.equal([
            [-1, 0, "minor"],
            [0, 0, "minor"],
            [1, -1, "punct"],
        ]);
        expect(roles("AL")).to.deep.equal([
            [-1, 0, "punct"],
            [0, 0, "minor"],
            [1, -1, "minor"],
        ]);
    });

    it("omits stash pieces area when that player's stash is empty", () => {
        const game = new PunctGame(undefined, ["basic"]);
        game.stashes[0] = [];
        const areas = buildPunctRender(game, {
            view: "player",
            overview: false,
            display: [],
            userDisplay: [],
        }).areas;
        expect(areas?.some((a) => a.type === "pieces" && a.label === "Player 1 stash")).to.equal(false);
        expect(areas?.some((a) => a.type === "pieces" && a.label === "Player 2 stash")).to.equal(true);
    });

    it("stash hand bar lists 18 typed legend slots in standard counts", () => {
        const game = new PunctGame(undefined, ["basic"]);
        const stashArea = buildPunctRender(game, {
            view: "player",
            overview: false,
            display: [],
            userDisplay: [],
        }).areas?.find((a) => a.type === "pieces" && a.label === "Player 1 stash");
        expect(stashArea?.type).to.equal("pieces");
        if (stashArea?.type !== "pieces") {
            return;
        }
        expect(stashArea.width).to.equal(6);
        const codes = stashArea.pieces.map((k) => parseStashLegendKey(k)?.code);
        const n = (c: string) => codes.filter((x) => x === c).length;
        expect(codes).to.have.length(18);
        expect(n("T")).to.equal(6);
        expect(n("SC")).to.equal(2);
        expect(n("SE")).to.equal(4);
        expect(n("AM")).to.equal(2);
        expect(n("AR")).to.equal(2);
        expect(n("AL")).to.equal(2);
    });

    it("stash SC and SE legends use distinct display shapes", () => {
        expect(normalizeAxialShapeKey(matrixForStashLegend("SC", 1))).to.not.equal(
            normalizeAxialShapeKey(matrixForStashLegend("SE", 1)),
        );
    });
});

describe("PÜNCT notation", () => {
    const graph = new PunctGraph();

    it("parses staging partial moves", () => {
        expect(parseStagingMove("SC/3")).to.deep.equal({ code: "SC", orient: 3 });
        expect(formatStagingMove("SE", 5)).to.equal("SE/5");
        expect(parseStagingMove("T@a1/b2/c3")).to.equal(undefined);
    });

    it("round-trips a placement", () => {
        const cell = graph.coords2algebraic(3, graph.midrow + 2);
        const dots = pieceDots(graph, "T", 0, cell);
        expect(dots).to.have.length(3);
        const m = formatFromPiece(graph, "T", 0, cell);
        const p = parsePunctMove(m);
        expect(p?.kind).to.equal("place");
        expect(p && p.kind === "place" ? p.code : "").to.equal("T");
    });

    it("parses board-piece partial moves", () => {
        const board: PlacedPiece[] = [
            { id: "p7", code: "AL", owner: 1, punct: "h14", orient: 0 },
            { id: "p2", code: "T", owner: 1, punct: "d5", orient: 0 },
        ];
        expect(parseMoveSelectPartial("p7-")).to.deep.equal({ id: "p7" });
        expect(parseMoveSelectPartial("p7/3")).to.deep.equal({ id: "p7", orient: 3 });
        expect(parseMoveSelectPartial("AL@h14>", board)).to.deep.equal({ id: "p7" });
        expect(parseMoveSelectPartial("T@d5/3", board)).to.deep.equal({ id: "p2", orient: 3 });
        expect(formatMoveSelectPending(board[1]!)).to.equal("T@d5>");
        expect(formatMoveSelectPartial(board[1]!, 1)).to.equal("T@d5/1");
    });

    it("validateMove treats stash staging as in-progress (complete -1)", () => {
        const game = new PunctGame(undefined, ["basic"]);
        const v = game.validateMove("T/0");
        expect(v.valid).to.equal(true);
        expect(v.complete).to.equal(-1);
        expect(v.canrender).to.equal(true);
    });

    it("validateMove treats empty input as in-progress", () => {
        const game = new PunctGame(undefined, ["basic"]);
        const v = game.validateMove("");
        expect(v.valid).to.equal(true);
        expect(v.complete).to.equal(-1);
        expect(v.canrender).to.equal(true);
    });
});

describe("PÜNCT board move staging", () => {
    it("shows algebraic partial when a board piece is selected by punct click", () => {
        const game = new PunctGame(punctBridgeL11State);
        const cell = "h14";
        const cells = game.graph.listCells(true) as string[][];
        let row = -1;
        let col = -1;
        for (let r = 0; r < cells.length; r++) {
            for (let c = 0; c < cells[r]!.length; c++) {
                if (cells[r]![c] === cell) {
                    row = r;
                    col = c;
                    break;
                }
            }
        }
        const r = game.handleClick("", row, col);
        expect(r.move).to.equal("AL@h14>");
        expect(r.valid).to.equal(true);
    });

    it("rotates a selected board piece without stash staging", () => {
        const game = new PunctGame(undefined, ["basic"]);
        const punct = game.graph.coords2algebraic(5, game.graph.midrow + 3);
        game.move(formatFromPiece(game.graph, "T", 0, punct), { trusted: true });
        const piece = game.onBoard[0]!;
        game.currplayer = 1;
        game.move(formatMoveSelectPending(piece), { partial: true, trusted: true });
        expect(game.phase).to.equal("move-select");
        const r = game.handleClick(formatMoveSelectPending(piece), -1, -1, "_btn_cw");
        expect(r.valid).to.equal(true);
        expect(r.move).to.equal(formatMoveSelectPartial(piece, stepOrient(piece.code, 0, 1)));
        expect(game.phase).to.equal("move-select");
    });

    it("rotate skips illegal footprint when a destination is already chosen", () => {
        const game = new PunctGame(undefined, ["basic"]);
        const j3 = "j3";
        const j15 = "j15";
        expect(game.graph.isPlayable(j3)).to.equal(true);
        expect(game.graph.isPlayable(j15)).to.equal(true);
        game.move(formatFromPiece(game.graph, "SE", 0, j3)!, { trusted: true });
        const piece = game.onBoard.find((p) => p.punct === j3)!;
        game.currplayer = 1;
        const legalAtDest = legalBoardMoveOrients(game.graph, game.stacks, piece, 1, j3, j15);
        expect(legalAtDest.length).to.be.greaterThan(0);
        expect(legalAtDest.length).to.be.lessThan(6);
        let move = formatFromPiece(game.graph, piece.code, legalAtDest[0]!, j15, { fromPunct: j3 })!;
        game.move(formatMoveSelectPartial(piece, legalAtDest[0]!), { partial: true, trusted: true });
        for (let i = 0; i < 12; i++) {
            const r = game.handleClick(move, -1, -1, "_btn_cw");
            expect(r.valid).to.equal(true);
            if (r.message !== undefined && r.message.length > 0) {
                expect(r.message).to.not.include("generic error");
            }
            const parsed = parsePunctMove(r.move);
            expect(parsed?.kind).to.equal("move");
            if (parsed?.kind !== "move") {
                continue;
            }
            const o = orientFromCells(
                game.graph,
                piece.code,
                j15,
                parsed.minorA,
                parsed.minorB,
            );
            expect(o).to.not.equal(undefined);
            expect(legalAtDest).to.include(o!);
            move = r.move;
        }
    });

    it("hides staging polyomino when only one orient is legal at the destination", () => {
        const game = new PunctGame(undefined, ["basic"]);
        const j3 = "j3";
        const j15 = "j15";
        game.move(formatFromPiece(game.graph, "SE", 0, j3)!, { trusted: true });
        const piece = game.onBoard.find((p) => p.punct === j3)!;
        game.currplayer = 1;
        const legalAtDest = legalBoardMoveOrients(game.graph, game.stacks, piece, 1, j3, j15);
        if (legalAtDest.length !== 1) {
            return;
        }
        const move = formatFromPiece(game.graph, piece.code, legalAtDest[0]!, j15, { fromPunct: j3 })!;
        game.move(move, { partial: true, trusted: true });
        const rep = buildPunctRender(game, { view: "player", overview: false, display: [], userDisplay: [] });
        expect(rep.areas?.some((a) => a.type === "polyomino")).to.equal(false);
    });

    it("hides staging after handleClick hydrates a single-orient bridge stack move", () => {
        const onBoard: PlacedPiece[] = [{ id: "p9", code: "SE", owner: 1, punct: "j3", orient: 0 }];
        const columns: Array<[string, StackDot[]]> = [
            ["j3", [{ pieceId: "p9", owner: 1, punct: true, level: 0 }]],
            [
                "j11",
                [
                    { pieceId: "p3", owner: 1, level: 0 },
                    { pieceId: "p5", owner: 1, level: 1, punct: true },
                ],
            ],
            [
                "j9",
                [
                    { pieceId: "p2", owner: 2, level: 0 },
                    { pieceId: "p5", owner: 1, level: 1 },
                ],
            ],
            ["j10", [{ pieceId: "p5", owner: 1, level: 1, bridgeGap: true }]],
        ];
        const game = punctFromColumns(onBoard, columns, 1);
        const move = "SE@j3>j11/j10/j9";
        expect(legalBoardMoveOrients(game.graph, game.stacks, onBoard[0]!, 1, "j3", "j11")).to.deep.equal([
            0,
        ]);
        game.handleClick(move, -1, -1);
        expect(game.selectedMatrix).to.equal(undefined);
        const rep = buildPunctRender(game, { view: "player", overview: false, display: [], userDisplay: [] });
        expect(rep.areas?.some((a) => a.type === "polyomino")).to.equal(false);
    });

    it("keeps staging and allows rotation after a destination is chosen", () => {
        const game = new PunctGame(undefined, ["basic"]);
        const punct = game.graph.coords2algebraic(5, game.graph.midrow + 3);
        game.move(formatFromPiece(game.graph, "T", 0, punct), { trusted: true });
        const piece = game.onBoard[0]!;
        game.currplayer = 1;
        const targets = legalMovePunctTargets(game.graph, game.stacks, piece, 0, 1);
        const dest =
            targets.find(
                (t) =>
                    legalBoardMoveOrients(game.graph, game.stacks, piece, 0, piece.punct, t).length >
                    1,
            ) ?? targets[0]!;
        if (
            legalBoardMoveOrients(game.graph, game.stacks, piece, 0, piece.punct, dest).length <= 1
        ) {
            return;
        }
        const [row, col] = (() => {
            const cells = game.graph.listCells(true) as string[][];
            for (let r = 0; r < cells.length; r++) {
                for (let c = 0; c < cells[r]!.length; c++) {
                    if (cells[r]![c] === dest) {
                        return [r, c];
                    }
                }
            }
            return [-1, -1];
        })();
        const preview = game.clone();
        preview.currplayer = 1;
        const selectPartial = formatMoveSelectPartial(piece, 0);
        preview.move(selectPartial, { partial: true, trusted: true });
        let committed = preview.handleClick(selectPartial, row, col).move;
        expect(preview.selectedCode).to.equal("T");
        expect(preview.phase).to.equal("move-select");
        const rep = buildPunctRender(preview, { view: "player", overview: false, display: [], userDisplay: [] });
        expect(rep.areas?.some((a) => a.type === "polyomino")).to.equal(true);
        let turned: ReturnType<PunctGame["handleClick"]> | undefined;
        for (let i = 0; i < 6; i++) {
            turned = preview.handleClick(committed, -1, -1, "_btn_cw");
            if (turned.valid && turned.move !== committed) {
                break;
            }
            committed = turned.move;
        }
        expect(turned?.valid).to.equal(true);
        expect(turned?.complete).to.equal(0);
        expect(parsePunctMove(turned!.move)?.kind).to.equal("move");
    });

    it("keeps four T orients at m9 while rotating through partial preview", () => {
        const game = tE5M9Fixture(2);
        const piece = game.onBoard.find((p) => p.id === "p6")!;
        expect(
            legalBoardMoveOrients(game.graph, game.stacks, piece, 2, "e5", "m9", piece.orient),
        ).to.deep.equal([0, 1, 2, 3]);
        game.move("T@e5>m9/l10/l9", { partial: true, trusted: true });
        const g2 = game.clone();
        (g2 as { moveFromOrient?: number }).moveFromOrient = undefined;
        g2.move("T@e5>m9/m8/n8", { partial: true, trusted: true });
        expect(
            legalBoardMoveOrients(
                g2.graph,
                g2.stacks,
                piece,
                2,
                "e5",
                "m9",
                (g2 as { moveFromOrient?: number }).moveFromOrient,
            ),
        ).to.deep.equal([0, 1, 2, 3]);
        let move = "T@e5>m9/m8/n8";
        const seen = new Set<string>();
        for (let i = 0; i < 4; i++) {
            const r = game.handleClick(move, -1, -1, "_btn_cw");
            expect(r.valid).to.equal(true);
            seen.add(r.move);
            move = r.move;
        }
        expect(seen.size).to.equal(4);
        const rep = game.render({ view: "player", overview: false, display: [], userDisplay: [] });
        expect(rep.areas?.some((a) => a.type === "polyomino")).to.equal(true);
    });

    it("allows f8–g10 and AL-span bridges when AR slides from m6 to g10", () => {
        const game = arM6G10Fixture(2);
        const piece = game.onBoard.find((p) => p.id === "p4")!;
        expect(
            legalBoardMoveOrients(game.graph, game.stacks, piece, 2, "m6", "g10", piece.orient),
        ).to.deep.equal([0, 3]);
        expect(game.validateMove("AR@m6>g10/f8/f9").valid).to.equal(true);
        expect(game.validateMove("AR@m6>g10/h11/h12").valid).to.equal(true);
        expect(game.validateMove("AR@m6>g10/f11/g11").valid).to.equal(false);
        expect(game.validateMove("AR@m6>g10/e9/f10").valid).to.equal(false);
    });

    it("keeps staging when partial preview toggles AR orientations at m6", () => {
        const game = arG4M6RotateFixture(2);
        const piece = game.onBoard.find((p) => p.id === "p4")!;
        expect(
            legalBoardMoveOrients(game.graph, game.stacks, piece, 2, "g4", "m6", piece.orient),
        ).to.deep.equal([0, 4]);
        let move = "AR@g4>m6/l5/l6";
        game.move(move, { partial: true, trusted: true });
        const r = game.handleClick(move, -1, -1, "_btn_cw");
        expect(r.valid).to.equal(true);
        move = r.move;
        game.move(move, { partial: true, trusted: true });
        expect(
            legalBoardMoveOrients(game.graph, game.stacks, piece, 2, "g4", "m6", 1),
        ).to.deep.equal([0, 4]);
        const rep = game.render({ view: "player", overview: false, display: [], userDisplay: [] });
        expect(rep.areas?.some((a) => a.type === "polyomino")).to.equal(true);
        const r2 = game.handleClick(move, -1, -1, "_btn_cw");
        expect(r2.valid).to.equal(true);
        expect(r2.move).to.equal("AR@g4>m6/l5/l6");
    });

    it("validateMove defers commit on legal board slides (complete 0)", () => {
        const game = arM6G10Fixture(2);
        const v = game.validateMove("AR@m6>g10/f8/f9");
        expect(v.valid).to.equal(true);
        expect(v.complete).to.equal(0);
        expect(v.canrender).to.equal(true);
    });

    it("handleClick matches validateMove for complete and canrender", () => {
        const game = new PunctGame(undefined, ["basic"]);
        const punct = game.graph.coords2algebraic(5, game.graph.midrow + 3);
        game.move(formatFromPiece(game.graph, "T", 0, punct), { trusted: true });
        const piece = game.onBoard[0]!;
        game.currplayer = 1;
        const targets = legalMovePunctTargets(game.graph, game.stacks, piece, 0, 1);
        const dest = targets[0]!;
        const cells = game.graph.listCells(true) as string[][];
        let row = -1;
        let col = -1;
        for (let r = 0; r < cells.length; r++) {
            for (let c = 0; c < cells[r]!.length; c++) {
                if (cells[r]![c] === dest) {
                    row = r;
                    col = c;
                }
            }
        }
        game.move(formatMoveSelectPartial(piece, 0), { partial: true, trusted: true });
        const click = game.handleClick(formatMoveSelectPartial(piece, 0), row, col);
        const v = game.validateMove(click.move);
        expect(click.complete).to.equal(v.complete);
        expect(click.canrender).to.equal(v.canrender);
        expect(click.valid).to.equal(v.valid);
    });

    it("destination click yields complete 0", () => {
        const game = new PunctGame(undefined, ["basic"]);
        const punct = game.graph.coords2algebraic(5, game.graph.midrow + 3);
        game.move(formatFromPiece(game.graph, "T", 0, punct), { trusted: true });
        const piece = game.onBoard[0]!;
        game.currplayer = 1;
        const targets = legalMovePunctTargets(game.graph, game.stacks, piece, 0, 1);
        expect(targets.length).to.be.greaterThan(0);
        const dest = targets[0]!;
        const [row, col] = (() => {
            const cells = game.graph.listCells(true) as string[][];
            for (let r = 0; r < cells.length; r++) {
                for (let c = 0; c < cells[r]!.length; c++) {
                    if (cells[r]![c] === dest) {
                        return [r, c];
                    }
                }
            }
            return [-1, -1];
        })();
        game.move(formatMoveSelectPartial(piece, 0), { partial: true, trusted: true });
        const r = game.handleClick(formatMoveSelectPartial(piece, 0), row, col);
        expect(r.valid).to.equal(true);
        expect(r.complete).to.equal(0);
        expect(r.move).to.include(`${piece.punct}>`);
    });

    it("draws move highlights while a board piece is selected", () => {
        const game = new PunctGame(undefined, ["basic"]);
        const punct = game.graph.coords2algebraic(5, game.graph.midrow + 3);
        game.move(formatFromPiece(game.graph, "T", 0, punct), { trusted: true });
        const piece = game.onBoard[0]!;
        game.currplayer = 1;
        game.move(formatMoveSelectPartial(piece, 0), { partial: true, trusted: true });
        const rep = buildPunctRender(game, { view: "player", overview: false, display: [], userDisplay: [] });
        expect(rep.annotations).to.not.equal(undefined);
        expect(rep.annotations!.some((a) => a.type === "dots")).to.equal(true);
    });

    it("hides destination dots after the slide preview lands on a target", () => {
        const game = new PunctGame(undefined, ["basic"]);
        const punct = game.graph.coords2algebraic(5, game.graph.midrow + 3);
        game.move(formatFromPiece(game.graph, "T", 0, punct), { trusted: true });
        const piece = game.onBoard[0]!;
        game.currplayer = 1;
        const targets = legalMovePunctTargets(game.graph, game.stacks, piece, 0, 1);
        expect(targets.length).to.be.greaterThan(0);
        const dest = targets[0]!;
        const orient = legalBoardMoveOrients(game.graph, game.stacks, piece, 1, piece.punct, dest)[0]!;
        const landed = formatFromPiece(game.graph, piece.code, orient, dest, { fromPunct: piece.punct });
        expect(landed).to.be.a("string");
        game.move(landed!, { partial: true, trusted: true });
        expect(piece.punct).to.equal(dest);
        const rep = buildPunctRender(game, { view: "player", overview: false, display: [], userDisplay: [] });
        expect(rep.annotations?.some((a) => a.type === "dots")).to.not.equal(true);
        expect(rep.annotations?.some((a) => a.type === "move")).to.equal(true);
    });

    it("draws a move arrow along the punct line after a board slide", () => {
        const game = new PunctGame(undefined, ["basic"]);
        game.move("T@e6/d5/e5", { trusted: true });
        game.move("SE@g12/h12/i12", { trusted: true });
        game.move("T@e6>m2/m3/n2", { trusted: true });
        const rep = buildPunctRender(game, { view: "player", overview: false, display: [], userDisplay: [] });
        const move = rep.annotations?.find((a) => a.type === "move");
        expect(move).to.not.equal(undefined);
        if (move?.type !== "move") {
            return;
        }
        expect(move.targets[0]).to.deep.equal(game.graph.rowCol("e6"));
        expect(move.targets[1]).to.deep.equal(game.graph.rowCol("m2"));
    });
});

describe("PÜNCT rules (surface)", () => {
    it("rejects standard placement in center zone", () => {
        const game = new PunctGame(undefined, []);
        const center = game.graph.coords2algebraic(8, game.graph.midrow);
        for (let o = 0; o < 6; o++) {
            const dots = pieceDots(game.graph, "T", o, center);
            if (dots.length !== 3) {
                continue;
            }
            const m = formatFromPiece(game.graph, "T", o, center);
            const v = game.validateMove(m);
            if (v.valid) {
                const dots = pieceDots(game.graph, "T", o, center);
                const inCenter = dots.some((d) => game.graph.centerZone.has(d.cell));
                if (inCenter) {
                    expect.fail(`should reject center placement: ${m}`);
                }
            }
        }
    });

    it("randomMove picks a legal placement or move without enumerating the full list", () => {
        const game = new PunctGame(undefined, ["basic"]);
        for (let ply = 0; ply < 30 && !game.gameover; ply++) {
            const rm = game.randomMove();
            const v = game.validateMove(rm);
            expect(v.valid, `illegal random move: ${rm} — ${v.message}`).to.equal(true);
            game.move(rm);
        }
    });

    it("partial move selects stash for staging render", () => {
        const game = new PunctGame(undefined, ["basic"]);
        game.move("T/0", { partial: true, trusted: true });
        expect(game.phase).to.equal("stash");
        expect(game.selectedCode).to.equal("T");
        const rep = game.render({ view: "player", overview: false, display: [], userDisplay: [] });
        const polyIdx = rep.areas?.findIndex((a) => a.type === "polyomino") ?? -1;
        const stashIdx = rep.areas?.findIndex((a) => a.type === "pieces") ?? -1;
        expect(polyIdx).to.be.greaterThan(-1);
        expect(polyIdx).to.be.lessThan(stashIdx);
    });

    it("rotate button hydrates staging from move box", () => {
        const game = new PunctGame(undefined, ["basic"]);
        const r = game.handleClick("T/0", -1, -1, "_btn_cw");
        expect(r.valid).to.equal(true);
        expect(r.move).to.equal("T/1");
        expect(game.selectedOrient).to.equal(1);
    });

    it("rejects illegal stash placement but keeps staging partial in the move box", () => {
        const game = new PunctGame(undefined, []);
        game.move("T/2", { partial: true, trusted: true });
        expect(game.phase).to.equal("stash");
        const center = [...game.graph.centerZone][0]!;
        const { row, col } = game.graph.rowCol(center);
        const r = game.handleClick("T/2", row, col);
        expect(r.valid).to.equal(false);
        expect(r.move).to.not.equal("T/2");
        expect(parsePunctMove(r.move)?.kind).to.equal("place");
        expect(game.phase).to.equal("stash");
        expect(game.selectedCode).to.equal("T");
        expect(game.selectedOrient).to.equal(2);
        const rep = game.render({ view: "player", overview: false, display: [], userDisplay: [] });
        expect(rep.areas?.some((a) => a.type === "polyomino")).to.equal(true);
    });

    it("cancel button clears stash staging", () => {
        const game = new PunctGame(undefined, ["basic"]);
        game.move("T/1", { partial: true, trusted: true });
        expect(game.phase).to.equal("stash");
        const r = game.handleClick("T/1", -1, -1, "_btn_cancel");
        expect(r.valid).to.equal(true);
        expect(r.move).to.equal("");
        expect(game.phase).to.equal("idle");
        expect(game.selectedCode).to.equal(undefined);
        const rep = game.render({ view: "player", overview: false, display: [], userDisplay: [] });
        expect(rep.areas?.some((a) => a.type === "polyomino")).to.equal(false);
    });

    it("SC staging rotates through three distinct straight-line holds", () => {
        expect(distinctOrients("SC")).to.deep.equal([0, 1, 2]);
        expect(normalizeOrient("SC", 3)).to.equal(0);
        expect(normalizeOrient("SC", 4)).to.equal(1);
        expect(stepOrient("SC", 2, 1)).to.equal(0);
        const game = new PunctGame(undefined, ["basic"]);
        game.move("SC/0", { partial: true, trusted: true });
        let r = game.handleClick("SC/0", -1, -1, "_btn_cw");
        expect(r.move).to.equal("SC/1");
        r = game.handleClick("SC/1", -1, -1, "_btn_cw");
        expect(r.move).to.equal("SC/2");
        r = game.handleClick("SC/2", -1, -1, "_btn_cw");
        expect(r.move).to.equal("SC/0");
    });

    it("T staging rotates through six distinct orients (punct on each hex)", () => {
        expect(distinctOrients("T")).to.deep.equal([0, 1, 2, 3, 4, 5]);
        expect(normalizeOrient("T", 4)).to.equal(4);
        expect(stepOrient("T", 5, 1)).to.equal(0);
        for (const o of distinctOrients("T")) {
            expect(countPolymatrixHexCells(matrixForRender("T", o, 1))).to.equal(3);
        }
        const game = new PunctGame(undefined, ["basic"]);
        game.move("T/0", { partial: true, trusted: true });
        let r = game.handleClick("T/0", -1, -1, "_btn_cw");
        for (let expectO = 1; expectO <= 5; expectO++) {
            expect(r.move).to.equal(`T/${expectO}`);
            r = game.handleClick(r.move, -1, -1, "_btn_cw");
        }
        expect(r.move).to.equal("T/0");
    });

    it("allows placing a triangle off the center", () => {
        const game = new PunctGame(undefined, ["basic"]);
        const moves = game.moves(1);
        expect(moves.length).to.be.greaterThan(0);
        const m = moves.find((x) => x.startsWith("T@"))!;
        const g2 = new PunctGame(undefined, ["basic"]);
        g2.move(m, { trusted: true });
        expect(g2.onBoard).to.have.length(1);
        expect(g2.currplayer).to.equal(2);
    });

    it("reuses a cached move list while the position is unchanged", () => {
        const game = new PunctGame();
        const first = game.moves(1);
        expect(game.moves(1)).to.equal(first);
    });

    it("recomputes the move list after a ply", () => {
        const game = new PunctGame();
        const before = game.moves(1);
        const ply = before[0]!;
        game.move(ply, { trusted: true });
        expect(game.moves(2)).not.to.equal(before);
    });
});

describe("PÜNCT stacking plans", () => {
    const graph = new PunctGraph();

    function supportAt(cell: string, id: string, owner: 1 | 2): PlacedPiece {
        return { id, code: "T", owner, punct: cell, orient: 0 };
    }

    function dot(id: string, owner: 1 | 2, level: number, punct = true): StackDot {
        const o: StackDot = { pieceId: id, owner, level };
        if (punct) {
            o.punct = true;
        }
        return o;
    }

    const playable = [...graph.playable];

    let lineTriplet: OrientedTriple;
    let stackBridge: OrientedTriple;

    before(() => {
        lineTriplet = findOrientedTriple(graph, "SC")!;
        stackBridge = findBridgeStackTriple(graph, "SE")!;
        expect(lineTriplet, "need colinear SC placement").to.not.equal(undefined);
        expect(stackBridge, "need SE bridge stack layout").to.not.equal(undefined);
    });

    it("allows surface placement at level 0 on empty cells", () => {
        const stacks = new StackModel();
        const punct = playable[20]!;
        for (let o = 0; o < 6; o++) {
            const plan = planStackPlacement(graph, stacks, "T", 1, o, punct);
            if (plan !== undefined && pieceDots(graph, "T", o, punct).length === 3) {
                expect(plan).to.deep.equal({ level: 0, stacked: false });
                return;
            }
        }
        expect.fail("no surface T placement found");
    });

    it("requires the punct on your own piece when stacking", () => {
        const stacks = new StackModel();
        const cell = playable[30]!;
        const foe = supportAt(cell, "f1", 2);
        stacks.placeOnSurface(graph, foe);
        for (let o = 0; o < 6; o++) {
            const dots = pieceDots(graph, "T", o, cell);
            if (dots.length !== 3) {
                continue;
            }
            const plan = planStackPlacement(graph, stacks, "T", 1, o, cell);
            if (dots.some((d) => d.cell === cell && d.role === "punct")) {
                expect(plan).to.equal(undefined);
                return;
            }
        }
        expect.fail("no punct-on-cell orientation");
    });

    it("stacks with unified level when all columns match", () => {
        const stacks = new StackModel();
        let punct = "";
        let orient = 0;
        for (const tryPunct of playable) {
            for (let o = 0; o < 6; o++) {
                if (pieceDots(graph, "T", o, tryPunct).length === 3) {
                    punct = tryPunct;
                    orient = o;
                    break;
                }
            }
            if (punct.length > 0) {
                break;
            }
        }
        expect(punct.length).to.be.greaterThan(0);
        const base: PlacedPiece = { id: "w1", code: "T", owner: 1, punct, orient: 0 };
        stacks.placeOnSurface(graph, base);
        const plan = planStackPlacement(graph, stacks, "T", 1, orient, punct);
        expect(plan).to.deep.equal({ level: 1, stacked: true });
    });

    it("rejects triangle bridge on uneven support", () => {
        const stacks = new StackModel();
        const { ends, middle, orient, punct } = lineTriplet;
        const a = supportAt(ends[0], "a", 1);
        const b = supportAt(ends[1], "b", 1);
        stacks.placeOnSurface(graph, a);
        stacks.placeOnSurface(graph, b);
        const plan = planStackPlacement(graph, stacks, "T", 1, orient, punct);
        expect(plan).to.equal(undefined);
        expect(middle).to.be.a("string");
    });

    it("allows bridge when ends are level, different pieces, middle open", () => {
        const stacks = new StackModel();
        const { ends, middle, orient, punct, code } = stackBridge;
        const punctEnd = punct;
        stacks.columns.set(punctEnd, [dot("a", 1, 0)]);
        stacks.columns.set(ends[0] === punctEnd ? ends[1] : ends[0], [dot("b", 1, 0)]);
        stacks.pieces.set("a", supportAt(punctEnd, "a", 1));
        stacks.pieces.set("b", supportAt(ends[0] === punctEnd ? ends[1] : ends[0], "b", 1));
        const plan = planStackPlacement(graph, stacks, code, 1, orient, punct);
        expect(plan).to.deep.equal({ level: 1, stacked: true, bridgeGapCell: middle });
    });

    it("accepts stack when minors land on opponent tops at the same level", () => {
        const stacks = new StackModel();
        let punct = "";
        let orient = 0;
        for (const tryPunct of playable) {
            for (let o = 0; o < 6; o++) {
                if (pieceDots(graph, "T", o, tryPunct).length === 3) {
                    punct = tryPunct;
                    orient = o;
                    break;
                }
            }
            if (punct.length > 0) {
                break;
            }
        }
        const dots = pieceDots(graph, "T", orient, punct);
        const base: PlacedPiece = { id: "own", code: "T", owner: 1, punct, orient: 0 };
        stacks.placeOnSurface(graph, base);
        for (const d of dots) {
            if (d.cell !== punct) {
                stacks.columns.set(d.cell, [
                    { pieceId: "foe", owner: 2, punct: true, level: 0 },
                ]);
            }
        }
        const plan = planStackPlacement(graph, stacks, "T", 1, orient, punct);
        expect(plan).to.deep.equal({ level: 1, stacked: true });
    });

    it("allows bridge when both ends rest on the same underlying piece", () => {
        const stacks = new StackModel();
        const { ends, middle, orient, punct, code } = stackBridge;
        const punctEnd = punct;
        const otherEnd = ends[0] === punctEnd ? ends[1] : ends[0];
        stacks.columns.set(punctEnd, [dot("solo", 1, 0)]);
        stacks.columns.set(otherEnd, [dot("solo", 1, 0, false)]);
        stacks.pieces.set("solo", supportAt(punctEnd, "solo", 1));
        const plan = planStackPlacement(graph, stacks, code, 1, orient, punct);
        expect(plan).to.deep.equal({ level: 1, stacked: true, bridgeGapCell: middle });
    });

    it("allows SE, AL, and AR bridges when end supports match height", () => {
        for (const code of ["SE", "AL", "AR"] as const) {
            const triple = findBridgeStackTriple(graph, code);
            expect(triple, `need ${code} bridge layout`).to.not.equal(undefined);
            const { ends, middle, orient, punct } = triple!;
            const punctEnd = punct;
            const otherEnd = ends[0] === punctEnd ? ends[1] : ends[0];
            const stacks = new StackModel();
            stacks.columns.set(punctEnd, [dot("a", 1, 0)]);
            stacks.columns.set(otherEnd, [dot("b", 1, 0)]);
            stacks.pieces.set("a", supportAt(punctEnd, "a", 1));
            stacks.pieces.set("b", supportAt(otherEnd, "b", 1));
            const plan = planStackPlacement(graph, stacks, code, 1, orient, punct);
            expect(plan).to.deep.equal({ level: 1, stacked: true, bridgeGapCell: middle });
        }
    });

    it("stacks without bridgeGap when the bridge middle is already supported", () => {
        const stacks = new StackModel();
        const { ends, middle, orient, punct, code } = stackBridge;
        const punctEnd = punct;
        const otherEnd = ends[0] === punctEnd ? ends[1] : ends[0];
        stacks.columns.set(punctEnd, [dot("a", 1, 0)]);
        stacks.columns.set(otherEnd, [dot("b", 1, 0)]);
        stacks.columns.set(middle, [dot("block", 2, 0)]);
        stacks.pieces.set("a", supportAt(punctEnd, "a", 1));
        stacks.pieces.set("b", supportAt(otherEnd, "b", 1));
        const plan = planStackPlacement(graph, stacks, code, 1, orient, punct);
        expect(plan).to.deep.equal({ level: 1, stacked: true });
        expect(plan?.bridgeGapCell).to.equal(undefined);
    });

    it("rejects bridge when end hex display heights differ (spacer vs plain support)", () => {
        const graph = new PunctGraph();
        const stacks = new StackModel();
        stacks.columns.set("j10", [
            { pieceId: "p5", owner: 1, level: 1, bridgeGap: true },
        ]);
        stacks.columns.set("h11", [{ pieceId: "p3", owner: 1, level: 0 }]);
        expect(stacks.displayHeight("j10")).to.equal(2);
        expect(stacks.displayHeight("h11")).to.equal(1);
        expect(stacks.displayHeight("i11")).to.equal(0);
        const plan = planStackPlacement(graph, stacks, "SE", 1, 4, "j10");
        expect(plan).to.equal(undefined);
    });

    it("rejects bridge when end columns are at different heights", () => {
        const stacks = new StackModel();
        const { ends, orient, punct, code } = stackBridge;
        const punctEnd = punct;
        const otherEnd = ends[0] === punctEnd ? ends[1] : ends[0];
        stacks.columns.set(punctEnd, [dot("a", 1, 0)]);
        stacks.columns.set(otherEnd, [
            { pieceId: "b", owner: 1, punct: true, level: 0 },
            { pieceId: "c", owner: 1, punct: true, level: 1 },
        ]);
        stacks.pieces.set("a", supportAt(punctEnd, "a", 1));
        stacks.pieces.set("b", supportAt(otherEnd, "b", 1));
        const plan = planStackPlacement(graph, stacks, code, 1, orient, punct);
        expect(plan).to.equal(undefined);
    });

    it("allows T board slide to e10 or e11 when punct leaves f11 on the ray", () => {
        const game = punctTf11SlideGame();
        const piece = game.onBoard.find((p) => p.id === "p11")!;
        const targets = legalMovePunctTargets(game.graph, game.stacks, piece, 0, 2, "f11");
        expect(targets).to.include("e10");
        expect(targets).to.include("e11");
    });

    it("allows level-0 slide re-orienting on open hexes (T@f11>e11/d10/d11)", () => {
        const game = punctTf11SlideGame();
        const move = "T@f11>e11/d10/d11";
        expect(game.validateMove(move).valid).to.equal(true);
        expect(game.moves(2)).to.include(move);
    });

    it("vacated footprint still allows level-0 board slides", () => {
        const stacks = new StackModel();
        let punct = "";
        for (const tryPunct of playable) {
            if (pieceDots(graph, "T", 0, tryPunct).length === 3) {
                punct = tryPunct;
                break;
            }
        }
        expect(punct.length).to.be.greaterThan(0);
        const piece: PlacedPiece = { id: "t1", code: "T", owner: 1, punct, orient: 0 };
        stacks.placeOnSurface(graph, piece);
        const dest = legalMovePunctTargets(graph, stacks, piece, 0, 1)[0]!;
        const orient = legalBoardMoveOrients(graph, stacks, piece, 1, piece.punct, dest)[0]!;
        const tmp = stacks.cloneWithoutPiece(piece.id);
        const plan = planStackPlacement(
            graph,
            tmp,
            "T",
            1,
            orient,
            dest,
            vacatedStackOptions(graph, piece),
        );
        expect(plan).to.deep.equal({ level: 0, stacked: false });
    });

    it("rejects stack jumps when the PÜNCT would land on an opponent dot", () => {
        const stacks = new StackModel();
        const { ends, orient, punct, code } = stackBridge;
        const punctEnd = punct;
        stacks.columns.set(punctEnd, [{ pieceId: "foe", owner: 2, punct: true, level: 0 }]);
        stacks.columns.set(ends[0] === punctEnd ? ends[1] : ends[0], [
            { pieceId: "ally", owner: 1, punct: true, level: 0 },
        ]);
        const plan = planStackPlacement(graph, stacks, code, 1, orient, punct);
        expect(plan).to.equal(undefined);
    });

    it("treats only triangles as non-bridge piece types", () => {
        expect(canBridge("T")).to.equal(false);
        for (const code of ["SC", "SE", "AM", "AR", "AL"] as const) {
            expect(canBridge(code)).to.equal(true);
        }
    });
});

describe("PÜNCT pinning and moves", () => {
    const graph = new PunctGraph();

    it("reports pinned when any hex has a dot above", () => {
        const stacks = new StackModel();
        const low: PlacedPiece = { id: "low", code: "T", owner: 1, punct: "d5", orient: 0 };
        const high: PlacedPiece = { id: "high", code: "T", owner: 1, punct: "d6", orient: 0 };
        stacks.placeOnSurface(graph, low);
        const cell = low.punct;
        stacks.columns.set(cell, [
            { pieceId: "low", owner: 1, punct: true, level: 0 },
            { pieceId: "high", owner: 1, punct: true, level: 1 },
        ]);
        stacks.pieces.set(high.id, high);
        expect(stacks.isPinned("low")).to.equal(true);
        expect(stacks.isPinned("high")).to.equal(false);
    });

    it("rejects board move when minor footprint cells differ in display height", () => {
        const game = punctFromColumns(
            [{ id: "p19", code: "AR", owner: 1, punct: "g13", orient: 0 }],
            [
                ["g13", [{ pieceId: "p19", owner: 1, punct: true, level: 0 }]],
                ["f11", [{ pieceId: "p19", owner: 1, level: 0 }]],
                ["f12", [{ pieceId: "p19", owner: 1, level: 0 }]],
                ["e10", [{ pieceId: "a", owner: 1, level: 0 }]],
                [
                    "e11",
                    [
                        { pieceId: "b", owner: 1, punct: true, level: 0 },
                        { pieceId: "c", owner: 1, punct: true, level: 1 },
                    ],
                ],
            ],
            1,
        );
        const move = "AR@g13>f12/e10/e11";
        expect(game.validateMove(move).valid).to.equal(false);
        expect(game.moves(1)).to.not.include(move);
    });

    it("rejects AR bridge when bridge ends have unequal column height after vacating", () => {
        const game = punctArG13OpenE11Game();
        const move = "AR@g13>f12/e10/e11";
        expect(game.validateMove(move).valid).to.equal(false);
        expect(game.moves(1)).to.not.include(move);
    });

    it("rejects AR board bridge when vacated end and stacked end have unequal column height", () => {
        const game = punctArG13InvalidBridgeGame();
        const move = "AR@g13>f12/e10/e11";
        const piece = game.onBoard.find((p) => p.id === "p19")!;
        const orient = orientFromCells(game.graph, "AR", "f12", "e10", "e11")!;
        const tmp = game.stacks.cloneWithoutPiece(piece.id);
        const plan = planStackPlacement(
            game.graph,
            tmp,
            "AR",
            1,
            orient,
            "f12",
            vacatedStackOptions(game.graph, piece),
        );
        expect(plan).to.equal(undefined);
        expect(game.validateMove(move).valid).to.equal(false);
        expect(game.moves(1)).to.not.include(move);
    });

    it("allows AL board bridge when both ends share column height on different pieces", () => {
        const game = punctBridgeMinimalGame();
        const move = "AL@l10>l11/j12/k11";
        expect(game.validateMove(move).valid).to.equal(true);
        expect(game.moves(1)).to.include(move);
        const piece = game.onBoard.find((p) => p.id === "p3")!;
        const tmp = game.stacks.cloneWithoutPiece(piece.id);
        const plan = planStackPlacement(
            game.graph,
            tmp,
            "AL",
            1,
            2,
            "l11",
            vacatedStackOptions(game.graph, piece),
        );
        expect(plan).to.deep.equal({ level: 1, stacked: true, bridgeGapCell: "k11" });
    });

    it("marks the bridge middle column after a bridged board move", () => {
        const game = punctBridgeMinimalGame();
        game.move("AL@l10>l11/j12/k11", { trusted: true });
        const mid = game.stacks.columns.get("k11");
        expect(mid?.some((d) => d.bridgeGap === true)).to.equal(true);
    });

    it("preserves bridgeGap through serialize and reload", () => {
        const game = punctBridgeMinimalGame();
        game.move("AL@l10>l11/j12/k11", { trusted: true });
        const reloaded = new PunctGame(JSON.parse(JSON.stringify(game.state())) as IPunctState, []);
        const mid = reloaded.stacks.columns.get("k11");
        expect(mid?.some((d) => d.bridgeGap === true)).to.equal(true);
        expect(reloaded.onBoard.find((p) => p.id === "p3")?.punct).to.equal("l11");
    });

    it("lists a bridged board jump on a compact fixture", () => {
        const game = punctBridgeMinimalGame();
        expect(game.moves(1)).to.include("AL@l10>l11/j12/k11");
    });

    it("pins a piece underneath a bridge middle", () => {
        const game = punctBridgeMinimalGame();
        game.move("AL@l10>l11/j12/k11", { trusted: true });
        const victim: PlacedPiece = { id: "victim", code: "T", owner: 2, punct: "k11", orient: 0 };
        game.onBoard.push(victim);
        const col = game.stacks.columns.get("k11") ?? [];
        col.unshift({ pieceId: "victim", owner: 2, punct: true, level: 0 });
        game.stacks.columns.set("k11", col);
        game.stacks.pieces.set(victim.id, victim);
        expect(game.stacks.isPinned("victim")).to.equal(true);
        expect(game.moves(2).some((m) => m.startsWith("T@k11"))).to.equal(false);
    });

    it("selects the top stacked piece when its PÜNCT shares a cell with a buried piece", () => {
        const bottom: PlacedPiece = { id: "p1", code: "T", owner: 1, punct: "i12", orient: 0 };
        const top: PlacedPiece = { id: "p3", code: "SE", owner: 1, punct: "i12", orient: 3 };
        const game = punctFromColumns(
            [bottom, top],
            [
                [
                    "i12",
                    [
                        { pieceId: "p1", owner: 1, punct: true, level: 0 },
                        { pieceId: "p3", owner: 1, punct: true, level: 1 },
                    ],
                ],
                ["i13", [{ pieceId: "p3", owner: 1, level: 1 }]],
                ["i14", [{ pieceId: "p3", owner: 1, level: 1 }]],
            ],
            1,
        );
        const cells = game.graph.listCells(true) as string[][];
        let row = -1;
        let col = -1;
        for (let r = 0; r < cells.length; r++) {
            for (let c = 0; c < cells[r]!.length; c++) {
                if (cells[r]![c] === "i12") {
                    row = r;
                    col = c;
                    break;
                }
            }
        }
        expect(game.moves(1).some((m) => m.startsWith("SE@i12>"))).to.equal(true);
        const r = game.handleClick("", row, col);
        expect(r.valid).to.equal(true);
        expect(r.move).to.equal("SE@i12>");
        expect(game.movePieceId).to.equal("p3");
    });

    it("omits pinned pieces from move list", () => {
        const bottom: PlacedPiece = { id: "bottom", code: "T", owner: 1, punct: "e4", orient: 0 };
        const top: PlacedPiece = { id: "top", code: "T", owner: 1, punct: "e5", orient: 0 };
        const game = punctFromColumns(
            [bottom, top],
            [
                [
                    "e4",
                    [
                        { pieceId: "bottom", owner: 1, punct: true, level: 0 },
                        { pieceId: "top", owner: 1, punct: true, level: 1 },
                    ],
                ],
                ["e5", [{ pieceId: "top", owner: 1, punct: true, level: 1 }]],
            ],
            1,
        );
        const forBottom = game.moves(1).some((m) => m.includes("e4>"));
        expect(forBottom).to.equal(false);
        const forTop = game.moves(1).some((m) => m.includes("e5>"));
        expect(forTop).to.equal(true);
    });

    it("rejects orientations that leave part of the piece off the board", () => {
        const game = new PunctGame(undefined, ["basic"]);
        const piece: PlacedPiece = { id: "edge", code: "SC", owner: 1, punct: "a3", orient: 0 };
        game.onBoard = [piece];
        game.stacks.placeOnSurface(game.graph, piece);
        game.currplayer = 1;
        game.firstPlaced = true;
        const v = game.validateMove(formatFromPiece(game.graph, "SC", 0, "a3", { fromPunct: "a3" }));
        expect(v.valid).to.equal(false);
    });
});

describe("PÜNCT bridge render", () => {
    it("scroll slice shows solid stacks below cutoff and shells above", () => {
        const onBoard: PlacedPiece[] = [
            { id: "p3", code: "T", owner: 1, punct: "i5", orient: 3 },
            { id: "p4", code: "AM", owner: 2, punct: "j5", orient: 0 },
        ];
        const columns: Array<[string, StackDot[]]> = [
            ["i5", [
                { pieceId: "p3", owner: 1, punct: true, level: 1 },
            ]],
            ["j4", [
                { pieceId: "p4", owner: 2, level: 0 },
                { pieceId: "p3", owner: 1, level: 1 },
            ]],
            ["j5", [
                { pieceId: "p4", owner: 2, punct: true, level: 0 },
                { pieceId: "p3", owner: 1, level: 1 },
            ]],
            ["k5", [{ pieceId: "p4", owner: 2, level: 0 }]],
        ];
        const game = punctFromColumns(onBoard, columns);
        const baseOpts = { view: "player" as const, overview: false, display: [] as string[], userDisplay: [] as string[] };
        const all = buildPunctRender(game, baseOpts);
        const sliced = buildPunctRender(game, { ...baseOpts, hideLayer: 1 });
        const empty = buildPunctRender(game, { ...baseOpts, hideLayer: 0 });
        const j4 = game.graph.rowCol("j4");
        const glyphsAll = (all.pieces[j4.row]![j4.col] ?? []).map((g) => (typeof g === "string" ? g : g.glyph));
        const glyphsSliced = (sliced.pieces[j4.row]![j4.col] ?? []).map((g) => (typeof g === "string" ? g : g.glyph));
        expect(glyphsAll).to.include("Ip3_j4");
        expect(glyphsAll).to.include("Ip4_j4");
        expect(glyphsSliced).to.include("Ip4_j4");
        expect(glyphsSliced).to.include("Isp3_j4");
        expect(glyphsSliced).to.not.include("Ip3_j4");
        const glyphsEmpty = (empty.pieces[j4.row]![j4.col] ?? []).map((g) => (typeof g === "string" ? g : g.glyph));
        expect(glyphsEmpty).to.include("Isp4_j4");
        expect(glyphsEmpty).to.include("Isp3_j4");
        expect(glyphsEmpty).to.not.include("Ip3_j4");
        expect(glyphsEmpty).to.not.include("Ip4_j4");
        const shellEntry = sliced.legend!["Isp3_j4"];
        expect(shellEntry).to.not.equal(undefined);
        if (shellEntry !== undefined && typeof shellEntry === "object" && !Array.isArray(shellEntry) && "opacity" in shellEntry) {
            expect(shellEntry.opacity).to.equal(0);
            expect(shellEntry).to.not.have.property("top");
        }
    });

    it("scroll slice uses display height slots when placement level repeats on one hex", () => {
        const onBoard: PlacedPiece[] = [
            { id: "p5", code: "SE", owner: 1, punct: "j11", orient: 0 },
            { id: "p9", code: "SE", owner: 1, punct: "j10", orient: 4 },
        ];
        const columns: Array<[string, StackDot[]]> = [
            [
                "j10",
                [
                    { pieceId: "p5", owner: 1, level: 1, bridgeGap: true },
                    { pieceId: "p9", owner: 1, punct: true, level: 1 },
                ],
            ],
        ];
        const game = punctFromColumns(onBoard, columns);
        const baseOpts = { view: "player" as const, overview: false, display: [] as string[], userDisplay: [] as string[] };
        const sliced = buildPunctRender(game, { ...baseOpts, hideLayer: 1 });
        const j10 = game.graph.rowCol("j10");
        const glyphs = (sliced.pieces[j10.row]![j10.col] ?? []).map((g) => (typeof g === "string" ? g : g.glyph));
        expect(glyphs).to.include("Ip5_j10");
        expect(glyphs).to.include("Isp9_j10");
        expect(glyphs).to.not.include("Ip9_j10");
    });

    it("uses the same isometric lintel height at every stack level", () => {
        const onBoard: PlacedPiece[] = [
            { id: "p3", code: "T", owner: 1, punct: "i5", orient: 3 },
            { id: "p4", code: "AM", owner: 2, punct: "j5", orient: 0 },
        ];
        const columns: Array<[string, StackDot[]]> = [
            ["j4", [
                { pieceId: "p4", owner: 2, level: 0 },
                { pieceId: "p3", owner: 1, level: 1 },
            ]],
            ["j5", [
                { pieceId: "p4", owner: 2, punct: true, level: 0 },
                { pieceId: "p3", owner: 1, level: 1 },
            ]],
            ["i5", [{ pieceId: "p3", owner: 1, punct: true, level: 1 }]],
            ["k5", [{ pieceId: "p4", owner: 2, level: 0 }]],
        ];
        const game = punctFromColumns(onBoard, columns);
        const rep = buildPunctRender(game, { view: "player", overview: false, display: [], userDisplay: [] });
        const low = rep.legend!["Ip4_j4"];
        const high = rep.legend!["Ip3_j4"];
        expect(low).to.not.equal(undefined);
        expect(high).to.not.equal(undefined);
        if (
            low !== undefined &&
            high !== undefined &&
            typeof low === "object" &&
            !Array.isArray(low) &&
            typeof high === "object" &&
            !Array.isArray(high)
        ) {
            expect((low as { height?: number }).height).to.equal(50);
            expect((high as { height?: number }).height).to.equal((low as { height?: number }).height);
        }
    });

    it("draws higher stack levels above lower ones on the same cell", () => {
        const onBoard: PlacedPiece[] = [
            { id: "p3", code: "T", owner: 1, punct: "i5", orient: 3 },
            { id: "p4", code: "AM", owner: 2, punct: "j5", orient: 0 },
            { id: "p6", code: "SE", owner: 1, punct: "i5", orient: 0 },
        ];
        const columns: Array<[string, StackDot[]]> = [
            ["i5", [
                { pieceId: "p6", owner: 1, punct: true, level: 0 },
                { pieceId: "p3", owner: 1, punct: true, level: 1 },
            ]],
            ["j4", [
                { pieceId: "p4", owner: 2, level: 0 },
                { pieceId: "p3", owner: 1, level: 1 },
            ]],
            ["j5", [
                { pieceId: "p4", owner: 2, punct: true, level: 0 },
                { pieceId: "p3", owner: 1, level: 1 },
            ]],
            ["i3", [{ pieceId: "p6", owner: 1, level: 0 }]],
            ["i4", [{ pieceId: "p6", owner: 1, level: 0 }]],
            ["k5", [{ pieceId: "p4", owner: 2, level: 0 }]],
        ];
        const game = punctFromColumns(onBoard, columns);
        const rep = buildPunctRender(game, { view: "player", overview: false, display: [], userDisplay: [] });
        const j4 = game.graph.rowCol("j4");
        const glyphs = (rep.pieces[j4.row]![j4.col] ?? []).map((g) => (typeof g === "string" ? g : g.glyph));
        expect(glyphs[glyphs.length - 1]).to.equal("Ip3_j4");
        expect(glyphs[0]).to.equal("Ip4_j4");
        const topLegend = rep.legend!["Ip3_j4"];
        expect(topLegend).to.not.equal(undefined);
        if (topLegend !== undefined && typeof topLegend === "object" && !Array.isArray(topLegend)) {
            expect(topLegend.colour).to.equal(1);
            expect(topLegend.top).to.equal(undefined);
        }
    });

    it("aligns every hex of a legal bridge at the same display height", () => {
        const onBoard: PlacedPiece[] = [
            { id: "p3", code: "AM", owner: 1, punct: "i12", orient: 5 },
            { id: "p5", code: "SE", owner: 1, punct: "j11", orient: 0 },
            { id: "p9", code: "SE", owner: 1, punct: "j10", orient: 4 },
        ];
        const columns: Array<[string, StackDot[]]> = [
            ["h11", [
                { pieceId: "p3", owner: 1, level: 0 },
                { pieceId: "p9", owner: 1, level: 1 },
            ]],
            ["i11", [{ pieceId: "p9", owner: 1, level: 1, bridgeGap: true }]],
                [
                    "j10",
                    [
                    { pieceId: "p5", owner: 1, level: 1, bridgeGap: true },
                    { pieceId: "p9", owner: 1, punct: true, level: 1 },
                    ],
                ],
        ];
        const game = punctFromColumns(onBoard, columns);
        const rep = buildPunctRender(game, { view: "player", overview: false, display: [], userDisplay: [] });
        const graph = game.graph;
        const glyphIndex = (cell: string, glyph: string) => {
            const rc = graph.rowCol(cell);
            const stack = rep.pieces[rc.row]![rc.col] ?? [];
            return stack.findIndex((g) => (typeof g === "string" ? g : g.glyph) === glyph);
        };
        const idxJ10 = glyphIndex("j10", "Ip9_j10");
        const idxH11 = glyphIndex("h11", "Ip9_h11");
        const idxI11 = glyphIndex("i11", "Ip9_i11");
        expect(idxJ10).to.be.greaterThan(-1);
        expect(idxH11).to.equal(idxJ10);
        expect(idxI11).to.equal(idxJ10);
        const j10Stack = (rep.pieces[graph.rowCol("j10").row]![graph.rowCol("j10").col] ?? []).map((g) =>
            typeof g === "string" ? g : g.glyph,
        );
        expect(j10Stack.filter((k) => k === "PUNCT_SPACER").length).to.equal(0);
    });

    it("keeps bridge-middle spacers when a higher-level piece stacks on that hex", () => {
        const onBoard: PlacedPiece[] = [
            { id: "p8", code: "SE", owner: 2, punct: "j8", orient: 0 },
            { id: "p9", code: "SE", owner: 1, punct: "j9", orient: 0 },
        ];
        const columns: Array<[string, StackDot[]]> = [
            [
                "j7",
                [
                    { pieceId: "p8", owner: 2, level: 1, bridgeGap: true },
                    { pieceId: "p9", owner: 1, level: 2 },
                ],
            ],
        ];
        const game = punctFromColumns(onBoard, columns);
        const rep = buildPunctRender(game, { view: "player", overview: false, display: [], userDisplay: [] });
        const rc = game.graph.rowCol("j7");
        const glyphs = (rep.pieces[rc.row]![rc.col] ?? []).map((g) => (typeof g === "string" ? g : g.glyph));
        expect(glyphs[0]).to.equal("PUNCT_SPACER");
        expect(glyphs[1]).to.match(/^I(p8|s)/);
        const p8Key = glyphs[1]!;
        expect(p8Key.startsWith("Ip8_") || p8Key.startsWith("Isp8_")).to.equal(true);
        expect(glyphs[2]).to.match(/^I(p9|s)/);
        expect(glyphs.filter((k) => k === "PUNCT_SPACER").length).to.equal(1);
    });

    it("inserts spacers under bridge middle in isometric view", () => {
        const graph = new PunctGraph();
        const triplet = findBridgeStackTriple(graph, "SE")!;
        const bridged: PlacedPiece = {
            id: "bridge",
            code: triplet.code,
            owner: 1,
            punct: triplet.punct,
            orient: triplet.orient,
        };
        const dots = pieceDots(graph, bridged.code, bridged.orient, bridged.punct);
        const punctEnd = triplet.punct;
        const otherEnd = triplet.ends[0] === punctEnd ? triplet.ends[1] : triplet.ends[0];
        const columns: Array<[string, StackDot[]]> = [
            [punctEnd, [{ pieceId: "a", owner: 1, punct: true, level: 0 }]],
            [otherEnd, [{ pieceId: "b", owner: 1, punct: true, level: 0 }]],
        ];
        for (const d of dots) {
            columns.push([
                d.cell,
                [
                    {
                        pieceId: "bridge",
                        owner: 1,
                        level: 1,
                        ...(d.role === "punct" ? { punct: true as const } : {}),
                        bridgeGap: d.cell === triplet.middle ? true : undefined,
                    },
                ],
            ]);
        }
        const game = punctFromColumns([bridged], columns);
        const rep = buildPunctRender(game, { view: "player", overview: false, display: [], userDisplay: [] });
        const mid = graph.rowCol(triplet.middle);
        const stack = rep.pieces[mid.row]![mid.col]!;
        const spacerGlyphs = stack.filter(
            (g) => typeof g !== "string" && g.glyph === "PUNCT_SPACER",
        );
        expect(spacerGlyphs.length).to.be.greaterThan(0);
    });
});

describe("PÜNCT render", () => {
    it("does not use reverse-numbers board labels", () => {
        const game = new PunctGame(undefined, ["basic"]);
        const rep = game.render({ view: "player", overview: false, display: [], userDisplay: [] });
        expect(rep.options ?? []).to.not.include("reverse-numbers");
    });

    it("flat overhead board legends use hex-pointy glyphs, not polymatrix", () => {
        const game = new PunctGame(undefined, ["basic"]);
        const punct = game.graph.coords2algebraic(5, game.graph.midrow + 3);
        game.move(formatFromPiece(game.graph, "T", 0, punct), { trusted: true });
        const rep = game.render({
            view: "player",
            overview: false,
            display: [],
            userDisplay: [],
            altDisplay: "flat",
        });
        const flatKeys = Object.keys(rep.legend ?? {}).filter((k) => k.startsWith("F"));
        expect(flatKeys.length).to.be.greaterThan(0);
        for (const key of flatKeys) {
            const entry = rep.legend![key]!;
            const named =
                typeof entry === "object" &&
                entry !== null &&
                !Array.isArray(entry) &&
                "name" in entry &&
                (entry as { name: string }).name === "hex-pointy";
            const stacked =
                Array.isArray(entry) &&
                entry.length > 0 &&
                typeof entry[0] === "object" &&
                entry[0] !== null &&
                "name" in entry[0]! &&
                (entry[0] as { name: string }).name === "hex-pointy";
            expect(named || stacked, `legend ${key}`).to.equal(true);
            const hexGlyph = Array.isArray(entry) ? entry[0]! : entry;
            expect((hexGlyph as { scale?: number }).scale).to.equal(1.17);
        }
    });

    it("allocates a new piece id after reloading saved state", () => {
        const g = new PunctGame(undefined, ["basic"]);
        g.move("T@e6/d5/e5", { trusted: true });
        g.move("SE@g12/h12/i12", { trusted: true });
        const reloaded = new PunctGame(JSON.parse(JSON.stringify(g.state())) as Parameters<typeof PunctGame>[0], [
            "basic",
        ]);
        reloaded.move("T@l3/k3/k4", { trusted: true });
        const ids = reloaded.onBoard.map((p) => p.id);
        expect(new Set(ids).size).to.equal(ids.length);
        expect(ids).to.include("p3");
    });

    it("flat overhead draws every visible stack dot per cell", () => {
        const onBoard: PlacedPiece[] = [
            { id: "p1", code: "T", owner: 1, punct: "m2", orient: 4 },
            { id: "p2", code: "SE", owner: 2, punct: "g12", orient: 1 },
            { id: "p3", code: "T", owner: 2, punct: "l3", orient: 0 },
        ];
        const columns: Array<[string, StackDot[]]> = [
            ["m2", [{ pieceId: "p1", owner: 1, punct: true, level: 0 }]],
            ["m3", [{ pieceId: "p1", owner: 1, level: 0 }]],
            ["n2", [{ pieceId: "p1", owner: 1, level: 0 }]],
            ["g12", [{ pieceId: "p2", owner: 2, punct: true, level: 0 }]],
            ["h12", [{ pieceId: "p2", owner: 2, level: 0 }]],
            ["i12", [{ pieceId: "p2", owner: 2, level: 0 }]],
            ["l3", [{ pieceId: "p3", owner: 2, punct: true, level: 0 }]],
            ["k3", [{ pieceId: "p3", owner: 2, level: 0 }]],
            ["k4", [{ pieceId: "p3", owner: 2, level: 0 }]],
        ];
        const game = punctFromColumns(onBoard, columns);
        const rep = buildPunctRender(game, {
            view: "player",
            overview: false,
            display: [],
            userDisplay: [],
            altDisplay: "flat",
        });
        let onGrid = 0;
        for (const row of rep.pieces ?? []) {
            for (const col of row) {
                for (const k of col) {
                    if (typeof k === "string" && k.startsWith("F")) {
                        onGrid += 1;
                    }
                }
            }
        }
        expect(onGrid).to.equal(9);
        const bluePunct = rep.legend!["Fp3_l3"];
        expect(bluePunct).to.not.equal(undefined);
        const hex = Array.isArray(bluePunct) ? bluePunct[0] : bluePunct;
        expect((hex as { colour?: number }).colour).to.equal(2);
    });
});

describe("PÜNCT board fill", () => {
    it("highlights only the center zone with a single flood", () => {
        const game = new PunctGame(undefined, ["basic"]);
        const rep = buildPunctRender(game, { view: "player", overview: false, display: [], userDisplay: [] });
        expect(rep.board?.backFill).to.equal(undefined);
        const floods = (rep.board?.markers ?? []).filter((m) => m.type === "flood");
        expect(floods).to.have.length(1);
        expect(floods[0]!.opacity).to.equal(1);
        expect(floods[0]!.belowGrid).to.equal(true);
        expect(floods[0]!.points.length).to.equal(game.graph.centerZone.size);
        expect(rep.renderer).to.equal("isometric");
        expect(rep.board?.strokeWeight).to.equal(5);
    });

    it("flat view uses default stroke weight and still floods the center", () => {
        const game = new PunctGame(undefined, ["basic"]);
        const rep = buildPunctRender(game, {
            view: "player",
            overview: false,
            display: [],
            userDisplay: [],
            altDisplay: "flat",
        });
        expect(rep.renderer).to.equal(undefined);
        expect(rep.board?.strokeWeight).to.equal(undefined);
        const floods = (rep.board?.markers ?? []).filter((m) => m.type === "flood");
        expect(floods).to.have.length(1);
        expect(floods[0]!.points.length).to.equal(game.graph.centerZone.size);
    });
});
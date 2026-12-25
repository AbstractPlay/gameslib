import { assert, expect } from "chai";
import { addResource } from "../../src/i18n-node.js";
import { OrdoGame, gameApgamesEn } from "../../src/games/ordo";
import { GameFactory } from "../../src/games";
import { SPIELSTEIN_094A8DE8_MOVES } from "../fixtures/ordo/spielstein094a8de8";

function fixture(
    pieces: Array<[string, 1 | 2]>,
    currplayer: 1 | 2,
    variants: string[] = [],
): OrdoGame {
    const g = new OrdoGame(undefined, variants);
    const board = new Map(pieces);
    g.board = board;
    g.currplayer = currplayer;
    const top = g.stack[g.stack.length - 1]!;
    top.board = new Map(board);
    top.currplayer = currplayer;
    return g;
}

function singletonLegalDestinations(g: OrdoGame, from: string): Set<string> {
    const out = new Set<string>();
    for (let row = 0; row < 8; row++) {
        for (let col = 0; col < 10; col++) {
            const cell = OrdoGame.coords2algebraic(col, row);
            for (const m of [`${from}-${cell}`, `${from}x${cell}`]) {
                const v = g.validateMove(m);
                if (v.valid && v.complete === 1) {
                    out.add(cell);
                }
            }
        }
    }
    return out;
}

function expectComplete(g: OrdoGame, m: string): void {
    const v = g.validateMove(m);
    assert.equal(v.valid, true, v.message);
    expect(v.complete).to.equal(1);
}

function clickCell(g: OrdoGame, move: string, cell: string): ReturnType<OrdoGame["handleClick"]> {
    const [col, row] = OrdoGame.algebraic2coords(cell);
    return g.handleClick(move, row, col);
}

describe("Ordo rules", () => {
    before(() => {
        addResource("en");
    });

    it("exposes no-moves flag and empty public movelist", () => {
        const g = new OrdoGame();
        expect(OrdoGame.gameinfo.flags).to.include.members(["no-moves", "custom-randomization"]);
        expect(g.moves()).to.deep.equal([]);
        expect(g.findOneLegalMove()).to.be.a("string");
    });

    it("defaults to Classic rules without ordox variant", () => {
        const g = new OrdoGame();
        expect(g.variants).to.not.include("ordox");
        const v = g.validateMove("e3-e4");
        expect(v.valid).to.equal(true);
        expect(v.complete).to.equal(1);
    });

    it("GameFactory passes ordox variant", () => {
        const g = GameFactory("ordo", 2, ["ordox"]) as OrdoGame;
        expect(g).to.be.instanceOf(OrdoGame);
        expect(g.variants).to.include("ordox");
    });

    describe("move normalization", () => {
        it("canonicalizes diagonal ordo endpoints and left-cell destination", () => {
            const g = fixture([
                ["c2", 1], ["d2", 1], ["e2", 1],
                ["e6", 2], ["f6", 2],
            ], 1, ["ordox"]);
            expectComplete(g, "d2:e2-c3");
            const alt = g.validateMove("e2:d2-c3");
            assert.equal(alt.valid, true, alt.message);
            expect(alt.complete).to.equal(1);
            g.move("e2:d2-c3", { trusted: true });
            expect(g.lastmove).to.equal("d2:e2-c3");
            const g2 = fixture([
                ["c2", 1], ["d2", 1], ["e2", 1],
                ["e6", 2], ["f6", 2],
            ], 1, ["ordox"]);
            const r = clickCell(g2, "", "d2");
            assert.equal(r.valid, true, r.message);
            const mid = clickCell(g2, r.move, "e2");
            assert.equal(mid.valid, true, mid.message);
            const done = clickCell(g2, mid.move, "c3");
            assert.equal(done.valid, true, done.message);
            expect(done.move).to.equal("d2:e2-c3");
        });
    });

    describe("Classic", () => {
        it("rejects an ordo selection that cannot slide anywhere", () => {
            const pieces: Array<[string, 1 | 2]> = [];
            for (let col = 0; col < 10; col++) {
                pieces.push([OrdoGame.coords2algebraic(col, 1), 1]);
                pieces.push([OrdoGame.coords2algebraic(col, 0), 1]);
            }
            pieces.push(["a1", 2]);
            const g = fixture(pieces, 1);
            const v = g.validateMove("c7:g7");
            expect(v.valid).to.equal(false);
            expect(v.message).to.equal(gameApgamesEn.validation.ORDO_IMMOBILE);
        });

        it("allows a sideways singleton as a complete turn", () => {
            const g = fixture([
                ["e3", 1], ["f3", 1],
                ["d5", 2], ["e5", 2], ["f5", 2],
            ], 1);
            expectComplete(g, "e3-e4");
        });

        it("does not allow backward moves when connected", () => {
            const g = fixture([
                ["e3", 1], ["e4", 1], ["e5", 2],
            ], 1);
            const v = g.validateMove("e4-e3");
            expect(v.valid).to.equal(false);
        });

        it("vertical ordo cannot advance along the file (Classic)", () => {
            const g = fixture([
                ["e2", 1], ["e3", 1], ["e6", 2],
            ], 1);
            const v = g.validateMove("e2:e3-e4");
            expect(v.valid).to.equal(false);
        });

        it("does not treat diagonal ordo as legal Classic", () => {
            const g = fixture([
                ["d2", 1], ["e2", 1],
                ["e6", 2],
            ], 1);
            const v = g.validateMove("d2:e2-c3");
            expect(v.valid).to.equal(false);
        });

        it("complete ordo partial validates (click path)", () => {
            const g = fixture([
                ["c2", 1], ["d2", 1], ["e2", 1],
                ["a6", 2], ["b6", 2],
            ], 1);
            const sel = clickCell(g, "", "d2");
            assert.equal(sel.valid, true, sel.message);
            const ordo = clickCell(g, sel.move, "e2");
            assert.equal(ordo.valid, true, ordo.message);
            const done = clickCell(g, ordo.move, "d3");
            assert.equal(done.valid, true, done.message);
            expect(done.complete).to.equal(1);
            expect(done.move).to.equal("d2:e2-d3");
        });
    });

    describe("destination highlights", () => {
        it("render includes dots after singleton selection", () => {
            const g = fixture([
                ["e3", 1],
                ["d5", 2], ["e5", 2], ["f5", 2],
            ], 1);
            clickCell(g, "", "e3");
            const rep = g.render();
            const dots = rep.annotations?.find((a) => a.type === "dots");
            expect(dots).to.not.equal(undefined);
        });

        it("highlights every legal singleton destination from movesClassic", () => {
            const g = fixture([
                ["c2", 1], ["d2", 1], ["e2", 1],
                ["a6", 2], ["b6", 2],
            ], 1);
            const anchor = "d2";
            const legalDests = singletonLegalDestinations(g, anchor);
            clickCell(g, "", anchor);
            const cells = new Set(
                g.render().annotations?.find((a) => a.type === "dots")?.targets?.map((t) => OrdoGame.coords2algebraic(t.col, t.row)) ?? [],
            );
            for (const dest of legalDests) {
                expect(cells.has(dest), `missing dot on ${dest}`).to.equal(true);
            }
        });

        it("shows dots on friendly ordo partners with a legal slide", () => {
            const g = fixture([
                ["c2", 1], ["d2", 1], ["e2", 1],
                ["a6", 2], ["b6", 2],
            ], 1);
            clickCell(g, "", "c2");
            const cells = new Set(
                g.render().annotations?.find((a) => a.type === "dots")?.targets?.map((t) => OrdoGame.coords2algebraic(t.col, t.row)) ?? [],
            );
            expect(cells.has("d2")).to.equal(true);
            expect(cells.has("e2")).to.equal(true);
        });

        it("partial move (playground preview) syncs dots without moving pieces", () => {
            const g = fixture([
                ["e3", 1],
                ["d5", 2], ["e5", 2], ["f5", 2],
            ], 1);
            const preview = new OrdoGame(g.serialize());
            preview.move("e3", { partial: true, trusted: true });
            expect(preview.board.get("e3")).to.equal(1);
            const dots = preview.render().annotations?.find((a) => a.type === "dots");
            expect(dots).to.not.equal(undefined);
        });

        it("partial move syncs dots when validation runs (lab exploration path)", () => {
            const g = fixture([
                ["e3", 1],
                ["d5", 2], ["e5", 2], ["f5", 2],
            ], 1);
            const preview = new OrdoGame(g.serialize());
            preview.move("e3", { partial: true });
            const dots = preview.render().annotations?.find((a) => a.type === "dots");
            expect(dots).to.not.equal(undefined);
        });
    });

    describe("randomMove", () => {
        it("returns a complete legal Classic move", () => {
            const g = new OrdoGame();
            const m = g.randomMove();
            const v = g.validateMove(m);
            expect(v.valid).to.equal(true);
            expect(v.complete).to.equal(1);
        });
    });

    describe("Ordo X", () => {
        const x = ["ordox"];

        it("sideways-only move is incomplete (complete -1)", () => {
            const g = fixture([
                ["e3", 1],
                ["d5", 2], ["e5", 2], ["f5", 2],
            ], 1, x);
            const v = g.validateMove("e3-d3");
            assert.equal(v.valid, true, v.message);
            expect(v.complete).to.equal(-1);
            expect(v.message).to.equal(gameApgamesEn.validation.NEED_FORWARD);
        });

        it("accepts compound sideways then forward turns", () => {
            const g = fixture([
                ["c3", 1], ["d3", 1],
                ["d5", 2], ["e5", 2], ["f5", 2],
            ], 1, x);
            expectComplete(g, "d3:c3-c3,c3-c4");
        });

        it("never allows backward singleton moves", () => {
            const g = fixture([
                ["e3", 1], ["f4", 1], ["e6", 2], ["f6", 2],
            ], 1, x);
            const v = g.validateMove("f4-e3");
            expect(v.valid).to.equal(false);
        });

        it("vertical ordo may advance in single file", () => {
            const g = fixture([
                ["e2", 1], ["e3", 1], ["e6", 2],
            ], 1, x);
            expectComplete(g, "e2:e3-e3");
            g.move("e2:e3-e3", { trusted: true });
            expect(g.board.get("e3")).to.equal(1);
            expect(g.board.get("e4")).to.equal(1);
            expect(g.board.has("e2")).to.equal(false);
        });

        it("vertical ordo may advance one square when destination is occupied by the ordo", () => {
            const g = fixture([
                ["j7", 2], ["j6", 2],
                ["j3", 1],
            ], 2, x);
            expectComplete(g, "j7:j6-j6");
            g.move("j7:j6-j6", { trusted: true });
            expect(g.board.get("j6")).to.equal(2);
            expect(g.board.get("j5")).to.equal(2);
            expect(g.board.has("j7")).to.equal(false);
            const blocked = fixture([
                ["j7", 2], ["j6", 2], ["j5", 1],
                ["j3", 1],
            ], 2, x);
            const v = blocked.validateMove("j7:j6-j6");
            expect(v.valid).to.equal(false);
        });

        it("after sideways e3-g3, clicking g3 selects forward anchor (not reset)", () => {
            const boardPieces: Array<[string, 1 | 2]> = [
                ["c1", 1], ["d1", 1], ["g1", 1], ["a2", 1], ["b2", 1], ["c2", 1], ["d2", 1], ["e2", 1], ["f2", 1], ["g2", 1],
                ["i2", 1], ["j2", 1], ["a3", 1], ["b3", 1], ["e3", 1], ["i3", 1], ["j3", 1],
                ["h5", 1], ["h4", 1], ["h3", 1],
                ["c8", 2], ["d8", 2], ["g8", 2], ["h8", 2], ["a7", 2], ["b7", 2], ["c7", 2], ["d7", 2], ["f7", 2], ["g7", 2],
                ["h7", 2], ["i7", 2], ["j7", 2], ["a6", 2], ["b6", 2], ["e6", 2], ["f6", 2], ["i6", 2], ["j6", 2], ["d6", 2],
            ];
            const g = fixture(boardPieces, 1, x);
            const sel = clickCell(g, "", "e3");
            assert.equal(sel.valid, true, sel.message);
            const side = clickCell(fixture(boardPieces, 1, x), sel.move, "g3");
            assert.equal(side.valid, true, side.message);
            expect(side.move).to.equal("e3-g3");
            const anchor = clickCell(fixture(boardPieces, 1, x), side.move, "g3");
            assert.equal(anchor.valid, true, anchor.message);
            expect(anchor.move).to.equal("e3-g3,g3");
            expect(anchor.move).to.not.equal("");
        });

        it("sideways-only partial shows no dots until forward anchor is chosen", () => {
            const boardPieces: Array<[string, 1 | 2]> = [
                ["g1", 1], ["h1", 1], ["a2", 1], ["b2", 1], ["c2", 1], ["f2", 1], ["g2", 1], ["h2", 1], ["i2", 1], ["j2", 1],
                ["a3", 1], ["b3", 1], ["i3", 1], ["j3", 1], ["c4", 1], ["d4", 1], ["e4", 1], ["f4", 1], ["d2", 1], ["e2", 1],
                ["c8", 2], ["g8", 2], ["h8", 2], ["a7", 2], ["b7", 2], ["c7", 2], ["e7", 2], ["f7", 2], ["g7", 2], ["h7", 2], ["i7", 2],
                ["a6", 2], ["b6", 2], ["e6", 2], ["f6", 2], ["i6", 2], ["j6", 2], ["j5", 2], ["d6", 2], ["d5", 2],
            ];
            const g = fixture(boardPieces, 2, x);
            const side = clickCell(g, "d5", "i5");
            assert.equal(side.valid, true, side.message);
            const dots = g.render().annotations?.find((a) => a.type === "dots");
            expect(dots).to.equal(undefined);
        });

        it("click path builds forward ordo after sideways slide", () => {
            const boardPieces: Array<[string, 1 | 2]> = [
                ["g1", 1], ["h1", 1], ["a2", 1], ["b2", 1], ["c2", 1], ["f2", 1], ["g2", 1], ["h2", 1], ["i2", 1], ["j2", 1],
                ["a3", 1], ["b3", 1], ["i3", 1], ["j3", 1], ["c4", 1], ["d4", 1], ["e4", 1], ["f4", 1], ["d2", 1], ["e2", 1],
                ["c8", 2], ["g8", 2], ["h8", 2], ["a7", 2], ["b7", 2], ["c7", 2], ["e7", 2], ["f7", 2], ["g7", 2], ["h7", 2], ["i7", 2],
                ["a6", 2], ["b6", 2], ["e6", 2], ["f6", 2], ["i6", 2], ["j6", 2], ["j5", 2], ["d6", 2], ["d5", 2],
            ];
            const g = fixture(boardPieces, 2, x);
            const side = clickCell(g, "d5", "i5");
            assert.equal(side.valid, true, side.message);
            expect(side.move).to.equal("d5-i5");
            const anchor = clickCell(fixture(boardPieces, 2, x), side.move, "i6");
            assert.equal(anchor.valid, true, anchor.message);
            expect(anchor.move).to.equal("d5-i5,i6");
            const partner = clickCell(fixture(boardPieces, 2, x), anchor.move, "i5");
            assert.equal(partner.valid, true, partner.message);
            expect(partner.move).to.match(/^d5-i5,i[56]:i[56]$/);
            const fwdPartial = fixture(boardPieces, 2, x).validateMove(partner.move);
            assert.equal(fwdPartial.valid, true, fwdPartial.message);
            expect(fwdPartial.complete).to.equal(-1);
            expectComplete(fixture(boardPieces, 2, x), "d5-i5,i5:i6-i4");
        });

        it("compound forward ordo partial shows dots and accepts destination click", () => {
            const boardPieces: Array<[string, 1 | 2]> = [
                ["g1", 1], ["h1", 1], ["a2", 1], ["b2", 1], ["c2", 1], ["f2", 1], ["g2", 1], ["h2", 1], ["i2", 1], ["j2", 1],
                ["a3", 1], ["b3", 1], ["i3", 1], ["j3", 1], ["c4", 1], ["d4", 1], ["e4", 1], ["f4", 1], ["d2", 1], ["e2", 1],
                ["c8", 2], ["g8", 2], ["h8", 2], ["a7", 2], ["b7", 2], ["c7", 2], ["e7", 2], ["f7", 2], ["g7", 2], ["h7", 2], ["i7", 2],
                ["a6", 2], ["b6", 2], ["e6", 2], ["f6", 2], ["i6", 2], ["j6", 2], ["j5", 2], ["d6", 2], ["d5", 2],
            ];
            const g = fixture(boardPieces, 2, x);
            const step = clickCell(g, "d5", "i5");
            const partner = clickCell(g, step.move, "i7");
            assert.equal(partner.valid, true, partner.message);
            const dots = g.render().annotations?.find((a) => a.type === "dots")?.targets?.map((t) =>
                OrdoGame.coords2algebraic(t.col, t.row),
            ) ?? [];
            assert.isAbove(dots.length, 0, "expected slide destination dots");
            const dest = clickCell(g, partner.move, dots[0]!);
            assert.equal(dest.valid, true, dest.message);
            expect(dest.complete).to.equal(1);
            expect(dest.move).to.include("d5-i5");
        });

        it("typed compound partial responds to destination click", () => {
            const boardPieces: Array<[string, 1 | 2]> = [
                ["g1", 1], ["h1", 1], ["a2", 1], ["b2", 1], ["c2", 1], ["f2", 1], ["g2", 1], ["h2", 1], ["i2", 1], ["j2", 1],
                ["a3", 1], ["b3", 1], ["i3", 1], ["j3", 1], ["c4", 1], ["d4", 1], ["e4", 1], ["f4", 1], ["d2", 1], ["e2", 1],
                ["c8", 2], ["g8", 2], ["h8", 2], ["a7", 2], ["b7", 2], ["c7", 2], ["e7", 2], ["f7", 2], ["g7", 2], ["h7", 2], ["i7", 2],
                ["a6", 2], ["b6", 2], ["e6", 2], ["f6", 2], ["i6", 2], ["j6", 2], ["j5", 2], ["d6", 2], ["d5", 2],
            ];
            const g = fixture(boardPieces, 2, x);
            const typed = "d5-i5,i7:i5";
            const v = g.validateMove(typed);
            assert.equal(v.valid, true, v.message);
            const prime = clickCell(g, typed, "i7");
            assert.equal(prime.valid, true, prime.message);
            expect(prime.move).to.equal(typed);
            const dots = g.render().annotations?.find((a) => a.type === "dots")?.targets ?? [];
            assert.isAbove(dots.length, 0);
        });

        it("interim preview keeps sideways leg during compound forward ordo partial", () => {
            const boardPieces: Array<[string, 1 | 2]> = [
                ["g1", 1], ["h1", 1], ["a2", 1], ["b2", 1], ["c2", 1], ["f2", 1], ["g2", 1], ["h2", 1], ["i2", 1], ["j2", 1],
                ["a3", 1], ["b3", 1], ["i3", 1], ["j3", 1], ["c4", 1], ["d4", 1], ["e4", 1], ["f4", 1], ["d2", 1], ["e2", 1],
                ["c8", 2], ["g8", 2], ["h8", 2], ["a7", 2], ["b7", 2], ["c7", 2], ["e7", 2], ["f7", 2], ["g7", 2], ["h7", 2], ["i7", 2],
                ["a6", 2], ["b6", 2], ["e6", 2], ["f6", 2], ["i6", 2], ["j6", 2], ["j5", 2], ["d6", 2], ["d5", 2],
            ];
            const partner = clickCell(fixture(boardPieces, 2, x), "d5-i5", "i7");
            assert.equal(partner.valid, true, partner.message);
            const preview = fixture(boardPieces, 2, x);
            preview.move(partner.move, { partial: true, trusted: true });
            expect(preview.board.get("i5")).to.equal(2);
            expect(preview.board.has("d5")).to.equal(false);
            const dotCount = preview.render().annotations?.find((a) => a.type === "dots")?.targets?.length ?? 0;
            assert.isAbove(dotCount, 0, "partial preview render should include destination dots");
            const again = clickCell(fixture(boardPieces, 2, x), partner.move, "i7");
            assert.equal(again.valid, true, again.message);
            expect(again.move).to.equal(partner.move);
        });

        it("click path completes single-file step onto occupied ordo square", () => {
            const g = fixture([
                ["j7", 2], ["j6", 2],
                ["j3", 1],
            ], 2, x);
            const sel = clickCell(g, "", "j7");
            assert.equal(sel.valid, true, sel.message);
            const ordo = clickCell(g, sel.move, "j6");
            assert.equal(ordo.valid, true, ordo.message);
            const dotted = g.render().annotations?.find((a) => a.type === "dots")?.targets?.map((t) =>
                OrdoGame.coords2algebraic(t.col, t.row),
            ) ?? [];
            expect(dotted.includes("j6")).to.equal(true);
            const done = clickCell(g, ordo.move, "j6");
            assert.equal(done.valid, true, done.message);
            expect(done.complete).to.equal(1);
            expect(done.move).to.equal("j7:j6-j6");
        });

        it("horizontal ordo sideways along rank needs forward leg", () => {
            const g = fixture([
                ["d2", 1], ["e2", 1],
                ["e6", 2], ["f6", 2],
            ], 1, x);
            const side = g.validateMove("d2:e2-c2");
            assert.equal(side.valid, true, side.message);
            expect(side.complete).to.equal(-1);
            expect(side.message).to.equal(gameApgamesEn.validation.NEED_FORWARD);
            expectComplete(g, "d2:e2-c2,c2:d2-c3");
        });

        it("opening horizontal ordo can slide sideways (a3:b3 to c3)", () => {
            const g = new OrdoGame(undefined, x);
            const side = g.validateMove("a3:b3-c3");
            assert.equal(side.valid, true, side.message);
            expect(side.complete).to.equal(-1);
            const pick = clickCell(g, "", "a3");
            const pair = clickCell(g, pick.move, "b3");
            assert.equal(pair.valid, true, pair.message);
            expect(pair.move).to.equal("a3:b3");
            expect(pair.canrender).to.equal(true);
            const dest = clickCell(g, pair.move, "c3");
            assert.equal(dest.valid, true, dest.message);
            expect(dest.move).to.equal("a3:b3-c3");
        });

        it("after sideways leg, immobile forward ordo partial is rejected", () => {
            const g = new OrdoGame(undefined, x);
            g.move("a3:b3-c3", { partial: true });
            const partial = g.validateMove("a3:b3-c3,c3:f3");
            expect(partial.valid).to.equal(false);
            const anchor = clickCell(new OrdoGame(undefined, x), "a3:b3-c3", "c3");
            assert.equal(anchor.valid, true, anchor.message);
            expect(anchor.move).to.equal("a3:b3-c3,c3");
            const partner = clickCell(new OrdoGame(undefined, x), anchor.move, "f3");
            expect(partner.move).to.equal("a3:b3-c3,c3");
            const g2 = new OrdoGame(undefined, x);
            const ordo = clickCell(g2, "a3:b3-c3,c3", "d3");
            assert.equal(ordo.valid, true, ordo.message);
            expect(ordo.move).to.equal("a3:b3-c3,c3:d3");
            const dots = g2.render().annotations?.find((a) => a.type === "dots")?.targets?.map((t) =>
                OrdoGame.coords2algebraic(t.col, t.row),
            ) ?? [];
            expect(dots.includes("b4")).to.equal(false);
            expect(dots.includes("c4")).to.equal(true);
        });

        it("vertical ordo sideways perpendicular needs forward leg", () => {
            const g = fixture([
                ["e2", 1], ["e3", 1],
                ["e7", 2],
            ], 1, x);
            const side = g.validateMove("e2:e3-f2");
            assert.equal(side.valid, true, side.message);
            expect(side.complete).to.equal(-1);
            expectComplete(g, "e2:e3-f2,f2:f3-f4");
        });

        it("replays Spielstein Ordo X bot game #094a8de8 (full PGN)", () => {
            let g = new OrdoGame(undefined, x);
            for (let ply = 0; ply < SPIELSTEIN_094A8DE8_MOVES.length; ply++) {
                const raw = SPIELSTEIN_094A8DE8_MOVES[ply]!;
                const m = raw.toLowerCase().replace(/\s+/g, "");
                const v = g.validateMove(m);
                assert.equal(v.valid, true, `ply ${ply + 1} (${raw}): ${v.message}`);
                expect(v.complete).to.equal(1);
                g = g.move(m, { trusted: true }) as OrdoGame;
            }
            expect(g.gameover).to.equal(true);
            expect(g.winner).to.deep.equal([2]);
        });

        it("vertical ordo west slide uses rank alignment (spielstein i6:i7-g6 geometry)", () => {
            const g = fixture([["i6", 2], ["i7", 2], ["a1", 1]], 2, x);
            const side = g.validateMove("i7:i6-g6");
            assert.equal(side.valid, true, side.message);
            expect(side.complete).to.equal(-1);
            g.move("i7:i6-g6", { trusted: true });
            expect(g.lastmove).to.equal("i7:i6-g7");
            expect(g.board.get("g6")).to.equal(2);
            expect(g.board.get("g7")).to.equal(2);
            const g2 = fixture([["i6", 2], ["i7", 2], ["a1", 1]], 2, x);
            g2.move("i6:i7-g6", { trusted: true });
            expect(g2.board.get("g6")).to.equal(2);
            expect(g2.board.get("g7")).to.equal(2);
        });

        it("horizontal ordo may advance diagonally forward", () => {
            const g = fixture([
                ["c2", 1], ["d2", 1], ["e2", 1],
                ["e6", 2], ["f6", 2],
            ], 1, x);
            expectComplete(g, "d2:e2-c3");
            g.move("d2:e2-c3");
            expect(g.board.get("c3")).to.equal(1);
            expect(g.board.get("d3")).to.equal(1);
            expect(g.board.has("d2")).to.equal(false);
            expect(g.board.has("e2")).to.equal(false);
            expect(g.isConnected(1)).to.equal(true);
        });

        it("removes smaller subgroup without suffix after capture", () => {
            const g = fixture([
                ["e4", 1],
                ["d5", 2], ["e5", 2], ["f5", 2], ["j8", 2],
            ], 1, x);
            expectComplete(g, "e4xf5");
            g.move("e4xf5", { trusted: true });
            expect(g.board.has("j8")).to.equal(false);
            expect(g.isConnected(2)).to.equal(true);
        });

        it("groups split removals in one chat log line", () => {
            const g = fixture([
                ["e4", 1],
                ["a8", 2], ["b8", 2],
                ["j8", 2],
                ["d5", 2], ["e5", 2], ["f5", 2], ["f6", 2],
            ], 1, x);
            expectComplete(g, "e4xf5");
            g.move("e4xf5", { trusted: true });
            const stackTop = g.stack[g.stack.length - 1]!;
            const removes = stackTop._results.filter((r) => r.type === "remove");
            expect(removes).to.have.length(1);
            expect(removes[0]!.num).to.equal(3);
            const removeChat = g.chatLogEntries(["Alice", "Bob"]).flatMap((e) => e.lines)
                .filter((l) => (l.textKey ?? "").includes("REMOVE"));
            expect(removeChat).to.have.length(1);
        });

        it("requires drop suffix when largest subgroups tie", () => {
            const g = fixture([
                ["c2", 1],
                ["c3", 2], ["d3", 2], ["e3", 2],
            ], 1, x);
            const plain = g.validateMove("c2xd3");
            expect(plain.valid).to.equal(true);
            expect(plain.complete).to.equal(-1);
            expect(plain.message).to.equal(gameApgamesEn.validation.SPLIT_CHOICE);
            expectComplete(g, "c2xd3:c3");
            expectComplete(g, "c2xd3:e3");
            const bad = g.validateMove("c2xd3:d3");
            expect(bad.valid).to.equal(false);
        });

        it("partial preview slide-only leaves tied split groups on the board", () => {
            const pieces: Array<[string, 1 | 2]> = [
                ["c2", 1],
                ["c3", 2], ["d3", 2], ["e3", 2],
            ];
            const preview = fixture(pieces, 1, x);
            preview.move("c2xd3", { partial: true, trusted: true });
            expect(preview.board.has("c2")).to.equal(false);
            expect(preview.board.get("d3")).to.equal(1);
            expect(preview.board.get("c3")).to.equal(2);
            expect(preview.board.get("e3")).to.equal(2);
            const dropDots = preview.render().annotations?.find((a) => a.type === "dots")?.targets?.length ?? 0;
            assert.isAbove(dropDots, 0);
        });
    });
});
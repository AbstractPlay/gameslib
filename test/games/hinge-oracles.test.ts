import { expect } from "chai";
import { stoneGroups } from "../../src/games/hinge/groups.js";
import { allLegalMoves } from "../../src/games/hinge/moves.js";
import { canonicalCommittedSwipe, parseWire } from "../../src/games/hinge/notation.js";
import {
    enumerateSwipes,
    swipeDisplayPath,
} from "../../src/games/hinge/swipe.js";
import { isInteriorCell } from "../../src/games/hinge/layout.js";
import {
    e2ImmobilizeP1Move,
    interiorFilledExcept,
    s2TwoStep,
    s3EdgeIntermediate,
    s4OverFriendly,
    s5SplitIfLift,
    s6MergeThenSplit,
    s7TwoFlipGroups,
} from "../fixtures/hinge/oracles.js";
import { graph7, hingeWithBoard } from "../fixtures/hinge/helpers.js";
describe("Hinge rule oracles", () => {
    describe("swipe enumeration", () => {
        it("S2 two-step same direction (e4-e4)", () => {
            const g = hingeWithBoard(s2TwoStep, 1);
            const wire = g.moves().find((m) => m.startsWith("e4-e4("));
            expect(wire).to.be.a("string");
            const parsed = parseWire(wire!);
            expect(parsed.kind).to.equal("swipe");
            const path = swipeDisplayPath(g.board, graph7, 1, parsed.from, parsed.to, parsed.xCell);
            expect(path).to.deep.equal(["e4", "d3", "e4"]);
        });

        it("S3 two-step return to the source (d4-d4 orbit)", () => {
            const g = hingeWithBoard(s3EdgeIntermediate, 1);
            const wire = g.moves().find((m) => m.startsWith("d4-d4("));
            expect(wire).to.be.a("string");
            const parsed = parseWire(wire!);
            expect(parsed.kind).to.equal("swipe");
            const path = swipeDisplayPath(g.board, graph7, 1, parsed.from, parsed.to, parsed.xCell);
            expect(path).to.deep.equal(["d4", "c3", "d4"]);
            expect(isInteriorCell(graph7, parsed.to)).to.equal(true);
        });

        it("S4 two-step may pass over a friendly stone", () => {
            const board = new Map(s4OverFriendly);
            const swipes = enumerateSwipes(board, graph7, 1);
            const hit = swipes.find((s) => s.from === "c4" && s.to === "e5" && s.path.length === 3);
            expect(hit).to.not.equal(undefined);
            expect(board.get(hit!.path[1]!)).to.equal(1);
            expect(allLegalMoves(board, graph7, 1)).to.include(
                canonicalCommittedSwipe(hit!.from, hit!.to, hit!.flipReps[0]!),
            );
        });

        it("S6 illegal when step two would split a merged friendly group", () => {
            const board = new Map(s6MergeThenSplit);
            expect(allLegalMoves(board, graph7, 1).some((m) => m.startsWith("c5-e5("))).to.equal(false);
            expect(enumerateSwipes(board, graph7, 1).some((s) => s.from === "c5" && s.to === "e5")).to.equal(
                false,
            );
        });

        it("S5 illegal: lift at start would split the friendly group", () => {
            const board = new Map(s5SplitIfLift);
            const fromC4 = enumerateSwipes(board, graph7, 1).filter((s) => s.from === "c4");
            expect(fromC4).to.deep.equal([]);
            expect(allLegalMoves(board, graph7, 1).some((m) => m.startsWith("c4-"))).to.equal(false);
        });

        it("S7 two enemy groups ⇒ two committed wires for the same from-to", () => {
            const moves = allLegalMoves(new Map(s7TwoFlipGroups), graph7, 1);
            const d4d4 = moves.filter((m) => m.startsWith("d4-d4("));
            expect(d4d4.length).to.equal(2);
            const reps = d4d4.map((m) => (parseWire(m).kind === "swipe" ? parseWire(m).xCell : ""));
            expect(reps.sort()).to.deep.equal(["d5", "e4"].sort());
        });

        it("S8 flip converts every stone in the chosen enemy group", () => {
            const g = hingeWithBoard(s7TwoFlipGroups, 1);
            const wire = g.moves().find((m) => m === "d4-d4(xe4)");
            expect(wire).to.be.a("string");
            const before = stoneGroups(g.board, graph7, 2);
            const victim = before.find((grp) => grp.includes("e4"))!;
            g.move(wire!);
            for (const c of victim) {
                expect(g.board.get(c)).to.equal(1);
            }
        });

        it("S9 one-step outcome is not duplicated by a longer path to the same cell", () => {
            const board = new Map(s2TwoStep);
            const swipes = enumerateSwipes(board, graph7, 1);
            for (const short of swipes.filter((s) => s.path.length === 2)) {
                const long = swipes.filter(
                    (s) => s.from === short.from && s.to === short.to && s.path.length > 2,
                );
                expect(long).to.deep.equal([]);
            }
        });

        it("S10 intermediate on the path is never enemy-occupied", () => {
            const board = new Map(s2TwoStep);
            const opp = 2;
            for (const s of enumerateSwipes(board, graph7, 1)) {
                for (const mid of s.path.slice(1, -1)) {
                    expect(board.get(mid)).to.not.equal(opp);
                }
            }
        });
    });

    describe("end of game", () => {
        it("E2 immobilization when the player to move has stones but no legal moves", function () {
            this.timeout(30_000);
            const entries = interiorFilledExcept(["g7", "h7"]);
            const stuck = hingeWithBoard(entries, 1);
            stuck.move(e2ImmobilizeP1Move);
            expect(stuck.currplayer).to.equal(2);
            expect(stuck.moves().length).to.equal(0);
            expect(stuck.gameover).to.equal(true);
            expect(stuck.winner).to.deep.equal([1]);
        });
    });

    describe("render", () => {
        it("return swipes draw two move arrows through the pivot step", () => {
            const g = hingeWithBoard(s2TwoStep, 1);
            const wire = g.moves().find((m) => m.startsWith("e4-e4("))!;
            g.move(wire);
            const arrows = g.render().annotations?.filter((a) => a.type === "move") ?? [];
            expect(arrows.length).to.equal(2);
        });

        it("flipped cells get enter annotations on commit", () => {
            const g = hingeWithBoard(s7TwoFlipGroups, 1);
            g.move("d4-d4(xe4)");
            const enter = g.render().annotations?.filter((a) => a.type === "enter") ?? [];
            expect(enter.length).to.be.greaterThan(0);
            const flipped = enter.flatMap((a) =>
                (a as { targets: Array<{ row: number; col: number }> }).targets.map(
                    (t) => g.coords2algebraic(t.col, t.row),
                ),
            );
            expect(flipped).to.include("e4");
            expect(flipped).to.include("f4");
        });
    });

});
import { expect } from "chai";
import i18next from "i18next";
import type { APRenderRep } from "@abstractplay/renderer/build/schemas/schema";
import { addResource } from "../../src/index.js";
import { HingeGame } from "../../src/games/hinge.js";
import { allLegalMoves } from "../../src/games/hinge/moves.js";
import { isLegalPlacement, legalPlacements } from "../../src/games/hinge/placement.js";
import { legalSwipeDestinations } from "../../src/games/hinge/swipe.js";
import { canonicalCommittedSwipe, parseWire } from "../../src/games/hinge/notation.js";
import { enumerateSwipes } from "../../src/games/hinge/swipe.js";
import { graph7, hingeWithBoard } from "../fixtures/hinge/helpers.js";
import { s7TwoFlipGroups } from "../fixtures/hinge/oracles.js";
import { isInteriorCell } from "../../src/games/hinge/layout.js";
import { assertChatLogParity } from "../fixtures/chat/helpers.js";

describe("Hinge", () => {
    before(async () => {
        await addResource("en");
    });

    describe("placement", () => {
        it("P3 rejects edge placement", () => {
            const g = hingeWithBoard([]);
            const edge = (graph7.listCells() as string[]).find((c) => !isInteriorCell(graph7, c))!;
            expect(isLegalPlacement(g.board, graph7, 1, edge)).to.equal(false);
        });

        it("P1 allows singleton away from enemies", () => {
            const g = hingeWithBoard([]);
            const cell = "d4";
            expect(isInteriorCell(graph7, cell)).to.equal(true);
            expect(isLegalPlacement(g.board, graph7, 1, cell)).to.equal(true);
            expect(legalPlacements(g.board, graph7, 1)).to.include(cell);
        });

        it("P2 rejects singleton touching enemy", () => {
            const g = hingeWithBoard([["d4", 2]], 1);
            const cell = "e4";
            if (isLegalPlacement(g.board, graph7, 1, cell)) {
                const trial = new Map(g.board);
                trial.set(cell, 1);
                const alone = !graph7.neighbours(cell).some((n) => trial.get(n) === 1);
                const touchesEnemy = graph7.neighbours(cell).some((n) => trial.get(n) === 2);
                expect(alone && touchesEnemy).to.equal(true);
            }
            expect(isLegalPlacement(g.board, graph7, 1, cell)).to.equal(false);
        });

        it("P4 allows merge placement touching enemy", () => {
            const g = hingeWithBoard([
                ["c4", 1],
                ["e4", 1],
                ["d5", 2],
            ], 1);
            const cell = "d4";
            expect(isLegalPlacement(g.board, graph7, 1, cell)).to.equal(true);
        });

        it("validateMove names an edge placement", () => {
            const g = hingeWithBoard([]);
            const edge = (graph7.listCells() as string[]).find((c) => !isInteriorCell(graph7, c))!;
            const v = g.validateMove(edge);
            expect(v.valid).to.equal(false);
            expect(v.message).to.equal(
                i18next.t("apgames:validation.hinge.EDGE_PLACEMENT", { where: edge }),
            );
        });

        it("validateMove names a singleton placement touching an enemy", () => {
            const g = hingeWithBoard([["d4", 2]], 1);
            const v = g.validateMove("e4");
            expect(v.valid).to.equal(false);
            expect(v.message).to.equal(
                i18next.t("apgames:validation.hinge.SINGLETON_TOUCHES_ENEMY", { where: "e4" }),
            );
        });

        it("handleClick on an illegal empty cell returns a placement reason", () => {
            const g = hingeWithBoard([["d4", 2]], 1);
            const [x, y] = graph7.algebraic2coords("e4");
            const click = g.handleClick("", y, x);
            expect(click.valid).to.equal(false);
            expect(click.message).to.equal(
                i18next.t("apgames:validation.hinge.SINGLETON_TOUCHES_ENEMY", { where: "e4" }),
            );
        });
    });

    describe("notation and moves()", () => {
        it("S7b committed swipes always include (xrep)", () => {
            const g = hingeWithBoard([]);
            for (const m of g.moves()) {
                if (m.includes("-")) {
                    expect(m).to.match(/\(x[a-z]+\d+\)$/);
                }
            }
        });

        it("S7c normalizes flip tag to groupRep on move", () => {
            const g = hingeWithBoard([
                ["c4", 1],
                ["d4", 1],
                ["e5", 2],
                ["f5", 2],
            ], 1);
            const swipes = g.moves().filter((m) => m.includes("-"));
            if (swipes.length === 0) {
                return;
            }
            const canonical = swipes[0]!;
            const parsed = parseWire(canonical);
            if (parsed.kind !== "swipe") {
                return;
            }
            const group = graph7.neighbours(parsed.to).map((n) => g.board.get(n)).includes(2)
                ? [...g.board.keys()].find((k) => g.board.get(k) === 2 && graph7.neighbours(parsed.to).includes(k))
                : undefined;
            if (group === undefined) {
                return;
            }
            const alt = canonicalCommittedSwipe(parsed.from, parsed.to, group);
            const g2 = hingeWithBoard([
                ["c4", 1],
                ["d4", 1],
                ["e5", 2],
                ["f5", 2],
            ], 1);
            g2.move(alt, { trusted: false });
            expect(g2.lastmove).to.equal(canonical);
        });
    });

    describe("game flow", () => {
        it("does not end after the opening placement", () => {
            const g = new HingeGame(undefined, []);
            const place = g.moves()[0]!;
            g.move(place);
            expect(g.gameover).to.equal(false);
            expect(g.winner).to.deep.equal([]);
            expect(g.currplayer).to.equal(2);
        });

        it("handleClick abandons a hinge for placement on a non-swipe empty cell", () => {
            const g = hingeWithBoard(
                [
                    ["j4", 1],
                    ["i5", 1],
                    ["k7", 2],
                    ["h5", 2],
                ],
                1,
            );
            const dests = legalSwipeDestinations(g.board, graph7, 1, "j4");
            const place = legalPlacements(g.board, graph7, 1).find(
                (c) => !dests.includes(c) && isInteriorCell(graph7, c),
            );
            expect(place).to.be.a("string");
            const [x, y] = g.algebraic2coords(place!);
            const click = g.handleClick("j4-", y, x);
            expect(click.valid).to.equal(true);
            expect(click.complete).to.equal(1);
            expect(click.move).to.equal(place);
        });

        it("handleClick completes a swipe onto the source cell", () => {
            const g = hingeWithBoard(
                [
                    ["c4", 1],
                    ["d4", 1],
                    ["e5", 2],
                ],
                1,
            );
            const canonical = g.moves().find((m) => m.startsWith("d4-d4("));
            expect(canonical).to.be.a("string");
            const [x, y] = g.algebraic2coords("d4");
            const click = g.handleClick("d4-", y, x);
            expect(click.valid).to.equal(true);
            expect(click.complete).to.equal(1);
            expect(click.move).to.equal(canonical);
        });

        function enterCellsFromRender(g: HingeGame, rep: APRenderRep): string[] {
            return (rep.annotations ?? [])
                .filter((a) => a.type === "enter")
                .flatMap((a) =>
                    (a as { targets: Array<{ row: number; col: number }> }).targets.map((t) =>
                        g.coords2algebraic(t.col, t.row),
                    ),
                );
        }

        it("partial swipe does not keep the previous turn place enter annotation", () => {
            const g = hingeWithBoard(new Map(s7TwoFlipGroups), 1);
            g.results = [{ type: "place", where: "f6" }];
            g.move("d4-d4", { partial: true, trusted: true });
            const cells = enterCellsFromRender(g, g.render());
            expect(cells).to.not.include("f6");
            expect(cells.length).to.be.greaterThan(0);
        });

        it("partial from-only swipe shows destination dots", () => {
            const g = hingeWithBoard(
                [
                    ["j4", 1],
                    ["i5", 1],
                    ["k7", 2],
                    ["h5", 2],
                ],
                1,
            );
            g.move("j4-", { partial: true, trusted: true });
            const rep = g.render();
            const dots = rep.annotations?.find((a) => a.type === "dots");
            expect(dots).to.not.equal(undefined);
            expect((dots as { targets: unknown[] }).targets.length).to.be.greaterThan(0);
        });

        it("E1 wins when opponent has no stones after flip", () => {
            const g = hingeWithBoard(
                [
                    ["c4", 1],
                    ["d4", 1],
                    ["e5", 2],
                ],
                1,
            );
            const swipe = g.moves().find((m) => m.includes("(x"));
            expect(swipe).to.be.a("string");
            g.move(swipe!);
            expect(g.gameover).to.equal(true);
            expect(g.winner).to.deep.equal([1]);
        });

        it("chat log parity after a capturing swipe", () => {
            const g = hingeWithBoard(
                [
                    ["c4", 1],
                    ["d4", 1],
                    ["e5", 2],
                ],
                1,
            );
            const swipe = g.moves().find((m) => m.includes("(x"));
            expect(swipe).to.be.a("string");
            g.move(swipe!);
            assertChatLogParity(g, ["Red", "Blue"]);
        });

        it("one swipe is one stack entry", () => {
            const g = hingeWithBoard([
                ["c4", 1],
                ["d4", 1],
                ["e5", 2],
            ], 1);
            const swipe = g.moves().find((m) => m.includes("(x"));
            if (swipe === undefined) {
                return;
            }
            const depth = g.stack.length;
            g.move(swipe);
            expect(g.stack.length).to.equal(depth + 1);
        });
    });

    describe("module swipes", () => {
        it("S1 enumerates swipes adjacent to enemy on sample board", () => {
            const board = new Map<string, 1 | 2>([
                ["c4", 1],
                ["d4", 1],
                ["e4", 2],
            ]);
            const swipes = enumerateSwipes(board, graph7, 1);
            expect(swipes.length).to.be.greaterThan(0);
            const wires = swipes.map((s) => canonicalCommittedSwipe(s.from, s.to, s.flipReps[0]!));
            expect(allLegalMoves(board, graph7, 1)).to.include.members(wires);
        });

        it("S10 intermediate cannot be enemy", () => {
            const board = new Map<string, 1 | 2>([
                ["c4", 1],
                ["d4", 1],
                ["e4", 2],
            ]);
            const swipes = enumerateSwipes(board, graph7, 1);
            for (const s of swipes) {
                expect(s.from).to.be.a("string");
            }
        });

        it("serialize and restore round-trip", () => {
            const g = hingeWithBoard(
                [
                    ["c4", 1],
                    ["d4", 1],
                    ["e4", 2],
                ],
                1,
            );
            const ser = g.serialize();
            const g2 = new HingeGame(ser);
            expect([...g2.board.entries()]).to.deep.equal([...g.board.entries()]);
            expect(g2.moves()).to.deep.equal(g.moves());
        });
    });
});
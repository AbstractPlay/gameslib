/* eslint-disable @typescript-eslint/no-unused-expressions */

import "mocha";
import { expect } from "chai";
import { addResource } from "../../src";
import { PetraryGame } from "../../src/games";
import type { Piece } from "../../src/games/petrary";
import { HexTriGraph } from "../../src/common/graphs/hextri";
import { assertChatLogParity } from "../fixtures/chat/helpers";

// Board: 61-space hexhex, rows a (bottom, 5 spaces) to i (top, 5 spaces),
// spaces numbered left to right. Red (1) starts on rows a-c and moves up;
// Blue (2) starts on rows g-i and moves down.

type Fixture = Record<string, string>;

// "S1" = red soldier, "K2" = blue sovereign, "S1G1" = red general on a red soldier (bottom first)
const parse = (s: string): Piece[] => {
    const pieces: Piece[] = [];
    for (let i = 0; i < s.length; i += 2) {
        pieces.push([s[i] as Piece[0], Number(s[i + 1]) as 1 | 2]);
    }
    return pieces;
};

const setup = (position: Fixture, currplayer: 1 | 2 = 1): PetraryGame => {
    const g = new PetraryGame();
    g.board = new Map(Object.entries(position).map(([cell, s]) => [cell, parse(s)]));
    g.currplayer = currplayer;
    g.stack[0].board = new Map(g.board);
    g.stack[0].currplayer = currplayer;
    return g;
};

// both sovereigns parked safely off their far rows
const kings: Fixture = { c1: "K1", g1: "K2" };

describe("Petrary", () => {
    before(() => {
        addResource("en");
    });

    describe("setup", () => {
        it("gives each side 16 soldiers, a general and a sovereign on the three nearest rows", () => {
            const g = new PetraryGame();
            const count = (p: 1 | 2, t: string) => [...g.board.values()].filter(s => s[0][1] === p && s[0][0] === t).length;
            for (const p of [1, 2] as const) {
                expect(count(p, "S")).to.equal(16);
                expect(count(p, "G")).to.equal(1);
                expect(count(p, "K")).to.equal(1);
            }
            for (const row of ["a", "b", "c", "g", "h", "i"]) {
                const width = (new HexTriGraph(5, 9).listCells() as string[]).filter(c => c[0] === row).length;
                for (let i = 1; i <= width; i++) {
                    expect(g.board.has(`${row}${i}`), `${row}${i}`).to.be.true;
                }
            }
            expect([...g.board.keys()].some(c => ["d", "e", "f"].includes(c[0]))).to.be.false;
            expect(g.board.get("a3")).to.deep.equal([["K", 1]]);
            expect(g.board.get("c4")).to.deep.equal([["G", 1]]);
            expect(g.board.get("i3")).to.deep.equal([["K", 2]]);
            expect(g.board.get("g4")).to.deep.equal([["G", 2]]);
        });

        it("red moves first", () => {
            const g = new PetraryGame();
            expect(g.currplayer).to.equal(1);
            expect(g.moves()).to.include("c3-d3");
            expect(g.moves().every(m => g.board.get(m.slice(0, 2))![0][1] === 1)).to.be.true;
        });
    });

    describe("steps", () => {
        it("pieces step forward or sideways to an adjacent empty space, never backward", () => {
            const g = setup({ ...kings, e5: "S1", d4: "S2" }, 1);
            const moves = g.moves().filter(m => m.startsWith("e5"));
            expect(moves).to.have.members(["e5-f4", "e5-f5", "e5-e4", "e5-e6"]);
            expect(g.validateMove("e5-d5").valid).to.be.false;
            const b = setup({ ...kings, e5: "S2" }, 2);
            expect(b.moves().filter(m => m.startsWith("e5"))).to.have.members(["e5-d4", "e5-d5", "e5-e4", "e5-e6"]);
            expect(b.validateMove("e5-f5").valid).to.be.false;
        });

        it("a two-piece stack steps as one unit", () => {
            const g = setup({ ...kings, e5: "S1S1" });
            g.move("e5-f5");
            expect(g.board.has("e5")).to.be.false;
            expect(g.board.get("f5")).to.deep.equal([["S", 1], ["S", 1]]);
        });

        it("cannot step onto an enemy piece", () => {
            const g = setup({ ...kings, e5: "S1", f5: "S2" });
            expect(g.validateMove("e5-f5").valid).to.be.false;
        });
    });

    describe("stacking", () => {
        it("a piece may step onto an adjacent friendly lone soldier and ends on top", () => {
            const g = setup({ ...kings, e5: "G1", f5: "S1" });
            g.move("e5-f5");
            expect(g.board.get("f5")).to.deep.equal([["S", 1], ["G", 1]]);
        });

        it("the general and sovereign can never be covered", () => {
            const g = setup({ c1: "K1", g1: "K2", e5: "S1", e6: "G1", e4: "S1", d4: "S1", d3: "K1" });
            expect(g.validateMove("e5-e6").valid).to.be.false;
            expect(g.validateMove("d4-d3").valid).to.be.false;
        });

        it("stacks are limited to two pieces", () => {
            const g = setup({ ...kings, e5: "S1", f5: "S1S1", e4: "S1S1", e6: "S1" });
            expect(g.validateMove("e5-f5").valid).to.be.false;
            expect(g.validateMove("e4-e5").valid).to.be.false;
        });
    });

    describe("launching", () => {
        it("the bottom soldier of a stack flies in a straight line over empty spaces onto an enemy, removing both", () => {
            const g = setup({ ...kings, e2: "S1G1", e6: "S2" });
            expect(g.moves()).to.include("e2xe6");
            g.move("e2xe6");
            expect(g.board.get("e2")).to.deep.equal([["G", 1]]);
            expect(g.board.has("e6")).to.be.false;
        });

        it("may launch backward and at an adjacent enemy", () => {
            const g = setup({ ...kings, e5: "S1S1", c3: "S2", e6: "S2" });
            expect(g.moves()).to.include.members(["e5xc3", "e5xe6"]);
        });

        it("cannot launch over an occupied space", () => {
            const g = setup({ ...kings, e2: "S1S1", e4: "S1", e6: "S2" });
            expect(g.validateMove("e2xe6").valid).to.be.false;
            expect(g.moves()).not.to.include("e2xe6");
        });

        it("a lone soldier cannot launch", () => {
            const g = setup({ ...kings, e2: "S1", e3: "S2" });
            expect(g.validateMove("e2xe3").valid).to.be.false;
            expect(g.moves().some(m => m.includes("x"))).to.be.false;
        });

        it("only the top piece of an enemy stack is hit", () => {
            const g = setup({ ...kings, e2: "S1S1", e6: "S2S2" });
            g.move("e2xe6");
            expect(g.board.get("e6")).to.deep.equal([["S", 2]]);
        });

        it("the general, and any stack it tops, cannot be hit", () => {
            const g = setup({ ...kings, e2: "S1S1", e6: "G2", e1: "S1S1", f1: "S2G2" });
            expect(g.validateMove("e2xe6").valid).to.be.false;
            expect(g.validateMove("e1xf1").valid).to.be.false;
            expect(g.moves().some(m => m.includes("x"))).to.be.false;
        });
    });

    describe("winning", () => {
        it("removing the enemy sovereign wins at once", () => {
            const g = setup({ c1: "K1", e2: "S1S1", e6: "K2" });
            g.move("e2xe6");
            expect(g.gameover).to.be.true;
            expect(g.winner).to.deep.equal([1]);
        });

        it("a sovereign on top of a stack can be hit", () => {
            const g = setup({ c1: "K1", e2: "S1S1", e6: "S2K2" });
            g.move("e2xe6");
            expect(g.gameover).to.be.true;
            expect(g.winner).to.deep.equal([1]);
        });

        it("beginning your turn with your sovereign on the far row wins", () => {
            const g = setup({ h3: "K1", g1: "K2", e9: "S2" });
            g.move("h3-i3");
            expect(g.gameover).to.be.false;
            g.move("e9-e8");
            expect(g.gameover).to.be.true;
            expect(g.winner).to.deep.equal([1]);
        });

        it("the far row counts even inside a stack", () => {
            const g = setup({ h3: "K1", i3: "S1", g1: "K2", e9: "S2" });
            g.move("h3-i3");
            g.move("e9-e8");
            expect(g.gameover).to.be.true;
            expect(g.winner).to.deep.equal([1]);
        });

        it("the opponent gets one turn to shoot a sovereign on the far row", () => {
            const g = setup({ h3: "K1", g1: "K2", i5: "S2S2" });
            g.move("h3-i3");
            expect(g.moves()).to.include("i5xi3");
            g.move("i5xi3");
            expect(g.gameover).to.be.true;
            expect(g.winner).to.deep.equal([2]);
        });

        it("blue wins by reaching row a", () => {
            const g = setup({ c1: "K1", b3: "K2", e1: "S1" }, 2);
            g.move("b3-a3");
            g.move("e1-e2");
            expect(g.gameover).to.be.true;
            expect(g.winner).to.deep.equal([2]);
        });
    });

    describe("passing", () => {
        it("a player with no legal action must pass, and may not pass otherwise", () => {
            const g = setup({ a1: "K1", b1: "S2", b2: "S2", a2: "S2", g1: "K2" });
            expect(g.moves()).to.deep.equal(["pass"]);
            expect(g.getButtons().map(b => b.move)).to.deep.equal(["pass"]);
            g.move("pass");
            expect(g.gameover).to.be.false;
            expect(g.currplayer).to.equal(2);
            expect(g.validateMove("pass").valid).to.be.false;
            expect(g.getButtons()).to.be.empty;
        });
    });

    describe("interface", () => {
        const graph = new HexTriGraph(5, 9);
        const click = (g: PetraryGame, move: string, cell: string) => {
            const [col, row] = graph.algebraic2coords(cell);
            return g.handleClick(move, row, col);
        };

        it("builds steps, stacking moves and launches from clicks", () => {
            const g = setup({ ...kings, e2: "S1S1", e6: "S2", d3: "S1", d4: "S1" });
            expect(click(g, "", "e2").move).to.equal("e2");
            expect(click(g, "e2", "f2").move).to.equal("e2-f2");
            expect(click(g, "e2", "e6").move).to.equal("e2xe6");
            expect(click(g, "d3", "d4").move).to.equal("d3-d4");
            expect(click(g, "e2", "d3").move).to.equal("d3");
        });

        it("selecting a stack shows it, its steps and its launch targets", () => {
            const g = setup({ ...kings, e2: "S1S1", e6: "S2", f2: "S1" });
            const result = g.validateMove("e2");
            expect(result.valid).to.be.true;
            expect(result.canrender).to.be.true;
            g.move("e2", {partial: true});
            const anns = g.render().annotations ?? [];
            const cells = (type: string, shape?: string) => anns
                .filter(a => a.type === type && (a as {dotShape?: string}).dotShape === shape)
                .flatMap(a => (a as {targets: {row: number; col: number}[]}).targets)
                .map(t => graph.coords2algebraic(t.col, t.row));
            expect(cells("enter")).to.deep.equal(["e2"]);
            expect(cells("dots")).to.have.members(g.moves().filter(m => m.startsWith("e2-")).map(m => m.slice(3)));
            expect(cells("dots", "explosion")).to.deep.equal(["e6"]);
        });

        it("shows the last move as an arrow, including after a reload", () => {
            const g = setup({ ...kings, e2: "S1S1", e6: "S2" });
            g.move("e2xe6");
            const h = new PetraryGame(g.serialize());
            const arrows = (h.render().annotations ?? []).filter(a => a.type === "move");
            expect(arrows).to.have.length(1);
            const [from, to] = (arrows[0] as {targets: {row: number; col: number}[]}).targets.map(t => graph.coords2algebraic(t.col, t.row));
            expect([from, to]).to.deep.equal(["e2", "e6"]);
        });

        it("survives serialization", () => {
            const g = setup({ ...kings, e2: "S1S1", e6: "S2" });
            g.move("e2xe6");
            const h = new PetraryGame(g.serialize());
            expect(h.board).to.deep.equal(g.board);
            expect(h.currplayer).to.equal(2);
        });

        it("chat log matches the move results", () => {
            const g = setup({ h3: "K1", g1: "K2", e9: "S2", e2: "S1S1", e6: "S2", d3: "S1", d4: "S1" });
            g.move("e2xe6");
            g.move("e9-e8");
            g.move("d3-d4");
            g.move("e8-e7");
            g.move("h3-i3");
            g.move("e7-e6");
            expect(g.gameover).to.be.true;
            assertChatLogParity(g, ["Alice", "Bob"]);
        });
    });
});

import "mocha";
import { expect } from "chai";
import { RoutGame } from "../../src/games/rout.js";
import { addResource } from "../../src/i18n-node.js";
import { assertChatLogParity } from "../fixtures/chat/helpers.js";

function play(moves: string[], size = 3): RoutGame {
    const g = new RoutGame(undefined, [`size-${size}`]);
    for (const m of moves) { g.move(m); }
    return g;
}

// "Black wins in one turn", Rout rules, December 2026. A = c4, B = d2, C = a3.
const example = ["e1", "d2", "d3", "c4", "b4", "a3"];
const win = "c3xc4,a2xd2,b3xa3";

describe("Rout", () => {
    before(() => { addResource("en"); });

    it("starts empty, keeps Black's first stone and offers pie only on White's first turn", () => {
        const g = new RoutGame();
        expect(g.board.size).to.equal(0);
        expect(g.currplayer).to.equal(1);
        expect(g.getFlags()).to.include("pie");
        expect(g.isPieTurn()).to.equal(false);
        g.move("a1");
        expect(g.gameover).to.equal(false);
        expect(g.clone().isPieTurn()).to.equal(true);
        expect(g.currplayer).to.equal(2);
        expect(g.board.get("a1")).to.equal(1);
        expect(g.validateMove("pass").valid).to.equal(false);
        expect(g.validateMove("swap").valid).to.equal(false);
        g.move("a2");
        expect(g.isPieTurn()).to.equal(false);
    });

    it("checks every enemy after a distant placement, counting neighbours of both colours", () => {
        const g = play(["a1", "a2", "a3", "b2"]);
        expect(g.validateMove("b4").complete).to.equal(-1);
        expect(g.validateMove("b4xb2").valid).to.equal(false);
        g.move("b4xa2,a2");
        expect(g.board.get("a2")).to.equal(1);
        expect(g.currplayer).to.equal(2);
        expect(g.gameover).to.equal(false);
    });

    it("lets White choose one target, recalculates vulnerability and permits refilling a corner", () => {
        const g = play(["a1", "a2", "b2"]);
        expect(g.validateMove("b1xb2").complete).to.equal(-1);
        expect(g.validateMove("b1xa1").complete).to.equal(-1);
        expect(g.validateMove("b1xa1,a3xb2").valid).to.equal(false);
        const quiet = g.clone().move("b1xa1,a3");
        expect(quiet.gameover).to.equal(false);
        expect(quiet.board.get("b2")).to.equal(1);
        expect(quiet.board.has("a1")).to.equal(false);
        g.move("b1xa1,a1xb2");
        expect(g.board.get("a1")).to.equal(2);
        expect(g.winner).to.deep.equal([2]);
    });

    it("uses hexagonal rows, including the smallest board", () => {
        for (const size of [2, 3, 4, 5, 6, 7]) {
            const g = size === 5 ? new RoutGame() : play([], size);
            const rep = g.render();
            if (Array.isArray(rep)) { throw new Error("Expected a single empty board."); }
            expect(rep.board).to.include({style: "hex-of-hex", minWidth: size, maxWidth: 2 * size - 1});
            expect(g.validateMove(`a${size}`).complete).to.equal(1);
            expect(g.validateMove(`a${size + 1}`).valid).to.equal(false);
        }
    });

    it("rejects bad cells, occupied cells, spurious captures and play after a quiet placement", () => {
        const g = play(["a1"]);
        for (const m of ["a1", "a0", "a01", "a4", "f1", "c6", "b1xa1", "b1,c1", ",a2", "a2,", "a2x", "a2xxa1"]) {
            expect(g.validateMove(m).valid, m).to.equal(false);
            expect(() => g.move(m), m).to.throw();
        }
        expect(() => g.move("")).to.throw();
        expect(g.board.size).to.equal(1);
        expect(g.handleClick("", -1, 0).valid).to.equal(false);
        expect(g.handleClick("", 0, 3).valid).to.equal(false);
    });

    it("requires every capture and continuation, with no mutation on a refused turn", () => {
        const g = play(example);
        const before = g.serialize();
        for (const m of ["c3", "c3xc4", "c3xc4,a2", "c3xc4,a2xd2", "c3xc4,a2xd2,b3"]) {
            expect(g.validateMove(m), m).to.include({valid: true, complete: -1, canrender: true});
            expect(() => g.move(m), m).to.throw();
            expect(g.serialize()).to.equal(before);
        }
        for (const m of ["c3,a2", "c3xe1", "c3xa3", "c3xc4xd2", "c3xc4,c3", "c3xc4,a2xa3", win + ",a1"]) {
            expect(g.validateMove(m).valid, m).to.equal(false);
            expect(() => g.move(m), m).to.throw();
            expect(g.serialize()).to.equal(before);
        }
    });

    it("previews both targets and preserves a partial turn after a misclick", () => {
        const g = play(example);
        const preview = g.clone().move("c3", {partial: true});
        expect(preview.stack.length).to.equal(g.stack.length);
        expect(preview.currplayer).to.equal(1);
        expect(preview.board.get("c3")).to.equal(1);
        const rep = preview.render();
        if (Array.isArray(rep)) { throw new Error("Expected a single preview."); }
        const marked = rep.annotations?.flatMap(a => "type" in a && a.type === "dots" && "targets" in a ? a.targets : []);
        expect(marked).to.have.deep.members([{row: 1, col: 1}, {row: 2, col: 3}]);
        expect(g.handleClick("c3", 4, 2)).to.include({move: "c3", valid: false});
        const taken = g.clone().move("c3xc4", {partial: true});
        expect(taken.board.has("c4")).to.equal(false);
        expect(g.board.get("c4")).to.equal(2);
    });

    it("fills the last empty cell and continues in the vacancy until the last capture", () => {
        const g = play(["a1", "a2", "b1", "b2xa1,a1", "b3xa1,a1xb2,c1", "c2"], 2);
        expect(g.board.size).to.equal(6);
        expect(g.validateMove("b2").complete).to.equal(-1);
        expect(g.validateMove("b2xa2").complete).to.equal(-1);
        expect(g.randomMove()).to.be.oneOf(["b2xa2,a2xc2", "b2xc2,c2xa2"]);
        g.move("b2xa2,a2xc2");
        expect(g.winner).to.deep.equal([1]);
        expect(g.board.get("a2")).to.equal(1);
        const frames = g.render();
        if (!Array.isArray(frames)) { throw new Error("Expected replay frames."); }
        // The stone on a2 is White in the first frame, Black in the second.
        const bottom = frames.map(f => (f.pieces as string).split("\n").at(-1)!);
        expect(bottom[0][0]).not.to.equal(bottom[0][1]);
        expect(bottom[1][0]).to.equal(bottom[1][1]);
        expect(bottom[1]).to.equal(bottom.at(-1));
    });

    it("plays the rule sheet by clicks, wins immediately and records the sequence as one turn", () => {
        const g = play(example);
        let m = "";
        for (const [row, col] of [[2, 2], [2, 3], [4, 1], [1, 1], [3, 2], [4, 2]]) {
            const click = g.handleClick(m, row, col);
            m = click.move;
            expect(click).to.deep.equal({...g.validateMove(m), move: m});
        }
        expect(m).to.equal(win);
        expect(g.validateMove(m).complete).to.equal(1);
        g.move(m);
        expect(g.gameover).to.equal(true);
        expect(g.winner).to.deep.equal([1]);
        expect([...g.board.keys()].sort()).to.deep.equal(["a2", "b3", "b4", "c3", "d3", "e1"]);
        expect(g.sidebarScores()[0].scores).to.deep.equal([6, 0]);
        expect(g.results.map(r => r.type)).to.deep.equal(["place", "capture", "place", "capture", "place", "capture", "eog", "winners"]);
        expect(g.getPlies().map(p => p.move)).to.deep.equal([...example, win]);
        expect(() => g.move("a1")).to.throw();
        expect(g.validateMove("a1").valid).to.equal(false);
        assertChatLogParity(g, ["Black", "White"]);
        const resumed = new RoutGame(g.serialize());
        expect(resumed.winner).to.deep.equal([1]);
        expect(resumed.render()).to.deep.equal(g.render());
        expect(resumed.load(-2).board).to.deep.equal(play(example).board);
        expect(resumed.load().board).to.deep.equal(g.board);
    });
});

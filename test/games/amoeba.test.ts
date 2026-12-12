import { expect } from "chai";
import { AmoebaGame } from "../../src/games/amoeba.js";

describe("Amoeba", () => {
    it("starts with the standard hex-of-tri 4/7 layout", () => {
        const g = new AmoebaGame();
        expect(g.variants).to.deep.equal([]);
        expect([...g.board.keys()].sort()).to.deep.equal([
            "a1", "a2", "a3", "a4",
            "b3",
            "c1", "c2", "c3", "c4", "c5", "c6",
            "e1", "e2", "e3", "e4", "e5", "e6",
            "f3",
            "g1", "g2", "g3", "g4",
        ]);
        expect(g.render().board).to.deep.include({ style: "hex-of-tri", minWidth: 4, maxWidth: 7 });
    });

    it("expands the four piece rows on the wider 6/9 board", () => {
        const g = new AmoebaGame(undefined, ["wider"]);
        expect(g.variants).to.deep.equal(["wider"]);
        expect([...g.board.keys()].sort()).to.deep.equal([
            "a1", "a2", "a3", "a4", "a5", "a6",
            "b1", "b4", "b7",
            "c1", "c2", "c3", "c4", "c5", "c6", "c7", "c8",
            "e1", "e2", "e3", "e4", "e5", "e6", "e7", "e8",
            "f1", "f4", "f7",
            "g1", "g2", "g3", "g4", "g5", "g6",
        ]);
        expect(g.board.get("b1")).to.deep.equal([[1, "piece"]]);
        expect(g.board.get("b7")).to.deep.equal([[1, "piece"]]);
        expect(g.board.get("f1")).to.deep.equal([[2, "piece"]]);
        expect(g.board.get("f7")).to.deep.equal([[2, "piece"]]);
        expect(g.render().board).to.deep.include({ style: "hex-of-tri", minWidth: 6, maxWidth: 9 });
    });
});
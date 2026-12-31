import "mocha";
import { expect } from "chai";
import { FibonacciGame } from "../../src/games/fibonacci.js";

describe("Fibonacci", () => {
    it("starts with 26 pieces and enforces successive action budgets", () => {
        const g = new FibonacciGame();
        expect(g.board.size).to.equal(26);
        expect(g.validateMove("a6-b6").valid).to.equal(false);
        g.move("a1-b1");
        expect(g.validateMove("k6-j7").complete).to.equal(-1);
        expect(() => g.move("k6-j7")).to.throw();
        g.move("k6-j7,j7-k6");
        expect(g.clone().board).to.deep.equal(g.board);
        expect(g.allowance()).to.equal(3);
    });
    it("distinguishes group reach from exchanging a Core", () => {
        for (const same of [true, false]) {
            const g = new FibonacciGame(undefined, same ? ["same"] : []);
            g.board = new Map([["f1","1X"],["f2","1S"],["f3","1S"],["f4","2C"],["a6","1C"]]);
            expect(g.validateMove("f1-f4").valid).to.equal(!same);
            g.move("f2-f4");
            expect(g.board.get("f2")).to.equal("2C");
        }
    });
    it("alternates all placements before the first movement turn", () => {
        const g = new FibonacciGame(undefined, ["go"]);
        for (const cell of "k1 k2 k3 k4 k5 k6 j1 j2 j3 j4 j5 j6 i1 i2 i3 i4 i5 i6 i7 i8 h1 h2 h3 h4 a1 a6".split(" ")) {
            g.move(cell);
            expect(g.validateMove(cell).valid).to.equal(false);
        }
        expect(g.board.get("a1")).to.equal("1C");
        expect(g.allowance()).to.equal(1);
    });
    it("ends immediately on the sixth Strike, before the action budget is spent", () => {
        const g = new FibonacciGame();
        g.move("a1-b1");
        g.board = new Map([["k1","2C"],["f6","1C"],["f5","2X"],["g5","2X"],["g6","2X"],["e5","2X"],["e6","2X"],["f8","2X"]]);
        expect(g.validateMove("f8-f7,f7-f8").valid).to.equal(false);
        g.move("f8-f7");
        expect(g.winner).to.deep.equal([2]);
        expect(g.clone().gameover).to.equal(true);
    });
    it("allows a pass only when enemy Strikes exhaust the turn", () => {
        const g = new FibonacciGame();
        expect(g.validateMove("pass").valid).to.equal(false);
        g.board.set("b7","2X");
        g.move("pass");
        expect(g.currplayer).to.equal(2);
    });
    it("keeps a draw through reload and preview and ignores pressure in Cards", () => {
        const old = Math.random;
        try {
            Math.random = () => 0;
            const g = new FibonacciGame(undefined, ["cards"]);
            g.board.set("b7","2X");
            expect(g.allowance()).to.equal(1);
            g.move("a1-b1");
            expect(g.clone().allowance()).to.equal(1);
            expect(g.clone().move("k6", {partial:true}).render().annotations!.length).to.be.greaterThan(0);
            expect(g.stack.length).to.equal(2);
        } finally { Math.random = old; }
    });
    it("needs six connected Strikes and three adjacent in Cards", () => {
        for (const connected of [true,false]) {
            const old = Math.random;
            let g: FibonacciGame;
            try {
                Math.random = () => 0;
                g = new FibonacciGame(undefined, ["cards"]);
            } finally { Math.random = old; }
            g.board = new Map([["f6","2C"],["a6","1C"],["g5","1X"],["g6","1X"],["f4","1X"],["g4","1X"],["g3","1X"],[connected ? "g2" : "k1","1X"]]);
            g.move("f4-f5");
            expect(g.gameover).to.equal(connected);
        }
    });
});

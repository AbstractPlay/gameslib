import "mocha";
import { expect } from "chai";
import { addResource } from "../../src";
import { PumpkinGame, type CellContents, type playerid } from "../../src/games/pumpkin";
import { assertChatLogParity } from "../fixtures/chat/helpers";

// Rules: https://www.formikaio.it/blog/wp-content/uploads/2020/06/bite_the_pumpkin_2020.pdf

const SETUP = ["a1", "h8", "b1", "h7", "c1", "h6", "d1", "h5", "e1", "h4"];

const cells = (g: PumpkinGame, contents: CellContents): string =>
    [...g.board.entries()].filter(([, c]) => c === contents).map(([cell]) => cell).sort().join(" ");

const play = (moves: string[], variants?: string[]): PumpkinGame => {
    const g = new PumpkinGame(undefined, variants);
    moves.forEach((m) => g.move(m));
    return g;
};

/** A game in progress: only the trees, and the pieces given. */
const position = (pigs: string, pumpkins: string, currplayer: playerid, planted = 10): PumpkinGame => {
    const g = new PumpkinGame();
    const state = g.stack[0];
    for (const c of pigs.split(" ")) { state.board.set(c, "pig"); }
    for (const c of pumpkins.split(" ")) { state.board.set(c, "pumpkin"); }
    state.currplayer = currplayer;
    state.planted = planted;
    g.load();
    return g;
};

const click = (g: PumpkinGame, move: string, cell: string) => {
    const [x, y] = PumpkinGame.algebraic2coords(cell);
    return g.handleClick(move, y, x);
};
const press = (g: PumpkinGame, move: string, dir: string) => g.handleClick(move, -1, -1, `_btn_${dir}`);

describe("Bite the Pumpkin!", () => {
    before(async () => {
        await addResource("en");
    });

    it("places the trees", () => {
        expect(cells(new PumpkinGame(), "tree")).to.equal("b7 c3 d5 e4 f8 g2");
        expect(cells(new PumpkinGame(undefined, ["trees-alt"]), "tree")).to.equal("b3 c7 d1 e8 f4 g6");
    });

    it("alternates single placements, then the Herd runs", () => {
        const g = play(SETUP);
        expect(g.currplayer).to.equal(1);
        expect(g.moves()).to.have.members(["n", "e", "s", "w"]);
    });

    it("keeps new pigs away from pumpkins", () => {
        const g = play(["a1", "h8"]);
        expect(g.validateMove("g7").valid).to.equal(false);
        expect(g.validateMove("f8").valid).to.equal(false);
        expect(g.validateMove("f6")).to.include({ valid: true, complete: 1 });
    });

    it("lets new pigs stand next to pumpkins when there is no other cell", () => {
        const g = new PumpkinGame();
        for (let y = 0; y < 8; y++) {
            for (let x = 0; x < 8; x++) {
                g.stack[0].board.set(PumpkinGame.coords2algebraic(x, y), "tree");
            }
        }
        g.stack[0].board.set("a1", "pumpkin");
        g.stack[0].board.delete("b2");
        g.load();
        expect(g.moves()).to.deep.equal(["b2"]);
    });

    it("makes bites mandatory, diagonals included", () => {
        const g = position("a1 h1 a5 c8 h3", "b2 e6 h8", 1);
        expect(g.validateMove("n").valid).to.equal(false);
        expect(g.moves()).to.deep.equal(["a1xb2"]);
    });

    it("feeds one pig per pumpkin and one pumpkin per pig", () => {
        const g = position("a1 c1 a5 c8 h3", "b1 b2 e6 h8 e2", 1);
        expect(g.moves()).to.have.lengthOf(2 * 4);
        expect(g.moves()).to.include.members(["a1xb1,c1xb2,n", "a1xb2,c1xb1,n"]);
        expect(g.validateMove("a1xb1,a1xb2").valid).to.equal(false);
        expect(g.validateMove("a1xb1,c1xb1").valid).to.equal(false);
        expect(g.validateMove("a1xb1").complete).to.equal(-1);
    });

    it("accepts bites in any order and records them in one way", () => {
        const g = position("a1 c1 a5 c8 h3", "b1 b2 e6 h8 e2", 1);
        g.move("c1xb2, a1xb1, N");
        expect(g.lastmove).to.equal("a1xb1,c1xb2,n");
    });

    it("has no run when every pig has eaten", () => {
        const g = position("a1 a3 a5 h3 h5", "b1 b3 b5 g3 g5 e8 e7 e1", 1);
        const m = "a1xb1,a3xb3,a5xb5,h3xg3,h5xg5";
        expect(g.validateMove(m).complete).to.equal(1);
        expect(g.validateMove(`${m},n`).valid).to.equal(false);
        g.move(m);
        expect(cells(g, "pig")).to.equal("a1 a3 a5 h3 h5");
    });

    it("plays the example in the rules, turns 19 to 22", () => {
        const g = position("a7 b6 h8 h5 d4", "c7 a6 c6 f3 g3 c2 f2", 1, 12);
        g.move("a7xa6,b6xc7,s");
        expect(cells(g, "pig")).to.equal("a7 b6 d1 h1 h2");
        g.move("d7");
        g.move("b6xc6,d1xc2,h2xg3,w");
        expect(cells(g, "pig")).to.equal("a7 b6 d1 e1 h2");
        g.move("f5");
        expect(cells(g, "pumpkin")).to.equal("d7 f2 f3 f5");
    });

    it("allows a run in which nobody moves", () => {
        const g = position("a1 a2 a3 a4 a5", "h8 h6 h4", 1);
        g.move("w");
        expect(cells(g, "pig")).to.equal("a1 a2 a3 a4 a5");
        expect(g.currplayer).to.equal(2);
    });

    it("ends when two pumpkins are left", () => {
        const g = position("a1 a5 c8 h1 h3", "b2 e6 h8", 1);
        g.move("a1xb2");
        expect(g.gameover).to.equal(true);
        expect(g.winner).to.deep.equal([1]);
        expect(g.moves()).to.deep.equal([]);
        assertChatLogParity(g, ["Anna", "Bruno"]);
    });

    it("ends when the 20th pumpkin is planted", () => {
        const almost = position("a1 a5 c8 h1 h3", "e6 h8 e2", 2, 18);
        almost.move("b2");
        expect(almost.gameover).to.equal(false);
        const g = position("a1 a5 c8 h1 h3", "e6 h8 e2", 2, 19);
        g.move("b2");
        expect(g.winner).to.deep.equal([2]);
        assertChatLogParity(g, ["Anna", "Bruno"]);
    });

    it("does not end during setup, with few pumpkins on the board", () => {
        expect(play(SETUP.slice(0, 3)).gameover).to.equal(false);
    });

    it("builds a turn from clicks", () => {
        const g = position("a1 c1 a5 c8 h3", "b1 b2 e6 h8 e2", 1);
        let r = press(g, "", "n");
        expect(r).to.include({ valid: false, move: "" });
        r = click(g, "", "a1");
        expect(r).to.include({ valid: true, complete: -1, move: "a1x" });
        r = click(g, r.move, "b1");
        expect(r.move).to.equal("a1xb1");
        // c1 has only b2 left
        r = click(g, r.move, "c1");
        expect(r.move).to.equal("a1xb1,c1xb2");
        // taking a bite back
        expect(click(g, r.move, "b1").move).to.equal("c1xb2");
        r = press(g, r.move, "n");
        expect(r).to.include({ valid: true, complete: 1, move: "a1xb1,c1xb2,n" });
        // changing direction
        expect(press(g, r.move, "e").move).to.equal("a1xb1,c1xb2,e");
    });

    it("fills in the bites that leave no choice", () => {
        const g = position("a1 h1 a5 c8 h3", "b2 e6 h8 e2", 1);
        expect(press(g, "", "n")).to.include({ valid: true, complete: 1, move: "a1xb2,n" });
        expect(click(g, "", "b2").move).to.equal("a1xb2");
    });

    it("keeps the direction buttons in place, without effect when there is no run", () => {
        const dimmed = (g: PumpkinGame) => {
            const bar = g.render().areas![0];
            if (bar.type !== "buttonBar") { throw new Error("Expected a button bar"); }
            expect(bar.buttons.map((b) => b.value)).to.deep.equal(["n", "e", "s", "w"]);
            return bar.buttons.every((b) => b.attributes !== undefined);
        };
        const g = new PumpkinGame();
        expect(dimmed(g)).to.equal(true);
        expect(press(g, "", "n")).to.include({ valid: true, complete: -1, move: "" });
        expect(press(g, "a1", "n")).to.include({ valid: true, complete: 1, move: "a1" });
        SETUP.forEach((m) => g.move(m));
        expect(dimmed(g)).to.equal(false);
        g.move("n");
        expect(dimmed(g)).to.equal(true);
    });

    it("previews a partial turn without saving it", () => {
        const g = position("a1 c1 a5 c8 h3", "b1 b2 e6 h8 e2", 1);
        g.move("a1xb1", { partial: true });
        expect(g.stack).to.have.lengthOf(1);
        expect(g.board.has("b1")).to.equal(false);
        g.load();
        expect(g.board.get("b1")).to.equal("pumpkin");
    });

    it("survives a round trip", () => {
        const g = play([...SETUP, "n", "g5"]);
        const copy = new PumpkinGame(g.serialize());
        expect(copy.moves()).to.deep.equal(g.moves());
        expect(copy.render()).to.deep.equal(g.render());
    });
});

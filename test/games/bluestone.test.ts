/* eslint-disable @typescript-eslint/no-unused-expressions */
import "mocha";
import { expect } from "chai";
import { BluestoneGame } from "../../src/games/bluestone";
import { PentaHexGraph } from "../../src/common/graphs/penta-hex";

function perimeterBlueCount(boardSize: number): number {
    const graph = new PentaHexGraph(boardSize);
    const edgeRing = boardSize - 1;
    const edgeCells = (graph.listCells() as string[]).filter(c => c.startsWith(`${edgeRing}-`));
    let numAdjacent = 0;
    edgeCells.forEach(c => {
        graph.neighbours(c).forEach(neighbour => {
            if (edgeCells.includes(neighbour)) numAdjacent++;
        });
    });
    return (edgeCells.length * 2) - (numAdjacent / 2);
}

function blueStonesInRender(g: BluestoneGame): number {
    const lines = g.render().pieces.split("\n");
    const perimeter = lines[lines.length - 1]!;
    return (perimeter.match(/C/g) ?? []).length;
}

function checkEOG(g: BluestoneGame): void {
    (g as unknown as {checkEOG: () => void}).checkEOG();
}

describe("Bluestone", () => {
    it("defaults to board size 6 with 25 perimeter blue stones", () => {
        const g = new BluestoneGame();
        expect(g.boardSize).to.equal(6);
        expect(perimeterBlueCount(6)).to.equal(25);
        expect(blueStonesInRender(g)).to.equal(25);
    });

    it("size-7 variant uses 30 perimeter blue stones", () => {
        const g = new BluestoneGame(undefined, ["size-7"]);
        expect(g.boardSize).to.equal(7);
        expect(perimeterBlueCount(7)).to.equal(30);
        expect(blueStonesInRender(g)).to.equal(30);
    });

    it("size-8 variant uses 35 perimeter blue stones", () => {
        const g = new BluestoneGame(undefined, ["size-8"]);
        expect(g.boardSize).to.equal(8);
        expect(perimeterBlueCount(8)).to.equal(35);
        expect(blueStonesInRender(g)).to.equal(35);
    });

    it("declares a draw when group scores are tied at end of play", () => {
        const g = new BluestoneGame(undefined, ["size-7"]);
        g.move("pass");
        expect(g.gameover).to.be.false;
        g.move("pass");
        expect(g.gameover).to.be.true;
        expect(g.winner).to.deep.equal([1, 2]);
        const last = g.stack[g.stack.length - 1]!._results;
        expect(last.some(r => r.type === "eog")).to.be.true;
        expect(last.some(r => r.type === "winners" && r.players?.length === 2)).to.be.true;
    });

    it("resolves a tied score comparison as a draw via checkEOG", () => {
        const g = new BluestoneGame();
        g.groupScores = [[8, 4], [8, 4]];
        g.lastmove = "pass";
        g.stack[g.stack.length - 1]!.lastmove = "pass";
        checkEOG(g);
        expect(g.gameover).to.be.true;
        expect(g.winner).to.deep.equal([1, 2]);
    });
});
import { expect } from "chai";
import { AkimboGame } from "../../src/games/akimbo.js";
import { okimboReplaceNakedDiagonalState, player2EastWestWinBoard } from "../fixtures/akimbo.js";

function gameFromOkimboFixture(fixture: typeof okimboReplaceNakedDiagonalState): AkimboGame {
    const state = {
        game: "akimbo",
        numplayers: 2,
        variants: fixture.variants,
        gameover: false,
        winner: [] as number[],
        stack: [{
            _version: AkimboGame.gameinfo.version,
            _results: [{ type: "place" as const, where: "h8" }],
            _timestamp: "2026-12-17T21:08:17.849Z",
            currplayer: fixture.currplayer,
            lastmove: "h8",
            board: fixture.board,
            connPath: [] as string[],
            nakedDiagonalP1: fixture.nakedDiagonalP1,
            nakedDiagonalP2: fixture.nakedDiagonalP2,
        }],
    };
    return new AkimboGame(state);
}

describe("Akimbo", () => {
    it("Okimba: allows replacing the only naked diagonal with a new one", () => {
        const g = gameFromOkimboFixture(okimboReplaceNakedDiagonalState);
        const v = g.validateMove("e5");
        expect(v.valid).to.equal(true);
        g.move("e5");
        expect(g.nakedDiagonalP2).to.deep.equal(["e5", "f6"]);
        expect(g.nakedDiagonalP1).to.deep.equal([]);
    });

    it("Okimba: rejects a second naked diagonal when the first remains", () => {
        const g = gameFromOkimboFixture(okimboReplaceNakedDiagonalState);
        g.nakedDiagonalP1 = ["a1", "b2"];
        g.board.set("a1", 1);
        g.board.set("b2", 1);
        const v = g.validateMove("e5");
        expect(v.valid).to.equal(false);
    });

    it("uses the shortest east–west connection path on win (not the full east column)", () => {
        const state = {
            game: "akimbo",
            numplayers: 2,
            variants: ["size-9"],
            gameover: true,
            winner: [2],
            stack: [{
                _version: AkimboGame.gameinfo.version,
                _results: [{ type: "place", where: "d2" }, { type: "eog" }, { type: "winners", players: [2] }],
                _timestamp: "2026-12-15T22:39:42.539Z",
                currplayer: 1,
                lastmove: "d2",
                board: new Map(player2EastWestWinBoard),
                connPath: [
                    "i9", "i8", "i7", "i6", "i5", "i4", "i3", "i2", "h2", "g2", "f2", "e2", "d2",
                    "d3", "c3", "b3", "b4", "a4",
                ],
                nakedDiagonalP1: [],
                nakedDiagonalP2: [],
            }],
        };
        const g = new AkimboGame(state);

        expect(g.connPath).to.not.include("i9");
        expect(g.connPath).to.include("i2");
        expect(g.connPath.length).to.be.lessThan(18);
    });
});
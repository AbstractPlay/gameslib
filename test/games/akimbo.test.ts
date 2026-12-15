import { expect } from "chai";
import { AkimboGame } from "../../src/games/akimbo.js";
import { player2EastWestWinBoard } from "../fixtures/akimbo.js";

describe("Akimbo", () => {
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
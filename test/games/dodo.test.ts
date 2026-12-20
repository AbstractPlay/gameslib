import { expect } from "chai";
import { HexTriGraph } from "../../src/common/graphs/hextri.js";
import {
    DodoGame,
    DODO_BLUE_START,
    DODO_RED_START,
    type IDodoState,
    type playerid,
} from "../../src/games/dodo.js";

function gameFromBoard(board: Map<string, playerid>, currplayer: playerid, gameover = false, winner: playerid[] = []): DodoGame {
    const state: IDodoState = {
        game: "dodo",
        numplayers: 2,
        variants: [],
        gameover,
        winner,
        stack: [{
            _version: DodoGame.gameinfo.version,
            _results: [],
            _timestamp: new Date(),
            currplayer,
            board,
        }],
    };
    return new DodoGame(state);
}

describe("Dodo", () => {
    const graph = new HexTriGraph(4, 7);

    it("matches Fig. 1 corner camps with 13 per side", () => {
        const g = new DodoGame();
        expect(g.board.size).to.equal(26);
        expect(DODO_RED_START).to.have.length(13);
        expect(DODO_BLUE_START).to.have.length(13);
        for (const cell of DODO_RED_START) {
            expect(g.board.get(cell)).to.equal(1);
        }
        for (const cell of DODO_BLUE_START) {
            expect(g.board.get(cell)).to.equal(2);
        }
        expect(g.render().board).to.deep.include({
            style: "hex-of-hex",
            minWidth: 4,
            maxWidth: 7,
            rotate: 30,
        });
        expect(g.moves().length).to.be.greaterThan(0);
    });

    it("only allows forward neighbours on the rotated hex-of-hex board", () => {
        const g = new DodoGame();
        expect(g.legalDestinations("c4", 1).sort()).to.deep.equal(["c3", "d4", "d5"]);
        const backward = graph.neighbours("c4").filter(c => {
            const b = graph.bearing("c4", c);
            return b === "SW" || b === "SE";
        });
        for (const cell of backward) {
            if (!g.board.has(cell)) {
                expect(g.legalDestinations("c4", 1)).to.not.include(cell);
            }
        }
        const alongE = graph.neighbours("c4").find(c => graph.bearing("c4", c) === "E");
        if (alongE !== undefined && !g.board.has(alongE)) {
            expect(g.legalDestinations("c4", 1)).to.not.include(alongE);
        }
    });

    it("requires a complete move when legal moves exist", () => {
        const g = new DodoGame();
        const from = [...g.board.entries()].find(([, p]) => p === 1)![0];
        expect(g.validateMove("").complete).to.equal(-1);
        const partial = g.validateMove(from);
        expect(partial.valid).to.equal(true);
        expect(partial.complete).to.equal(0);
        const occupiedFwd = g.legalDestinations(from, 1).map(to => `${from}-${to}`)[0];
        const blocked = graph.neighbours(from).find(c => g.board.get(c) === 2);
        if (blocked !== undefined) {
            expect(g.validateMove(`${from}-${blocked}`).valid).to.equal(false);
        }
        expect(g.validateMove(occupiedFwd!).valid).to.equal(true);
        expect(g.validateMove(occupiedFwd!).complete).to.equal(1);
    });

    it("ends when the player to move has no legal move and awards them the win", () => {
        const board = new Map<string, playerid>([
            ["g1", 2],
            ["g2", 1],
            ["f1", 1],
            ["f2", 1],
        ]);
        const g = gameFromBoard(board, 2);
        expect(g.moves(2)).to.deep.equal([]);
        expect(g.gameover).to.equal(true);
        expect(g.winner).to.deep.equal([2]);
    });

    it("serializes and restores including terminal positions", () => {
        const g = new DodoGame();
        const mv = g.moves()[0]!;
        g.move(mv);
        const saved = g.serialize();
        const g2 = new DodoGame(saved);
        expect(g2.currplayer).to.equal(g.currplayer);
        expect([...g2.board.entries()].sort()).to.deep.equal([...g.board.entries()].sort());
        const terminal = gameFromBoard(new Map([
            ["g1", 2],
            ["g2", 1],
            ["f1", 1],
            ["f2", 1],
        ]), 2);
        const json = terminal.serialize();
        const g3 = new DodoGame(json);
        expect(g3.gameover).to.equal(true);
        expect(g3.winner).to.deep.equal([2]);
    });
});
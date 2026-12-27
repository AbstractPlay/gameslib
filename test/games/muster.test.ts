import { expect } from "chai";
import {
    MusterGame,
    type IMusterState,
    type playerid,
} from "../../src/games/muster.js";
import {
    musterBoardConfig,
    musterCanPlaceAt,
    musterGraph,
    musterIsPlayable,
    musterOpponentTrapped,
    musterPlayableCells,
    musterPlacementCells,
    musterUnifyWin,
    MUSTER_RESERVE_PER_PLAYER,
} from "../../src/games/muster/rules.js";
import {
    MUSTER_UP_7_P1,
    MUSTER_UP_7_P2,
    MUSTER_UP_10_P1,
    MUSTER_UP_10_P2,
} from "../fixtures/muster.js";

function gameFrom(
    board: Map<string, playerid>,
    currplayer: playerid,
    reserve: [number, number] = [MUSTER_RESERVE_PER_PLAYER, MUSTER_RESERVE_PER_PLAYER],
    variants: string[] = [],
): MusterGame {
    const state: IMusterState = {
        game: "muster",
        numplayers: 2,
        variants,
        gameover: false,
        winner: [],
        stack: [{
            _version: MusterGame.gameinfo.version,
            _results: [],
            _timestamp: new Date(),
            currplayer,
            board,
            reserve,
        }],
    };
    return new MusterGame(state);
}

describe("Make Muster", () => {
    it("starts empty on 10×10 with full reserves", () => {
        const g = new MusterGame(undefined, []);
        expect(g.board.size).to.equal(0);
        expect(g.reserve).to.deep.equal([30, 30]);
        expect(g.currplayer).to.equal(1);
        const places = g.moves();
        expect(places.length).to.be.greaterThan(0);
        expect(places.every(m => !m.includes("-"))).to.equal(true);
    });

    it("allows first placement on any playable non-adjacent cell", () => {
        const g = new MusterGame(undefined, []);
        const cfg = musterBoardConfig([]);
        const graph = musterGraph(cfg);
        const cell = musterPlacementCells(g.board, cfg, graph, 1)[0]!;
        expect(g.validateMove(cell).valid).to.equal(true);
        g.move(cell);
        expect(g.board.get(cell)).to.equal(1);
        expect(g.reserve[0]).to.equal(29);
    });

    it("requires placement when possible", () => {
        const cfg = musterBoardConfig([]);
        const graph = musterGraph(cfg);
        const g = new MusterGame(undefined, []);
        const place = musterPlacementCells(g.board, cfg, graph, 1)[0]!;
        g.move(place);
        expect(g.currplayer).to.equal(2);
        const p2place = musterPlacementCells(g.board, cfg, graph, 2)[0]!;
        g.move(p2place);
        const g2 = gameFrom(new Map(g.board), 1, [...g.reserve] as [number, number]);
        const from = [...g2.board.entries()].find(([, o]) => o === 1)![0];
        const to = musterPlacementCells(g2.board, cfg, graph, 1)[0]!;
        expect(g2.validateMove(`${from}-${to}`).valid).to.equal(false);
        expect(g2.validateMove(to).valid).to.equal(true);
    });

    it("blocked cells are not playable", () => {
        const cfg7 = musterBoardConfig(["size-7"]);
        const graph7 = musterGraph(cfg7);
        expect(musterIsPlayable(cfg7, graph7, "a1")).to.equal(false);
        expect(musterIsPlayable(cfg7, graph7, "d4")).to.equal(true);

        const cfg10 = musterBoardConfig([]);
        const graph10 = musterGraph(cfg10);
        expect(musterPlayableCells(cfg10, graph10).length).to.equal(64);
        expect(musterIsPlayable(cfg10, graph10, "a10")).to.equal(false);
        expect(musterIsPlayable(cfg10, graph10, "h9")).to.equal(false);
        expect(musterIsPlayable(cfg10, graph10, "d5")).to.equal(true);
    });

    it("Muster Up 7×7 setup matches rules diagram counts and cells", () => {
        const g = new MusterGame(undefined, ["size-7", "muster-up"]);
        expect(g.reserve).to.deep.equal([22, 21]);
        const p1 = [...g.board.entries()].filter(([, o]) => o === 1).map(([c]) => c).sort();
        const p2 = [...g.board.entries()].filter(([, o]) => o === 2).map(([c]) => c).sort();
        expect(p1).to.deep.equal([...MUSTER_UP_7_P1]);
        expect(p2).to.deep.equal([...MUSTER_UP_7_P2]);
    });

    it("Muster Up 10×10 setup matches rules diagram counts and cells", () => {
        const g = new MusterGame(undefined, ["muster-up"]);
        expect(g.reserve).to.deep.equal([14, 14]);
        const p1 = [...g.board.entries()].filter(([, o]) => o === 1).map(([c]) => c).sort();
        const p2 = [...g.board.entries()].filter(([, o]) => o === 2).map(([c]) => c).sort();
        expect(p1).to.deep.equal([...MUSTER_UP_10_P1]);
        expect(p2).to.deep.equal([...MUSTER_UP_10_P2]);
    });

    it("unify win requires connection and no placement room", () => {
        const cfg = musterBoardConfig([]);
        const graph = musterGraph(cfg);
        const board = new Map<string, playerid>([["e5", 1], ["e6", 1]]);
        expect(musterUnifyWin(board, [30, 30], cfg, graph, 1)).to.equal(false);
        const reserve: [number, number] = [0, 30];
        const connected = new Map<string, playerid>([["e5", 1], ["f6", 1]]);
        expect(musterCanPlaceAt(connected, cfg, graph, "d4", 1)).to.equal(false);
        expect(musterUnifyWin(connected, reserve, cfg, graph, 1)).to.equal(true);
    });

    it("trap win when opponent groups cannot connect through empty cells", () => {
        const cfg = musterBoardConfig(["size-7"]);
        const graph = musterGraph(cfg);
        const board = new Map<string, playerid>([
            ["b3", 2],
            ["f5", 2],
        ]);
        for (const cell of musterPlayableCells(cfg, graph)) {
            if (!board.has(cell)) {
                board.set(cell, 1);
            }
        }
        expect(musterOpponentTrapped(board, cfg, graph, 2)).to.equal(true);
    });

    it("stateCount detects when the same position is already in the stack", () => {
        const g = new MusterGame(undefined, []);
        const key = new Map<string, unknown>([
            ["board", g.board],
            ["reserve", g.reserve],
            ["currplayer", g.currplayer],
        ]);
        expect(g.stateCount(key)).to.equal(1);
        g.stack.push({
            ...g.moveState(),
            board: new Map(g.board),
            reserve: [...g.reserve] as [number, number],
        });
        expect(g.stateCount(key)).to.equal(2);
    });

    it("render uses squares and blocked carve on 10×10", () => {
        const g = new MusterGame(undefined, []);
        const r = g.render();
        expect(r.board).to.include({ style: "squares", width: 10, height: 10 });
        expect(r.board?.blocked?.length).to.equal(36);
    });
});
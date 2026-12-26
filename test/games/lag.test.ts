import { expect } from "chai";
import i18next from "i18next";
import {
    LagGame,
    LAG_GRAPH,
    LAG_P1_START,
    LAG_P2_START,
    objectCount,
    type ILagState,
    type playerid,
} from "../../src/games/lag.js";

function gameFromBoard(
    board: Map<string, playerid>,
    currplayer: playerid,
    objects?: [number, number],
    gameover = false,
    winner: playerid[] = [],
): LagGame {
    const objs = objects ?? [objectCount(1, board), objectCount(2, board)];
    const state: ILagState = {
        game: "lag",
        numplayers: 2,
        variants: [],
        gameover,
        winner,
        stack: [
            {
                _version: LagGame.gameinfo.version,
                _results: [],
                _timestamp: new Date(),
                currplayer,
                board,
                objects: objs,
            },
        ],
    };
    return new LagGame(state);
}

describe("Lag", () => {
    it("starts with eleven pawns per side on the two nearest rows and one object each", () => {
        const g = new LagGame();
        expect(LAG_P1_START).to.have.length(11);
        expect(LAG_P2_START).to.have.length(11);
        expect(g.board.size).to.equal(22);
        for (const cell of LAG_P1_START) {
            expect(g.board.get(cell)).to.equal(1);
        }
        for (const cell of LAG_P2_START) {
            expect(g.board.get(cell)).to.equal(2);
        }
        expect(g.objects).to.deep.equal([1, 1]);
        expect(g.moves().length).to.be.greaterThan(0);
    });

    it("counts objects via connectedComponents on friendly subgraph", () => {
        const board = new Map<string, playerid>([
            ["i1", 1],
            ["h6", 1],
            ["a1", 2],
            ["a5", 2],
        ]);
        expect(objectCount(1, board)).to.equal(2);
        expect(objectCount(2, board)).to.equal(2);
        board.delete("a1");
        expect(objectCount(2, board)).to.equal(1);
    });

    it("requires movement distance equal to the mover's object count", () => {
        const g = new LagGame();
        const steps = g.objects[0];
        expect(steps).to.equal(1);
        for (const mv of g.moves()) {
            const [from, to] = mv.split("-");
            const bearing = LAG_GRAPH.bearing(from, to)!;
            const ray = LAG_GRAPH.ray(...LAG_GRAPH.algebraic2coords(from), bearing);
            expect(ray.length).to.be.at.least(steps);
            const dest = g.graph.coords2algebraic(...ray[steps - 1]!);
            expect(to).to.equal(dest);
        }
    });

    it("allows jumping over occupied cells but not landing on a friendly", () => {
        const board = new Map<string, playerid>();
        board.set("e5", 1);
        board.set("d5", 1);
        board.set("c5", 2);
        board.set("b5", 2);
        const g = gameFromBoard(board, 1, [2, 2]);
        expect(g.moves()).to.not.include("e5-d5");
        const over = g.moves().filter(m => m.startsWith("e5-"));
        expect(over.length).to.be.greaterThan(0);
    });

    it("captures an opponent on the destination", () => {
        const g = new LagGame();
        g.board.clear();
        g.board.set("e5", 1);
        g.board.set("f5", 2);
        g.objects = [1, 1];
        g.currplayer = 1;
        g.gameover = false;
        const mv = "e5-f5";
        expect(g.moves()).to.include(mv);
        g.move(mv, { trusted: true });
        expect(g.board.get("f5")).to.equal(1);
        expect(g.board.has("e5")).to.equal(false);
        expect(g.board.size).to.equal(1);
    });

    it("reports when a selected pawn has no legal moves", () => {
        const board = new Map<string, playerid>([
            ["e5", 1],
            ["f4", 1],
            ["f5", 1],
        ]);
        const g = gameFromBoard(board, 1);
        expect(g.legalMovesFrom("e5")).to.deep.equal([]);
        const result = g.validateMove("e5");
        expect(result.valid).to.equal(false);
        expect(result.message).to.equal(
            i18next.t("apgames:validation._general.NO_MOVES", { where: "e5" }),
        );
    });

    it("rejects backward bearings", () => {
        const g = new LagGame();
        const from = LAG_P1_START[0]!;
        for (const n of LAG_GRAPH.neighbours(from)) {
            const b = LAG_GRAPH.bearing(from, n);
            if (b === "SW" || b === "SE") {
                if (!g.board.has(n)) {
                    expect(g.moves()).to.not.include(`${from}-${n}`);
                }
            }
        }
    });

    it("allows sideways moves only when they reduce object count", () => {
        const board = new Map<string, playerid>();
        for (const c of ["h1", "h2", "h4", "h5", "h6"]) {
            board.set(c, 1);
        }
        board.set("g3", 1);
        expect(objectCount(1, board)).to.equal(2);
        const g = gameFromBoard(board, 1);
        const sideways = g.moves().filter(m => {
            const [from, to] = m.split("-");
            const b = LAG_GRAPH.bearing(from, to)!;
            return b === "E" || b === "W";
        });
        expect(sideways.length).to.be.greaterThan(0);
        for (const mv of sideways) {
            const [from, to] = mv.split("-");
            const clone = new Map(board);
            clone.delete(from);
            clone.set(to, 1);
            expect(objectCount(1, clone)).to.be.lessThan(objectCount(1, board));
        }
    });

    it("ends when the player to move has no legal moves and awards fewer objects", () => {
        const board = new Map<string, playerid>([["e5", 1]]);
        const g = gameFromBoard(board, 2, [1, 0]);
        expect(g.moves()).to.deep.equal([]);
        (g as unknown as { checkEOG(): LagGame }).checkEOG();
        expect(g.gameover).to.equal(true);
        expect(g.winner).to.deep.equal([2]);
    });

    it("awards a tie on objects to the player who could not move", () => {
        const board = new Map<string, playerid>();
        const g = gameFromBoard(board, 2, [0, 0]);
        expect(g.moves()).to.deep.equal([]);
        (g as unknown as { checkEOG(): LagGame }).checkEOG();
        expect(g.winner).to.deep.equal([2]);
    });

    it("updates cached object counts after a move for both players", () => {
        const g = new LagGame();
        const before = [...g.objects];
        const mv = g.moves()[0]!;
        g.move(mv, { trusted: true });
        expect(g.objects).to.deep.equal([objectCount(1, g.board), objectCount(2, g.board)]);
        if (before[0] !== g.objects[0] || before[1] !== g.objects[1]) {
            expect(g.objects[0]).to.equal(objectCount(1, g.board));
        }
    });

    it("renders a vertical track with nine rows by default and stacks markers on tied counts", () => {
        const g = new LagGame();
        const rep = g.render();
        expect(rep.renderer).to.equal("stacking-offset");
        const track = rep.areas?.find(a => a.type === "track");
        expect(track).to.not.equal(undefined);
        if (track?.type === "track") {
            expect(track.position).to.equal("left");
            expect(track.board.height).to.equal(9);
            expect(track.pieces).to.be.an("array").with.length(9);
            const bottom = (track.pieces as string[][][])[8]![0]!;
            expect(bottom).to.deep.equal(["AT", "BT"]);
            if (track.board.markers !== undefined) {
                const row1 = track.board.markers.find(
                    m => m.type === "glyph" && m.points.some(p => p.row === 8),
                );
                expect(row1?.type === "glyph" && row1.glyph).to.equal("N1");
            }
            expect(rep.legend?.AT).to.include({ name: "piece", colour: 1 });
            expect(rep.legend?.BT).to.include({ name: "piece", colour: 2 });
        }
    });

    it("extends the track when an object count exceeds nine", () => {
        const board = new Map<string, playerid>();
        const cells = LAG_GRAPH.listCells() as string[];
        for (const c of cells) {
            if (board.size >= 10) {
                break;
            }
            const touches = [...board.keys()].some(x => LAG_GRAPH.neighbours(c).includes(x));
            if (!touches) {
                board.set(c, 1);
            }
        }
        expect(board.size).to.equal(10);
        board.set("a5", 2);
        const g = gameFromBoard(board, 1);
        expect(g.objects[0]).to.equal(10);
        const track = g.render().areas?.find(a => a.type === "track");
        if (track?.type === "track") {
            expect(track.board.height).to.equal(10);
        }
    });
});
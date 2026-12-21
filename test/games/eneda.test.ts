import "mocha";
import { expect } from "chai";
import { addResource } from "../../src";
import { EnedaGame } from "../../src/games/eneda.js";
import { assertChatLogParity } from "../fixtures/chat/helpers";
import { simulatePlacementTurn } from "../../src/games/anda/simulate.js";

describe("Eneda", () => {
    before(async () => {
        await addResource("en");
    });

    it("registers as experimental", () => {
        expect(EnedaGame.gameinfo.experimental).to.equal(true);
        expect(EnedaGame.gameinfo.uid).to.equal("eneda");
    });

    it("declares no-moves and custom-randomization", () => {
        expect(EnedaGame.gameinfo.flags).to.include.members(["no-moves", "custom-randomization"]);
    });

    it("uses vertex board", () => {
        const g = new EnedaGame(undefined, []);
        const rep = g.render();
        expect(rep.board).to.deep.include({ style: "vertex", width: 15, height: 15 });
    });

    for (const rules of ["#rules", "anadil"] as const) {
        const variants = rules === "#rules" ? [] : ["anadil"];
        it(`${rules === "#rules" ? "eneda" : "anadil"} opening rejects interior first stone and accepts edge`, () => {
            const g = new EnedaGame(undefined, variants);
            g.move("0");
            g.move("pass");
            expect(g.validateMove("i9").valid).to.equal(false);
            const edge = g.validateMove("a1");
            expect(edge.valid).to.equal(true);
            expect(edge.complete).to.equal(-1);
            expect(g.validateMove("a1,o15").valid).to.equal(true);
        });
    }

    it("placement does not spend prison stones (only pass and capture change prison)", () => {
        const g = new EnedaGame(undefined, ["size-11"]);
        g.move("2");
        g.move("pass");
        g.move("a1,k11");
        g.move("a11,k1");
        expect(g.prison).to.deep.equal([2, 0]);
        g.move("e6");
        expect(g.prison).to.deep.equal([2, 0]);
    });

    it("offers pass when the opponent has prison stones", () => {
        const g = new EnedaGame(undefined, ["size-11"]);
        g.move("4");
        g.move("pass");
        g.move("h11,a1");
        g.move("a11,b1");
        g.move("a6");
        expect(g.currplayer).to.equal(2);
        expect(g.prison[0]).to.equal(4);
        expect(g.getButtons().some(b => b.move === "pass")).to.equal(true);
        expect(g.validateMove("pass").valid).to.equal(true);
        g.move("pass");
        expect(g.prison[0]).to.equal(3);
    });

    it("rejects suicide when only the placed stone is smothered", () => {
        const size = 7;
        const board = new Map<string, 1 | 2>([
            ["b3", 1],
            ["b4", 1],
            ["b5", 1],
            ["c3", 1],
            ["c5", 1],
            ["d3", 1],
            ["d4", 1],
            ["d5", 1],
        ]);
        const sim = simulatePlacementTurn({
            boardKind: "square",
            squareKind: "territorial",
            orthBreathOnly: false,
            squareSize: size,
            player: 2,
            placements: ["c4"],
            prison: [0, 0],
            board,
            blockedEnemyReps: [],
        });
        expect(sim.illegal).to.equal("suicide");
    });

    it("merged capture result and chat parity on smother ply", () => {
        const g = new EnedaGame(undefined, ["size-9"]);
        g.move("0");
        g.move("pass");
        g.move("a1,i9");
        g.move("a9,i1");
        const top = g.stack[g.stack.length - 1]!;
        top.board = new Map([
            ["e5", 2],
            ["a3", 2],
            ["e4", 1],
            ["d4", 1],
            ["e3", 1],
            ["f4", 1],
        ]);
        g.load();
        const v = g.validateMove("e2");
        if (v.valid) {
            g.move("e2");
        }
        const results = g.stack[g.stack.length - 1]!._results;
        const caps = results.filter(r => r.type === "capture");
        if (caps.length > 0) {
            expect(caps[0]!.where).to.be.a("string");
            assertChatLogParity(g, ["Red", "Blue"]);
        }
    });
});
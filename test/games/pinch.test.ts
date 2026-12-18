/* eslint-disable @typescript-eslint/no-unused-expressions */
/* tslint:disable:no-unused-expression */

import "mocha";
import { expect } from "chai";
import { PinchGame } from "../../src/games";
import type { APRenderRep } from "@abstractplay/renderer/build/schemas/schema";

function enterCount(rep: APRenderRep): number {
    return (rep.annotations ?? []).filter((a) => (a as { type: string }).type === "enter").length;
}

function exitCount(rep: APRenderRep): number {
    return (rep.annotations ?? []).filter((a) => (a as { type: string }).type === "exit").length;
}

/** Pinch capture at d5 with friendly e4 and opponents d4/e5; relocations f6, g7. */
function pinchRelocationSetup(): Map<string, 1 | 2> {
    return new Map([
        ["e4", 1],
        ["d4", 2],
        ["e5", 2],
    ]);
}

function gameFromStack0(board: Map<string, 1 | 2>, currplayer: 1 | 2): PinchGame {
    const g = new PinchGame(undefined, ["size-9"]);
    g.stack[0]!.board = new Map(board);
    g.stack[0]!.currplayer = currplayer;
    g.load(0);
    return g;
}

describe("Pinch randomMove", () => {
    it("declares custom-randomization alongside no-moves", () => {
        expect(PinchGame.gameinfo.flags).to.include.members(["no-moves", "custom-randomization"]);
    });

    it("returns a complete default-ruleset placement on an empty board", () => {
        const g = gameFromStack0(new Map(), 1);
        const m = g.randomMove();
        expect(m.length).to.be.greaterThan(0);
        const v = g.validateMove(m);
        expect(v.valid).to.be.true;
        expect(v.complete).to.equal(1);
        g.move(m);
        expect(g.stack.length).to.equal(2);
    });

    it("completes pinch relocations on a crowded setup", () => {
        const g = gameFromStack0(pinchRelocationSetup(), 1);
        for (let i = 0; i < 8; i++) {
            const m = gameFromStack0(pinchRelocationSetup(), 1).randomMove();
            const v = g.validateMove(m);
            expect(v.valid, m).to.be.true;
            expect(v.complete, m).to.equal(1);
        }
    });

    it("returns one cell for the original flip ruleset", () => {
        const g = new PinchGame(undefined, ["size-9", "original"]);
        g.stack[0]!.board = new Map();
        g.stack[0]!.currplayer = 1;
        g.load(0);
        const m = g.randomMove();
        expect(m).to.not.include(",");
        expect(g.validateMove(m).complete).to.equal(1);
    });
});

describe("Pinch frames", () => {
    it("renders a multi-relocation turn one step at a time, then the whole turn", () => {
        const g = gameFromStack0(pinchRelocationSetup(), 1);
        g.move("d5,f6,g7");
        const reps = g.render();
        expect(Array.isArray(reps)).to.be.true;
        const frames = reps as APRenderRep[];
        expect(frames).to.have.length(4);

        expect(enterCount(frames[0]!)).to.equal(1);
        expect(exitCount(frames[0]!)).to.equal(2);
        expect(enterCount(frames[1]!)).to.equal(1);
        expect(exitCount(frames[1]!)).to.equal(0);

        expect(enterCount(frames[3]!)).to.equal(3);
        expect(exitCount(frames[3]!)).to.equal(2);

        expect(g.stack[g.stack.length - 1]).to.not.have.property("frames");
    });

    it("renders a single placement as one board", () => {
        const g = gameFromStack0(new Map(), 1);
        g.move("e5");
        expect(Array.isArray(g.render())).to.be.false;
    });

    it("survives serialization and derives the same frames after round trip", () => {
        const g = gameFromStack0(pinchRelocationSetup(), 1);
        g.move("d5,f6,g7");
        const before = (g.render() as APRenderRep[]).length;
        const restored = new PinchGame(g.serialize());
        expect((restored.render() as APRenderRep[]).length).to.equal(before);
    });

    it("renders the opening ply as one board and the latest ply as frames when reloaded", () => {
        const g = gameFromStack0(pinchRelocationSetup(), 1);
        g.move("d5,f6,g7");

        expect(Array.isArray(g.load(0).render())).to.be.false;
        expect((g.load(-1).render() as APRenderRep[]).length).to.equal(4);
    });

    it("renders original ruleset flip chains with multiple place steps", () => {
        const g = new PinchGame(undefined, ["size-9", "original"]);
        g.stack[0]!.board = pinchRelocationSetup();
        g.stack[0]!.currplayer = 1;
        g.load(0);
        g.move("d5");
        const reps = g.render();
        expect(Array.isArray(reps)).to.be.true;
        expect((reps as APRenderRep[]).length).to.be.at.least(3);
    });
});
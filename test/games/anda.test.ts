import "mocha";
import { expect } from "chai";
import { addResource } from "../../src";
import { AndaGame } from "../../src/games/anda.js";
import { assertChatLogParity } from "../fixtures/chat/helpers";
import { smotheredHexCells } from "../../src/games/anda/smother.js";
import { simulatePlacementTurn } from "../../src/games/anda/simulate.js";
import { makeHexGraph, squareOpeningOrthDistance } from "../../src/games/anda/layout.js";

describe("Anda", () => {
    before(async () => {
        await addResource("en");
    });

    it("declares no-moves and custom-randomization", () => {
        expect(AndaGame.gameinfo.flags).to.include.members(["no-moves", "custom-randomization"]);
        const g = new AndaGame(undefined, ["size-11"]);
        g.move("0");
        g.move("pass");
        g.move("a1,k11");
        expect(g.moves()).to.deep.equal([]);
    });

    it("hex render uses hex-of-tri", () => {
        const g = new AndaGame(undefined, []);
        const rep = g.render();
        expect(rep.board).to.deep.include({ style: "hex-of-tri" });
        expect(rep.pieces).to.be.a("string");
    });

    it("square Anatla uses vertex board", () => {
        const g = new AndaGame(undefined, ["size-15"]);
        const rep = g.render();
        expect(rep.board).to.deep.include({ style: "vertex", width: 15, height: 15 });
    });

    it("square opening requires three empty points between stones", () => {
        const g = new AndaGame(undefined, ["size-9"]);
        g.move("0");
        g.move("pass");
        expect(squareOpeningOrthDistance("a1", "a4", 9)).to.equal(3);
        expect(g.validateMove("a1,a4").valid).to.equal(false);
        expect(g.validateMove("a1,a5").valid).to.equal(true);
    });

    it("handleClick keeps canrender for first stone when second opening stone is too close", () => {
        const g = new AndaGame(undefined, ["hex-5"]);
        g.move("0");
        g.move("pass");
        const [x, y] = g.algebraic2coords("c4");
        const first = g.handleClick("", y, x);
        expect(first.valid).to.equal(true);
        expect(first.canrender).to.equal(true);
        expect(first.move).to.equal("c4");
        const [x2, y2] = g.algebraic2coords("d5");
        const tooClose = g.handleClick("c4", y2, x2);
        expect(tooClose.valid).to.equal(false);
        expect(tooClose.move).to.equal("c4");
        expect(tooClose.canrender).to.equal(true);
    });

    it("hex opening requires two empty cells between stones", () => {
        const g = new AndaGame(undefined, ["hex-5"]);
        g.move("0");
        g.move("pass");
        expect(g.validateMove("c4,d5").valid).to.equal(false);
        expect(g.validateMove("c4,g1").valid).to.equal(true);
    });

    it("prison key shows komi numeral through pie (Asli-style tally)", () => {
        const g = new AndaGame(undefined, []);
        g.move("3");
        g.move("pass");
        const legendP = g.render().legend!.P as { text?: string }[];
        expect(legendP.some(glyph => glyph.text === "3")).to.equal(true);
    });

    it("empty prison uses a transparent borderless placeholder", () => {
        const g = new AndaGame(undefined, ["hex-5"]);
        const P = g.render().legend!.P as { name?: string; opacity?: number }[];
        expect(P).to.have.length(1);
        expect(P[0]).to.deep.include({ name: "piece-borderless", opacity: 0 });
    });

    it("komi pie then opening", () => {
        const g = new AndaGame(undefined, []);
        g.move("3");
        expect(g.stack.length).to.equal(2);
        expect(g.prison[0]).to.equal(3);
        g.move("pass");
        expect(g.stack.length).to.equal(3);
        expect(g.currplayer).to.equal(1);
    });

    it("pie pass is offered via getButtons, not moves()", () => {
        const pie = new AndaGame(undefined, ["hex-9"]);
        pie.move("0");
        expect(pie.moves()).to.deep.equal([]);
        expect(pie.getButtons().some(b => b.move === "pass")).to.equal(true);
    });

    it("pie pass keeps seat colours; pie takeover swaps and needs two stones", () => {
        const g = new AndaGame(undefined, ["hex-5"]);
        g.move("2");
        expect(g.getPlayerColour(2)).to.equal(1);
        expect(g.getPlayerColour(1)).to.equal(2);
        const single = g.validateMove("c4");
        expect(single.valid).to.equal(true);
        expect(single.complete).to.equal(-1);
        expect(() => g.move("c4")).to.throw();
        const piePreview = new AndaGame(g.serialize());
        piePreview.move("c4", { partial: true, trusted: true });
        expect(piePreview.getPlayerColour(2)).to.equal(1);
        g.move("c4,g1");
        expect(g.komi).to.equal(-2);
        expect(g.prison).to.deep.equal([0, 2]);
        expect(g.getPlayerColour(1)).to.equal(2);
        expect(g.getPlayerColour(2)).to.equal(1);

        const kept = new AndaGame(undefined, ["hex-5"]);
        kept.move("2");
        kept.move("pass");
        expect(kept.getPlayerColour(1)).to.equal(1);
        expect(kept.getPlayerColour(2)).to.equal(2);
    });

    it("after pie takeover P2 does not get a second double placement", () => {
        const g = new AndaGame(undefined, ["hex-5"]);
        g.move("0");
        g.move("g5,d4");
        expect(g.currplayer).to.equal(1);
        g.move("i5,f3");
        expect(g.currplayer).to.equal(2);
        const pair = g.validateMove("b5,e9");
        expect(pair.valid).to.equal(false);
        const single = g.validateMove("b5");
        expect(single.valid).to.equal(true);
        expect(single.complete).to.equal(1);
    });

    it("two-stone opening does not annihilate an opponent who has not placed", () => {
        const g = new AndaGame(undefined, []);
        g.move("3");
        g.move("pass");
        g.move("i4,m4");
        expect(g.gameover).to.equal(false);
        expect(g.currplayer).to.equal(2);
    });

    it("first of two stones sets canrender and partial move shows on board", () => {
        const g = new AndaGame(undefined, ["hex-5"]);
        g.move("0");
        g.move("pass");
        const v = g.validateMove("c4");
        expect(v.valid).to.equal(true);
        expect(v.complete).to.equal(-1);
        expect(v.canrender).to.equal(true);
        const preview = new AndaGame(g.serialize());
        preview.move("c4", { partial: true, trusted: true });
        expect(preview.board.get("c4")).to.equal(1);
        expect(preview.getPlayerColour(1)).to.equal(1);
        expect(preview.stack.length).to.equal(g.stack.length);
    });

    it("each player's first turn requires two stones", () => {
        const g = new AndaGame(undefined, ["hex-5"]);
        g.move("0");
        g.move("pass");
        expect(g.validateMove("a3").complete).to.equal(-1);
        g.move("c4,g1");
        expect(g.currplayer).to.equal(2);
        const single = g.validateMove("f5");
        expect(single.valid).to.equal(true);
        expect(single.complete).to.equal(-1);
        expect(() => g.move("f5")).to.throw();
        const pair = "f5,h2";
        expect(g.validateMove(pair).valid).to.equal(true);
        expect(g.validateMove(pair).complete).to.equal(1);
        g.move(pair);
        expect(g.stack[g.stack.length - 1]!.board.size).to.equal(4);
        expect(g.currplayer).to.equal(1);
        expect(g.validateMove("e5").complete).to.equal(1);
    });

    it("empty move prompts komi then pie (not raw INVALID_MOVE)", () => {
        const g = new AndaGame(undefined, []);
        const komi = g.validateMove("");
        expect(komi.valid).to.equal(true);
        expect(komi.complete).to.equal(-1);
        expect(komi.message).to.not.include("{{move}}");
        g.move("2");
        const pie = g.validateMove("");
        expect(pie.valid).to.equal(true);
        expect(pie.complete).to.equal(-1);
        expect(pie.message).to.not.include("{{move}}");
    });

    it("random komi on first turn validates", () => {
        const g = new AndaGame(undefined, ["hex-5"]);
        const mv = g.randomMove();
        expect(mv).to.match(/^-?\d+$/);
        const v = g.validateMove(mv);
        expect(v.valid).to.equal(true);
    });

    it("append xN to lastmove when captures occur", () => {
        const g = new AndaGame(undefined, ["hex-5"]);
        g.move("0");
        g.move("pass");
        const top = g.stack[g.stack.length - 1]!;
        top.board = new Map([
            ["e5", 2],
            ["e4", 1],
            ["d4", 1],
            ["e3", 1],
            ["f4", 1],
        ]);
        g.load();
        g.move("e2", { trusted: true });
        expect(g.stack[g.stack.length - 1]!._results.some(r => r.type === "capture")).to.equal(true);
        expect(g.stack[g.stack.length - 1]!.lastmove).to.match(/ x\d+$/);
    });

    it("hex smother: no liberties is smothered", () => {
        const graph = makeHexGraph(5);
        const board = new Map<string, 1 | 2>([
            ["e5", 2],
            ["e4", 1],
            ["d4", 1],
            ["e3", 1],
            ["f4", 1],
        ]);
        const dead = smotheredHexCells(board, graph, 2);
        expect(dead).to.deep.equal(["e5"]);
    });

    it("anda pass requires prison stone", () => {
        const g = new AndaGame(undefined, []);
        g.move("0");
        g.move("pass");
        const v = g.validateMove("pass");
        expect(v.valid).to.equal(false);
    });

    it("annihilate ends game when the opponent loses their last on-board group", () => {
        const g = new AndaGame(undefined, ["hex-5"]);
        g.move("0");
        g.move("pass");
        g.move("a1,e5");
        const top = g.stack[g.stack.length - 1]!;
        top.board = new Map([
            ["e5", 2],
            ["e4", 1],
            ["d4", 1],
            ["e3", 1],
            ["f4", 1],
        ]);
        top.currplayer = 1;
        g.load();
        g.move("e2", { trusted: true });
        expect(g.gameover).to.equal(true);
        expect(g.winner).to.deep.equal([1]);
    });

    it("merged capture result and chat parity on smother ply", () => {
        const g = new AndaGame(undefined, ["hex-5"]);
        g.move("0");
        g.move("pass");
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
        g.move("e2", { trusted: true });
        const results = g.stack[g.stack.length - 1]!._results;
        const caps = results.filter(r => r.type === "capture");
        expect(caps.length).to.equal(1);
        expect(caps[0]!.where).to.include("e5");
        expect(g.stack[g.stack.length - 1]!.lastmove).to.match(/ x\d+$/);
        assertChatLogParity(g, ["Red", "Blue"]);
    });

    it("randomMove validates after komi", () => {
        const g = new AndaGame(undefined, ["hex-5"]);
        g.move("2");
        g.move("pass");
        const mv = g.randomMove();
        if (mv !== "") {
            const v = g.validateMove(mv);
            expect(v.valid).to.equal(true);
            if (mv !== "pass") {
                expect(v.complete).to.equal(mv.includes(",") ? 1 : 1);
            }
        }
    });

    it("self-captures a lone smothered hex placement to prison after the smother cascade", () => {
        const graph = makeHexGraph(5);
        const board = new Map<string, 1 | 2>([
            ["e4", 1],
            ["d4", 1],
            ["e3", 1],
            ["f4", 1],
            ["g4", 1],
            ["d5", 1],
            ["f5", 1],
            ["e6", 1],
        ]);
        const sim = simulatePlacementTurn({
            boardKind: "hex",
            orthBreathOnly: true,
            graph,
            player: 2,
            placements: ["e5"],
            prison: [0, 0],
            board,
            blockedEnemyReps: [],
        });
        expect(sim.illegal).to.equal(undefined);
        expect(sim.captured).to.include("e5");
    });

    it("self-captures a lone smothered square Anatla placement to prison after the smother cascade", () => {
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
            squareKind: "anatla",
            orthBreathOnly: true,
            squareSize: size,
            player: 2,
            placements: ["c4"],
            prison: [0, 0],
            board,
            blockedEnemyReps: [],
        });
        expect(sim.illegal).to.equal(undefined);
        expect(sim.captured).to.include("c4");
    });

    it("recursively smothers enemy after friendly removals in one turn", () => {
        const graph = makeHexGraph(7);
        const board = new Map<string, 1 | 2>([
            ["h3", 1], ["c7", 1], ["d3", 2], ["i8", 2], ["g10", 1], ["h10", 2], ["g11", 1], ["k3", 2],
            ["j5", 1], ["j6", 2], ["k5", 1], ["i4", 2], ["h6", 1], ["g5", 2], ["f4", 1], ["g4", 2], ["f3", 1],
            ["g3", 2], ["f5", 1], ["g6", 2], ["d4", 1], ["e2", 2], ["f2", 1], ["c3", 2], ["g7", 1], ["g8", 2],
            ["e6", 1], ["f6", 2], ["f7", 1], ["e5", 2], ["e4", 1], ["d5", 2], ["c4", 1], ["f9", 2], ["e8", 1],
            ["c5", 2], ["g9", 1], ["f8", 2], ["h8", 1], ["h7", 2], ["i7", 1], ["i6", 2], ["i5", 1], ["j7", 2],
            ["e9", 1], ["e7", 2], ["f10", 1], ["c6", 2], ["d7", 1], ["d6", 2], ["l6", 1], ["k7", 2], ["l7", 1],
            ["k8", 2], ["l8", 1], ["k9", 2], ["m4", 1], ["l5", 2], ["k6", 1], ["l4", 2], ["m5", 1], ["m3", 2],
            ["j3", 1], ["j4", 2], ["i3", 1], ["k2", 2], ["h2", 1], ["g2", 2], ["h1", 1], ["f1", 2], ["e1", 1],
            ["b4", 2], ["b3", 1],
        ]);
        const sim = simulatePlacementTurn({
            boardKind: "hex",
            orthBreathOnly: false,
            graph,
            player: 2,
            placements: ["a3"],
            prison: [4, 0],
            board,
            blockedEnemyReps: [],
        });
        expect(sim.illegal).to.equal(undefined);
        expect(sim.captured).to.include.members(["h10", "e2", "d3", "c3", "e1"]);
        expect(sim.board.has("e1")).to.equal(false);
        expect(sim.prison).to.deep.equal([19, 0]);
    });

    it("offsets prison when smother captures balance surplus stones", () => {
        const graph = makeHexGraph(5);
        const board = new Map<string, 1 | 2>([
            ["d6", 1],
            ["e4", 1],
            ["i4", 2],
            ["c4", 2],
            ["c7", 1],
            ["f4", 2],
            ["g2", 1],
            ["d3", 2],
            ["f1", 1],
            ["d8", 2],
            ["e5", 1],
            ["a1", 2],
            ["e3", 1],
            ["a3", 2],
            ["g7", 1],
            ["g1", 2],
            ["e2", 1],
            ["b6", 2],
            ["f7", 1],
            ["g3", 2],
            ["e1", 1],
            ["f3", 2],
            ["i1", 1],
            ["d7", 2],
            ["a4", 1],
            ["e6", 1],
            ["d1", 2],
            ["i3", 1],
            ["h2", 2],
            ["c5", 1],
            ["b2", 1],
            ["f6", 2],
            ["e7", 1],
            ["a5", 2],
            ["h1", 1],
            ["g5", 2],
        ]);
        const sim = simulatePlacementTurn({
            boardKind: "hex",
            orthBreathOnly: true,
            graph,
            player: 1,
            placements: ["c6"],
            prison: [2, 0],
            board,
            blockedEnemyReps: [],
        });
        expect(sim.captured).to.include.members(["d7", "d8"]);
        expect(sim.prison).to.deep.equal([0, 0]);
    });

    it("hex board pieces use scale to offset renderer 0.85 inset", () => {
        const g = new AndaGame(undefined, ["hex-5"]);
        const rep = g.render();
        expect((rep.legend!.A as { scale?: number }).scale).to.be.closeTo(1 / 0.85, 0.001);
    });

    it("randomMove on P2 first turn is always a legal double placement (not pass)", () => {
        const g = new AndaGame(undefined, ["hex-5"]);
        g.move("3");
        g.move("pass");
        g.move("c4,g1");
        const mv = g.randomMove();
        expect(mv).to.match(/^[^,]+,[^,]+$/);
        expect(() => g.move(mv)).to.not.throw();
    });

    it("rejects square superko repeats", () => {
        const g = new AndaGame(undefined, ["size-7"]);
        g.move("0");
        g.move("pass");
        g.move("a1,g7");
        g.move("a7,g1");
        g.move("b1");
        g.move("b7");
        g.move("c1");
        g.move("c7");
        const snapBoard = new Map(g.board);
        const snapPrison = [...g.prison] as [number, number];
        const snapPlayer = g.currplayer;
        g.move("d1");
        g.move("d7");
        g.move("e1");
        const undo = new AndaGame(g.serialize());
        undo.stack.pop();
        undo.load();
        undo.board = new Map(snapBoard);
        undo.prison = [...snapPrison] as [number, number];
        undo.currplayer = snapPlayer;
        const v = undo.validateMove("d1");
        expect(v.valid).to.equal(false);
    });
});
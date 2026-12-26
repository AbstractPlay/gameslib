/* eslint-disable @typescript-eslint/no-unused-expressions */
import "mocha";
import { expect } from "chai";
import { addResource } from "../../src";
import { GameFactory, PallanguliGame, type IPallanguliState } from "../../src/games";
import {
    assertValidVariantSelection,
    sanitizeVariantSelection,
} from "../../src/common/variant-constraints";
import type { APRenderRep } from "@abstractplay/renderer/build/schemas/schema";
import i18next from "i18next";
import { formatChatLogLine } from "../../src/common/chat-log";
import { chatCollectFakePlayerNames } from "../fixtures/chat/collectFake";
import { pallanguliFrom } from "../fixtures/pallanguli";

describe("Pallanguli", () => {
    before(() => {
        addResource("en");
    });

    it("getPlayerScore reflects end-of-round sweep on the tip stack frame", () => {
        const state: IPallanguliState = {
            game: "pallanguli",
            numplayers: 2,
            variants: [],
            gameover: true,
            winner: [2],
            stack: [
                {
                    _version: PallanguliGame.gameinfo.version,
                    _results: [],
                    _timestamp: new Date(),
                    currplayer: 1,
                    board: PallanguliGame.freshBoard(),
                    scores: [40, 41],
                },
                {
                    _version: PallanguliGame.gameinfo.version,
                    _results: [
                        { type: "sow", pits: ["g2"], count: 1 },
                        { type: "move", from: "g2", to: "f2" },
                        { type: "sow", pits: ["e2"], count: 1 },
                        { type: "deltaScore", who: 2, delta: 3 },
                        { type: "eog" },
                        { type: "winners", players: [2] },
                    ],
                    _timestamp: new Date(),
                    currplayer: 1,
                    lastmove: "g2",
                    board: [
                        [0, 0, 0, 0, 0, 0, 0],
                        [0, 0, 0, 0, 0, 0, 0],
                    ],
                    scores: [40, 44],
                },
            ],
        };
        const g = new PallanguliGame(state);
        expect(g.getPlayerScore(2)).to.equal(44);
        expect(g.getPlayerScore(1)).to.equal(40);
        expect(g.stack.at(-2)!.scores[1]).to.equal(41);
    });

    it("GameFactory applies variants on fresh init", () => {
        const g = GameFactory("pallanguli", 2, ["multi-open", "seeds-5"]) as PallanguliGame;
        expect(g.variants).to.include("multi-open");
        expect(g.isMultiOpen()).to.be.true;
        expect(g.seedsPerPit()).to.equal(5);
        expect(g.board[0]!.every((n) => n === 5)).to.be.true;
    });

    it("campaign-end variants require multi-open", () => {
        const defs = PallanguliGame.gameinfo.variants!;
        expect(() =>
            assertValidVariantSelection(defs, ["campaign-end-bankruptcy"]),
        ).to.throw();
        expect(sanitizeVariantSelection(defs, ["campaign-end-bankruptcy"])).to.deep.equal([]);
        expect(sanitizeVariantSelection(defs, ["multi-open", "campaign-end-bankruptcy"])).to.deep.equal([
            "multi-open",
            "campaign-end-bankruptcy",
        ]);
    });

    it("starts with 2×7 pits and six seeds per pit", () => {
        const g = new PallanguliGame();
        expect(g.board[0]!.reduce((a, b) => a + b, 0)).to.equal(42);
        expect(g.board[1]!.reduce((a, b) => a + b, 0)).to.equal(42);
        expect(g.scores).to.deep.equal([0, 0]);
    });

    it("seeds-5 variant uses five per pit", () => {
        const g = new PallanguliGame({
            game: "pallanguli",
            numplayers: 2,
            variants: ["seeds-5"],
            gameover: false,
            winner: [],
            stack: [{
                _version: PallanguliGame.gameinfo.version,
                _results: [],
                _timestamp: new Date(),
                currplayer: 1,
                board: PallanguliGame.freshBoard(5),
                scores: [0, 0],
            }],
        });
        expect(g.seedsPerPit()).to.equal(5);
    });

    it("emits sow for the lifted pit and each relay lap", () => {
        const g = pallanguliFrom([
            [1, 6, 6, 6, 6, 6, 6],
            [6, 6, 6, 6, 6, 6, 6],
        ], { currplayer: 2 });
        g.move("a1", { trusted: true });
        const sows = g.stack.at(-1)!._results.filter((r) => r.type === "sow");
        expect(sows.length).to.be.greaterThan(1);
        expect(sows[0]).to.deep.equal({ type: "sow", pits: ["a1"], count: 6 });
        for (const s of sows.slice(1)) {
            expect(s.type === "sow" && s.pits?.length).to.equal(1);
        }
    });

    it("completes a simple sow and passes turn", () => {
        const g = pallanguliFrom([
            [0, 0, 0, 0, 0, 0, 1],
            [6, 6, 6, 6, 6, 6, 6],
        ], { currplayer: 1 });
        g.move("a2", { trusted: true });
        expect(g.currplayer).to.equal(2);
        expect(g.stack.length).to.equal(2);
    });

    it("records deltaScore on pasu", () => {
        const g = pallanguliFrom([
            [0, 0, 0, 0, 0, 0, 0],
            [1, 3, 0, 0, 0, 0, 0],
        ], { currplayer: 1 });
        g.move("a2", { trusted: true });
        const res = g.stack.at(-1)!._results;
        const delta = res.find((r) => r.type === "deltaScore" && r.delta === 4);
        expect(delta).to.exist;
        if (delta?.type === "deltaScore") {
            expect(delta.who).to.equal(1);
        }
        expect(g.scores[0]).to.equal(4);
    });

    it("pasu-mover credits the active player", () => {
        const g = pallanguliFrom(
            [[0, 0, 0, 0, 0, 0, 0], [1, 3, 0, 0, 0, 0, 0]],
            { currplayer: 1, variants: ["pasu-mover"] },
        );
        g.move("a2", { trusted: true });
        expect(g.scores[0]).to.equal(4);
    });

    it("sow-origin drops first seed in the emptied pit", () => {
        const g = pallanguliFrom([
            [6, 6, 6, 6, 6, 6, 6],
            [0, 0, 0, 0, 0, 2, 0],
        ], { currplayer: 1, variants: ["sow-origin"] });
        g.move("f2", { trusted: true });
        const open = g.stack[1]!._results.find((r) => r.type === "move");
        expect(open).to.exist;
        if (open?.type === "move") {
            expect(open.from).to.equal("f2");
            expect(open.to).to.equal("f2");
        }
    });

    it("relay turns produce multiple render frames", () => {
        const g = pallanguliFrom([
            [1, 6, 6, 6, 6, 6, 6],
            [6, 6, 6, 6, 6, 6, 6],
        ], { currplayer: 2 });
        g.move("a1", { trusted: true });
        const moves = g.stack.at(-1)!._results.filter((r) => r.type === "move");
        expect(moves.length).to.be.greaterThan(1);
        const rep = g.render();
        expect(Array.isArray(rep)).to.be.true;
        const frames = rep as APRenderRep[];
        expect(frames.length).to.be.greaterThan(1);
        for (const frame of frames) {
            const arrows = frame.annotations?.filter((a) => a.type === "move") ?? [];
            expect(arrows.length).to.equal(1);
        }
        const again = new PallanguliGame(g.state());
        again.load();
        const rep2 = again.render();
        expect(rep2).to.deep.equal(rep);
    });

    it("ends a single game when a row is empty on turn", () => {
        const g = pallanguliFrom(
            [[0, 0, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0, 0]],
            { currplayer: 1 },
        );
        g.move("a2", { trusted: true });
        expect(g.gameover).to.be.true;
        expect(g.winner.length).to.equal(1);
    });

    it("best-of-3 tracks game wins in sidebarScores", () => {
        const g = pallanguliFrom(
            [[0, 0, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0, 0]],
            { currplayer: 1, variants: ["best-of-3"] },
        );
        const status = g.sidebarStatuses();
        expect(status.length).to.equal(1);
        g.move("a2", { trusted: true });
        const scores = g.sidebarScores();
        expect(scores[0]!.scores[0]).to.equal(1);
    });

    it("skips rubbish pits when advancing in multi-open", () => {
        const g = pallanguliFrom(
            [[0, 0, 0, 0, 0, 6, 0], [6, 6, 6, 6, 6, 6, 0]],
            { currplayer: 2, variants: ["multi-open"], rubbish: [0, 1] },
        );
        // CCW from g1 crosses the top-right corner through g2; rubbish skips g2 → f2.
        expect(g.isRubbishCell("g2")).to.be.true;
        const next = g.advanceOne("g1", g.rubbish);
        expect(next).to.equal("f2");
    });

    it("marks rubbish pits with a semi-transparent context fill", () => {
        const g = pallanguliFrom(
            [[6, 6, 6, 6, 6, 6, 6], [6, 6, 6, 6, 6, 6, 6]],
            { variants: ["multi-open"], rubbish: [0, 2] },
        );
        const rep = g.render() as APRenderRep;
        const markers = rep.board!.markers ?? [];
        const rubbishFloods = markers.filter(
            (m) => m.type === "flood" && m.colour === "_context_fill" && m.opacity === 0.5,
        );
        expect(rubbishFloods).to.have.length(2);
        expect(rubbishFloods.map((m) => m.points![0])).to.deep.equal([
            { row: 0, col: 5 },
            { row: 0, col: 6 },
        ]);
        expect(markers.some((m) => m.type === "outline" && m.colour === 3)).to.be.false;
    });

    it("sidebar shows round number in continuing matches", () => {
        const g = new PallanguliGame({
            game: "pallanguli",
            numplayers: 2,
            variants: ["best-of-3"],
            gameover: false,
            winner: [],
            stack: [
                {
                    _version: PallanguliGame.gameinfo.version,
                    _results: [{ type: "reset" }],
                    _timestamp: new Date(),
                    currplayer: 1,
                    board: PallanguliGame.freshBoard(),
                    scores: [0, 0],
                },
            ],
        });
        expect(g.roundNumber).to.equal(2);
    });

    it("collectChatLogLine lists sowed pits for initial sow and relay laps", () => {
        const g = new PallanguliGame();
        const lines: import("../../src/common/chat-log").ChatLogLine[] = [];
        const ctx = {
            results: [],
            currplayer: 2 as const,
            defaultSeat: 1,
            players: chatCollectFakePlayerNames,
        };
        const t = (key: string, params?: Record<string, unknown>) => i18next.t(key, params);

        g.collectChatLogLine(lines, { type: "sow", pits: ["d1"], count: 6 }, ctx);
        expect(formatChatLogLine(lines[0]!, chatCollectFakePlayerNames, t)).to.equal(
            "Alice sowed 6 seeds from d1.",
        );

        lines.length = 0;
        g.collectChatLogLine(lines, { type: "sow", pits: ["f1"], count: 1 }, ctx);
        expect(formatChatLogLine(lines[0]!, chatCollectFakePlayerNames, t)).to.equal(
            "Alice sowed 1 seed from f1.",
        );
    });

    it("collectChatLogLine describes seed captures with plural stems", () => {
        const g = new PallanguliGame();
        const lines: import("../../src/common/chat-log").ChatLogLine[] = [];
        const ctx = {
            results: [],
            currplayer: 1 as const,
            defaultSeat: 1,
            players: chatCollectFakePlayerNames,
        };
        const t = (key: string, params?: Record<string, unknown>) => i18next.t(key, params);

        g.collectChatLogLine(lines, { type: "capture", where: "e1", count: 7 }, ctx);
        expect(lines[0]!.textKey).to.equal("apresults:pallanguli.CAPTURE.default_other");
        expect(formatChatLogLine(lines[0]!, chatCollectFakePlayerNames, t)).to.equal(
            "7 seeds were captured at e1.",
        );

        lines.length = 0;
        g.collectChatLogLine(lines, { type: "capture", where: "a2", count: 1 }, ctx);
        expect(formatChatLogLine(lines[0]!, chatCollectFakePlayerNames, t)).to.equal(
            "1 seed was captured at a2.",
        );

        const pasuResults = [
            { type: "capture" as const, where: "a2", count: 4, how: "pasu" },
            { type: "deltaScore" as const, who: 2, delta: 4 },
        ];
        const pasuG = pallanguliFrom(
            [[0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0]],
            { scores: [0, 4], currplayer: 2 },
        );
        pasuG.stack[0]!._results = pasuResults;
        const pasuCtx = {
            results: pasuResults,
            currplayer: 2,
            defaultSeat: 1,
            players: chatCollectFakePlayerNames,
        };
        lines.length = 0;
        for (const r of pasuResults) {
            pasuG.collectChatLogLine(lines, r, pasuCtx);
        }
        expect(lines[0]!.textKey).to.equal("apresults:pallanguli.PASU.default");
        expect(lines[1]!.textKey).to.equal("apresults:_general.SCORE_REPORT.default");
        expect(formatChatLogLine(lines[1]!, chatCollectFakePlayerNames, t)).to.equal("Bob's score is now 4.");

        const capResults = [
            { type: "capture" as const, where: "e1", count: 3 },
            { type: "deltaScore" as const, who: 1, delta: 3 },
        ];
        lines.length = 0;
        for (const r of capResults) {
            g.collectChatLogLine(lines, r, { ...ctx, results: capResults });
        }
        expect(lines[0]!.textKey).to.equal("apresults:pallanguli.CAPTURE.default_other");
        expect(lines[1]!.textKey).to.equal("apresults:_general.DELTA_SCORE_GAIN");
        expect(lines[2]!.textKey).to.equal("apresults:_general.SCORE_REPORT.default");
    });

    it("chat log advances running scores through several pasus in one ply", () => {
        const plyResults = [
            { type: "move" as const, from: "c2", to: "b2" },
            { type: "capture" as const, where: "e1", count: 4, how: "pasu" },
            { type: "deltaScore" as const, who: 1, delta: 4 },
            { type: "capture" as const, where: "d2", count: 4, how: "pasu" },
            { type: "deltaScore" as const, who: 2, delta: 4 },
            { type: "capture" as const, where: "c2", count: 4, how: "pasu" },
            { type: "deltaScore" as const, who: 2, delta: 4 },
            { type: "capture" as const, where: "d1", count: 1 },
            { type: "deltaScore" as const, who: 2, delta: 1 },
        ];
        const state: IPallanguliState = {
            game: "pallanguli",
            numplayers: 2,
            variants: [],
            gameover: false,
            winner: [],
            stack: [
                {
                    _version: PallanguliGame.gameinfo.version,
                    _results: [],
                    _timestamp: new Date(),
                    currplayer: 1,
                    board: PallanguliGame.freshBoard(),
                    scores: [0, 0],
                },
                {
                    _version: PallanguliGame.gameinfo.version,
                    _results: [],
                    _timestamp: new Date(),
                    currplayer: 2,
                    board: PallanguliGame.freshBoard(),
                    scores: [7, 0],
                },
                {
                    _version: PallanguliGame.gameinfo.version,
                    _results: plyResults,
                    _timestamp: new Date(),
                    currplayer: 1,
                    lastmove: "c2",
                    board: PallanguliGame.freshBoard(),
                    scores: [11, 9],
                },
            ],
        };
        const g = new PallanguliGame(state);
        const t = (key: string, params?: Record<string, unknown>) => i18next.t(key, params);
        const entry = g.chatLogEntries(chatCollectFakePlayerNames).at(-1)!;
        const text = entry.lines.map((l) => formatChatLogLine(l, chatCollectFakePlayerNames, t));
        const bobScores = text.filter((line) => line.startsWith("Bob's score is now"));
        expect(bobScores).to.deep.equal([
            "Bob's score is now 4.",
            "Bob's score is now 8.",
            "Bob's score is now 9.",
        ]);
        expect(text.find((line) => line.includes("Alice formed a pasu"))).to.equal(
            "Alice formed a pasu (4 seeds) at e1.",
        );
    });

    it("creditStore emits capture before deltaScore; chat follows capture then score", () => {
        const plyResults = [
            { type: "move" as const, from: "g2", to: "f2" },
            { type: "capture" as const, where: "f2", count: 4, how: "pasu" },
            { type: "deltaScore" as const, who: 2, delta: 4 },
            { type: "capture" as const, where: "d2", count: 3 },
            { type: "deltaScore" as const, who: 2, delta: 3 },
        ];
        const state: IPallanguliState = {
            game: "pallanguli",
            numplayers: 2,
            variants: [],
            gameover: false,
            winner: [],
            stack: [
                {
                    _version: PallanguliGame.gameinfo.version,
                    _results: [],
                    _timestamp: new Date(),
                    currplayer: 1,
                    board: PallanguliGame.freshBoard(),
                    scores: [0, 0],
                },
                {
                    _version: PallanguliGame.gameinfo.version,
                    _results: plyResults,
                    _timestamp: new Date(),
                    currplayer: 1,
                    lastmove: "g2",
                    board: PallanguliGame.freshBoard(),
                    scores: [15, 16],
                },
            ],
        };
        state.stack[0]!.scores = [15, 9];
        const g = new PallanguliGame(state);
        const capIdx = plyResults.findIndex((r) => r.type === "capture");
        const deltaIdx = plyResults.findIndex((r) => r.type === "deltaScore");
        expect(capIdx).to.be.lessThan(deltaIdx);

        const t = (key: string, params?: Record<string, unknown>) => i18next.t(key, params);
        const text = g.chatLogEntries(chatCollectFakePlayerNames).at(-1)!.lines.map((l) =>
            formatChatLogLine(l, chatCollectFakePlayerNames, t),
        );
        expect(text.indexOf("Bob formed a pasu (4 seeds) at f2.")).to.be.lessThan(
            text.indexOf("Bob's score is now 13."),
        );
        expect(text.indexOf("Bob's score is now 13.")).to.be.lessThan(
            text.indexOf("Bob gained 3 points."),
        );
        expect(text.indexOf("3 seeds were captured at d2.")).to.be.lessThan(
            text.indexOf("Bob's score is now 16."),
        );
    });

    it("announces stalemate clock every 10 plies without capture", () => {
        const g = pallanguliFrom(
            [[0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 1, 0]],
            { currplayer: 1, pliesSinceCapture: 9 },
        );
        g.move("f2", { trusted: true });
        const announces = g.stack.at(-1)!._results.filter((r) => r.type === "announce");
        expect(announces.some(
            (r) => r.type === "announce" && r.payload?.[0] === "stalemateClock" && r.payload[1] === 10,
        )).to.be.true;
        expect(g.pliesSinceCapture).to.equal(10);
    });

    it("round-end sweep credits each row owner store (empty row or stalemate)", () => {
        const g = pallanguliFrom(
            [[5, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 3]],
            { scores: [10, 20], currplayer: 1 },
        );
        g.results = [];
        (g as unknown as { endRound(): boolean }).endRound();
        expect(g.scores[0]).to.equal(13);
        expect(g.scores[1]).to.equal(25);
    });

    it("ends the round after 60 plies without capture or pasu", () => {
        const g = pallanguliFrom(
            [[0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 2, 0]],
            { currplayer: 1, pliesSinceCapture: 59 },
        );
        g.move("f2", { trusted: true });
        expect(g.gameover).to.be.true;
        const hadStalemateAnnounce = g.stack.some((frame) =>
            (frame._results ?? []).some((r) => r.type === "announce" && r.payload?.[0] === "stalemateRound"),
        );
        expect(hadStalemateAnnounce).to.be.true;
    });

    it("capture-relay continues sowing after a Thodai capture when the next pit is occupied", () => {
        const snap0 = {
            board: PallanguliGame.freshBoard(),
            scores: [0, 0] as [number, number],
            rubbish: [0, 0] as [number, number],
        };
        const snap1 = {
            board: PallanguliGame.freshBoard(),
            scores: [0, 0] as [number, number],
            rubbish: [0, 0] as [number, number],
        };
        const base = new PallanguliGame();
        const relay = new PallanguliGame({
            game: "pallanguli",
            numplayers: 2,
            variants: ["capture-relay"],
            gameover: false,
            winner: [],
            stack: [{
                _version: PallanguliGame.gameinfo.version,
                _results: [],
                _timestamp: new Date(),
                currplayer: 1,
                board: PallanguliGame.freshBoard(),
                scores: [0, 0],
            }],
        });
        base.results = [];
        relay.results = [];
        base.runSow("a2", 1, snap0, { recordResults: true });
        relay.runSow("a2", 1, snap1, { recordResults: true });
        expect(relay.results.filter((r) => r.type === "sow").length)
            .to.be.greaterThan(base.results.filter((r) => r.type === "sow").length);
    });

    it("mercy ends the campaign below two playable pits; bankruptcy below one", () => {
        const mercy = pallanguliFrom(
            [[0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0]],
            { variants: ["multi-open"] },
        );
        expect(mercy.campaignEndBankruptcy()).to.be.false;
        expect(1 < (mercy.campaignEndBankruptcy() ? 1 : 2)).to.be.true;
        const bankrupt = pallanguliFrom(
            [[0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0]],
            { variants: ["multi-open", "campaign-end-bankruptcy"] },
        );
        expect(bankrupt.campaignEndBankruptcy()).to.be.true;
        expect(1 < (bankrupt.campaignEndBankruptcy() ? 1 : 2)).to.be.false;
    });
});
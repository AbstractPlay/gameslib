/* eslint-disable @typescript-eslint/no-unused-expressions */
import "mocha";
import { expect } from "chai";
import i18next from "i18next";
import {
    SuffragettoGame,
    type IMoveState,
    type ISuffragettoState,
    type ExchangeState,
} from "../../src/games/suffragetto";
import { isPrisonCustody, parseCellKey, STARTING_PIECES, yardCellsFor } from "../../src/games/suffragetto/board";
import type { playerid, rank } from "../../src/games/suffragetto/board";
import type { ChatLogLine } from "../../src/common/chat-log.js";

type BoardCell = [string, [playerid, rank]];

function suffFrom(opts: {
    board?: BoardCell[];
    prison?: rank[];
    hospital?: rank[];
    currplayer?: playerid;
    exchange?: ExchangeState;
    stack?: IMoveState[];
}): SuffragettoGame {
    const moveState: IMoveState = {
        _version: SuffragettoGame.gameinfo.version,
        _results: [],
        _timestamp: new Date(),
        currplayer: opts.currplayer ?? 1,
        board: new Map(opts.board ?? []),
        prison: opts.prison ?? [],
        hospital: opts.hospital ?? [],
        exchange: opts.exchange,
    };
    const state: ISuffragettoState = {
        game: "suffragetto",
        numplayers: 2,
        variants: [],
        gameover: false,
        winner: [],
        stack: opts.stack ?? [moveState],
    };
    return new SuffragettoGame(state);
}

describe("Suffragetto", () => {
    it("starts with fixed piece counts and empty captives", () => {
        const g = new SuffragettoGame();
        expect(g.currplayer).to.equal(1);
        expect(g.prison).to.deep.equal([]);
        expect(g.hospital).to.deep.equal([]);
        expect(g.board.size).to.equal(STARTING_PIECES.length);
        let p1 = 0;
        let p2 = 0;
        let leaders = 0;
        for (const p of STARTING_PIECES) {
            const cell = g.coords2algebraic(p.col, p.row);
            const on = g.board.get(cell);
            expect(on).to.deep.equal([p.player, p.leader ? 2 : 1]);
            if (p.player === 1) {
                p1++;
            } else {
                p2++;
            }
            if (p.leader) {
                leaders++;
            }
        }
        expect(p1).to.equal(21);
        expect(p2).to.equal(21);
        expect(leaders).to.equal(10);
    });

    it("forbids voluntary entry into own forbidden hall and holding yards", () => {
        const commons = "h14";
        const g = suffFrom({
            currplayer: 1,
            board: [
                ["g6", [1, 1]],
                [commons, [2, 1]],
            ],
        });
        expect(g.validateMove(`g6-${commons}`).valid).to.be.false;
        const yard = g.coords2algebraic(1, 11);
        expect(g.validateMove(`g6-${yard}`).valid).to.be.false;
    });

    it("does not capture when the victim is outside the Arena", () => {
        const g = suffFrom({
            currplayer: 1,
            board: [
                ["b7", [1, 2]],
                ["c7", [2, 1]],
            ],
        });
        const mv = "b7-d7";
        expect(g.validateMove(mv).valid).to.be.true;
        g.move(mv);
        expect(g.board.get("c7")).to.deep.equal([2, 1]);
        expect(g.board.get("d7")).to.deep.equal([1, 2]);
        expect(g.prison).to.deep.equal([]);
        expect(g.hospital).to.deep.equal([]);
    });

    it("emits capture results after the move leg that caused them", () => {
        const g = suffFrom({
            currplayer: 1,
            board: [
                ["h8", [1, 1]],
                ["i7", [2, 1]],
            ],
        });
        g.move("h8xj6");
        const res = g.stack[g.stack.length - 1]!._results;
        const moveIdx = res.findIndex(r => r.type === "move" && r.from === "h8" && r.to === "j6");
        const capIdx = res.findIndex(r => r.type === "capture" && r.where === "i7");
        expect(moveIdx).to.be.greaterThan(-1);
        expect(capIdx).to.be.greaterThan(moveIdx);
    });

    it("collectChatLogLine logs arena captures", () => {
        const g = suffFrom({
            currplayer: 1,
            board: [
                ["h8", [1, 1]],
                ["i7", [2, 1]],
            ],
        });
        g.move("h8xj6");
        const caps = g.stack[g.stack.length - 1]!._results.filter(r => r.type === "capture");
        expect(caps).to.have.length(1);
        const lines: ChatLogLine[] = [];
        const ctx = { results: caps, currplayer: 2, defaultSeat: 1, players: ["Alice", "Bob"] };
        expect(g.collectChatLogLine(lines, caps[0]!, ctx)).to.equal(true);
        expect(lines[0]!.textKey).to.equal("apresults:_general.CAPTURE.nowhat");
        expect(lines[0]!.textParams?.where).to.equal("i7");
    });

    it("captures in the Arena on a diagonal hop for rank-and-file", () => {
        const g = suffFrom({
            currplayer: 1,
            board: [
                ["h8", [1, 1]],
                ["i7", [2, 1]],
            ],
        });
        const mv = "h8xj6";
        expect(g.validateMove(mv).valid).to.be.true;
        expect(g.validateMove("h8-j6").valid).to.be.false;
        g.move(mv);
        expect(g.board.has("i7")).to.be.false;
        expect(g.hospital).to.deep.equal([1]);
        expect(g.board.get("p1")).to.deep.equal([2, 1]);
    });

    it("sidebarScores counts captives in custody and staging yards", () => {
        const g = suffFrom({
            prison: [1],
            hospital: [1, 1],
        });
        const scores = g.sidebarScores();
        expect(scores).to.have.length(1);
        expect(scores[0]!.scores).to.deep.equal([2, 1]);
        const yardKey = yardCellsFor(2)[0]!;
        const [yc, yr] = parseCellKey(yardKey);
        const yardAlg = g.coords2algebraic(yc, yr);
        g.board.set(yardAlg, [1, 1]);
        expect(g.sidebarScores()[0]!.scores).to.deep.equal([2, 2]);
    });

    it("fills prison slots b17 then a17 for captured Suffragettes", () => {
        const g = suffFrom({
            currplayer: 2,
            board: [
                ["i8", [2, 1]],
                ["h7", [1, 1]],
            ],
        });
        g.move("i8xg6");
        expect(g.prison).to.deep.equal([1]);
        expect(g.board.get("b17")).to.deep.equal([1, 1]);
    });

    it("reports complete -1 when only the start cell is selected", () => {
        const g = suffFrom({
            currplayer: 1,
            board: [
                ["e6", [1, 1]],
                ["f6", [1, 1]],
            ],
        });
        const v = g.validateMove("e6");
        expect(v.valid).to.be.true;
        expect(v.complete).to.equal(-1);
    });

    it("preserves canrender on an invalid destination click", () => {
        const g = suffFrom({
            currplayer: 1,
            board: [["g6", [1, 1]]],
        });
        const click = g.handleClick("g6", 13, 6);
        expect(click.valid).to.be.false;
        expect(click.move).to.equal("g6");
        expect(click.canrender).to.equal(true);
        expect(click.complete).to.equal(-1);
    });

    it("extends the wire when clicking a destination (playground reloads state each click)", () => {
        const g = suffFrom({
            currplayer: 1,
            board: [
                ["e6", [1, 1]],
            ],
        });
        const [dx, dy] = g.algebraic2coords("d7");
        const click = g.handleClick("e6", dy, dx);
        expect(click.valid).to.be.true;
        expect(click.move).to.equal("e6-d7");
        expect(click.complete).to.be.greaterThan(-1);
    });

    it("prompts for a destination after a start cell is chosen", () => {
        const g = suffFrom({
            currplayer: 1,
            board: [["e6", [1, 1]]],
        });
        const v = g.validateMove("e6");
        expect(v.message).to.equal(i18next.t("apgames:validation.suffragetto.SELECT_DESTINATION"));
    });

    it("rejects mixing an adjacent step with hops in one turn", () => {
        const g = suffFrom({
            currplayer: 1,
            board: [
                ["e6", [1, 1]],
                ["h7", [2, 1]],
            ],
        });
        expect(g.validateMove("e6-d7xh7").valid).to.be.false;
    });

    it("ends the move after a non-capturing hop with no further hops", () => {
        const g = suffFrom({
            currplayer: 1,
            board: [
                ["g5", [1, 1]],
                ["h6", [1, 1]],
            ],
        });
        const v = g.validateMove("g5-i7");
        expect(v.valid).to.be.true;
        expect(v.complete).to.equal(1);
    });

    it("ends the move after a plain step", () => {
        const g = suffFrom({
            currplayer: 1,
            board: [["e6", [1, 1]]],
        });
        const v = g.validateMove("e6-d7");
        expect(v.valid).to.be.true;
        expect(v.complete).to.equal(1);
    });

    it("builds a second hop leg from the simulated prefix board (i9-i11-i13)", () => {
        const g = suffFrom({
            currplayer: 1,
            board: [
                ["i9", [1, 1]],
                ["i10", [2, 1]],
                ["i12", [2, 1]],
            ],
        });
        expect(g.validateMove("i11-i13").valid).to.be.false;
        const g2 = suffFrom({
            currplayer: 1,
            board: [
                ["i11", [1, 1]],
                ["i12", [2, 1]],
            ],
        });
        expect(g2.validateMove("i11-i13").valid).to.be.true;
        const first = "i9-i11";
        expect(g.validateMove(first).valid).to.be.true;
        expect(g.validateMove("i9-i11-i13").valid).to.be.true;
        const [col, row] = g.algebraic2coords("i13");
        const click = g.handleClick(first, row, col);
        expect(click.valid).to.be.true;
        expect(click.move).to.equal("i9-i11-i13");
    });

    it("requires x on a leader capture hop (i9xi11 not i9-i11)", () => {
        const g = suffFrom({
            currplayer: 1,
            board: [
                ["i9", [1, 2]],
                ["i10", [2, 1]],
            ],
        });
        expect(g.validateMove("i9xi11").valid).to.be.true;
        expect(g.validateMove("i9-i11").valid).to.be.false;
    });

    it("reports complete 0 when further hops are available", () => {
        const g = suffFrom({
            currplayer: 1,
            board: [
                ["h8", [1, 1]],
                ["i7", [2, 1]],
                ["k5", [2, 1]],
            ],
        });
        const partial = "h8xj6";
        const v = g.validateMove(partial);
        expect(v.valid).to.be.true;
        expect(v.complete).to.equal(0);
    });

    it("resets partial selection when clicking another friendly piece", () => {
        const g = suffFrom({
            currplayer: 1,
            board: [
                ["e6", [1, 1]],
                ["f6", [1, 1]],
            ],
        });
        g.move("e6", { partial: true });
        const click = g.handleClick("e6", 11, 5);
        expect(click.valid).to.be.true;
        expect(click.move).to.equal("f6");
    });

    it("reports UNCONTROLLED when clicking an enemy piece", () => {
        const g = suffFrom({
            currplayer: 1,
            board: [
                ["e6", [1, 1]],
                ["f6", [2, 1]],
            ],
        });
        const click = g.handleClick("", 11, 5);
        expect(click.valid).to.be.false;
        expect(click.message).to.equal(i18next.t("apgames:validation._general.UNCONTROLLED"));
        g.move("e6", { partial: true });
        const partialClick = g.handleClick("e6", 11, 5);
        expect(partialClick.valid).to.be.false;
        expect(partialClick.message).to.equal(i18next.t("apgames:validation._general.UNCONTROLLED"));
    });

    it("wins when six pieces occupy the opponent building", () => {
        const commonsCells = ["h14", "i14", "j14", "h13", "i13", "j13"];
        const board: BoardCell[] = commonsCells.map(c => [c, [1, 1] as [playerid, rank]]);
        board.push(["c11", [1, 1]]);
        const g = suffFrom({ currplayer: 1, board });
        g.move("c11-d11");
        expect(g.gameover).to.be.true;
        expect(g.winner).to.deep.equal([1]);
        const five = commonsCells.slice(0, 5).map(c => [c, [1, 1] as [playerid, rank]] as BoardCell);
        five.push(["c11", [1, 1]]);
        const g2 = suffFrom({ currplayer: 1, board: five });
        g2.move("c11-d11");
        expect(g2.gameover).to.be.false;
    });

    it("offers exchange only with twelve captives each and empty yards", () => {
        const g = suffFrom({
            currplayer: 1,
            prison: Array(12).fill(1 as rank),
            hospital: Array(12).fill(1 as rank),
            board: [["e6", [1, 1]]],
        });
        expect(g.getButtons().some(b => b.move === "exchange ")).to.be.true;
        expect(g.validateMove("exchange").complete).to.equal(-1);
        expect(g.validateMove("exchange3").valid).to.be.true;
        const ref = new SuffragettoGame();
        const occupiedYard = ref.coords2algebraic(1, 11);
        const blocked = suffFrom({
            currplayer: 1,
            prison: Array(12).fill(1 as rank),
            hospital: Array(12).fill(1 as rank),
            board: [
                ["e6", [1, 1]],
                [occupiedYard, [1, 1]],
            ],
        });
        expect(blocked.getButtons().some(b => b.move === "exchange ")).to.be.false;
    });

    it("after deny the proposer must play a board move only", () => {
        const g = suffFrom({
            currplayer: 1,
            board: [["e6", [1, 1]]],
            prison: Array(12).fill(1 as rank),
            hospital: Array(12).fill(1 as rank),
        });
        g.move("exchange2");
        expect(g.currplayer).to.equal(2);
        expect(g.exchange?.count).to.equal(2);
        g.move("exchange-deny");
        expect(g.currplayer).to.equal(1);
        expect(g.exchange?.step).to.equal("denied");
        expect(g.validateMove("exchange2").valid).to.be.false;
        expect(g.validateMove("e6").valid).to.be.true;
    });

    it("exchange release clicks rank-and-file on staging alone; leader after custody", () => {
        const prison: rank[] = [2, ...Array(11).fill(1 as rank)];
        const g = suffFrom({
            currplayer: 1,
            board: [["e6", [1, 1]]],
            prison: [...prison],
            hospital: Array(12).fill(1 as rank),
            exchange: { proposer: 1, step: "releaseProposer", count: 1 },
        });
        const leaderAlg = [...g.board.entries()].find(([cell, pc]) => {
            if (pc[0] !== 1 || pc[1] !== 2) {
                return false;
            }
            const [c, r] = g.algebraic2coords(cell);
            return isPrisonCustody(c, r);
        })![0]!;
        const rankAlg = [...g.board.entries()].find(([cell, pc]) => {
            if (pc[0] !== 1 || pc[1] !== 1) {
                return false;
            }
            const [c, r] = g.algebraic2coords(cell);
            return isPrisonCustody(c, r);
        })![0]!;
        const [b6c, b6r] = g.algebraic2coords("b6");
        const [b5c, b5r] = g.algebraic2coords("b5");
        const stagingOnly = g.handleClick("", b6r, b6c);
        expect(stagingOnly.valid).to.be.true;
        expect(stagingOnly.move).to.equal("b6");
        const gLeader = suffFrom({
            currplayer: 1,
            board: [["e6", [1, 1]]],
            prison: [...prison],
            hospital: [2, ...Array(11).fill(1 as rank)],
            exchange: { proposer: 1, step: "releaseProposer", count: 1 },
        });
        const [lc, lr] = gLeader.algebraic2coords(leaderAlg);
        const leaderPick = gLeader.handleClick("", lr, lc);
        expect(leaderPick.move).to.equal("*");
        const leaderToYard = gLeader.handleClick(leaderPick.move, b6r, b6c);
        expect(leaderToYard.move).to.equal("*b6");
        const gRankFirst = suffFrom({
            currplayer: 1,
            board: [["e6", [1, 1]]],
            prison: [...prison],
            hospital: Array(12).fill(1 as rank),
            exchange: { proposer: 1, step: "releaseProposer", count: 1 },
        });
        const [rc, rr] = gRankFirst.algebraic2coords(rankAlg);
        const rankPick = gRankFirst.handleClick("", rr, rc);
        expect(rankPick.move).to.equal("");
        const rankToYard = gRankFirst.handleClick(rankPick.move, b5r, b5c);
        expect(rankToYard.move).to.equal("b5");
        const gLeaderThenRank = suffFrom({
            currplayer: 1,
            board: [["e6", [1, 1]]],
            prison: [...prison],
            hospital: [2, ...Array(11).fill(1 as rank)],
            exchange: { proposer: 1, step: "releaseProposer", count: 1 },
        });
        const [lc2, lr2] = gLeaderThenRank.algebraic2coords(leaderAlg);
        const [rc2, rr2] = gLeaderThenRank.algebraic2coords(rankAlg);
        gLeaderThenRank.handleClick("", lr2, lc2);
        gLeaderThenRank.handleClick("", rr2, rc2);
        const clearsLeader = gLeaderThenRank.handleClick("", b5r, b5c);
        expect(clearsLeader.move).to.equal("b5");
    });

    it("rejects proposer releasing more leaders than opponent has in custody", () => {
        const g = suffFrom({
            currplayer: 2,
            board: [["f7", [1, 1]]],
            prison: [2, 2, ...Array(11).fill(1 as rank)],
            hospital: [2, 2, 2, ...Array(10).fill(1 as rank)],
            exchange: { proposer: 2, step: "releaseProposer", count: 3, proposerRanks: [] },
        });
        expect(g.validateMove("*p12,*p15,*p17").valid).to.be.false;
        expect(g.validateMove("*p12,*p15,p17").valid).to.be.true;
    });

    it("opponent cannot release leaders if the proposer released none", () => {
        const g = suffFrom({
            currplayer: 1,
            board: [["f7", [1, 1]]],
            prison: [2, 2, ...Array(11).fill(1 as rank)],
            hospital: [2, 2, 2, ...Array(10).fill(1 as rank)],
            exchange: {
                proposer: 2,
                step: "releaseOpponent",
                count: 3,
                proposerRanks: [1, 1, 1],
                opponentRanks: [],
            },
        });
        expect(g.validateMove("b6,b5,b4").valid).to.be.true;
        expect(g.validateMove("*b6,b5,b4").valid).to.be.false;
        expect(g.validateMove("*b6").valid).to.be.false;
    });

    it("opponent may release fewer leaders than the proposer released", () => {
        const g = suffFrom({
            currplayer: 1,
            board: [["f7", [1, 1]]],
            prison: [2, 2, ...Array(11).fill(1 as rank)],
            hospital: [2, 2, 2, ...Array(10).fill(1 as rank)],
            exchange: {
                proposer: 2,
                step: "releaseOpponent",
                count: 3,
                proposerRanks: [2, 2, 1],
                opponentRanks: [],
            },
        });
        expect(g.validateMove("b6,b5,b4").valid).to.be.true;
        expect(g.validateMove("*b6,b5,b4").valid).to.be.true;
        expect(g.validateMove("*b6,*b5,b4").valid).to.be.true;
        expect(g.validateMove("*b6,*b5,*b4").valid).to.be.false;
    });

    it("keeps partial release preview when a further staging click is illegal", () => {
        const g = suffFrom({
            currplayer: 2,
            board: [["f7", [1, 1]]],
            prison: [2, 2, ...Array(11).fill(1 as rank)],
            hospital: [2, 2, 2, ...Array(10).fill(1 as rank)],
            exchange: { proposer: 2, step: "releaseProposer", count: 3, proposerRanks: [] },
        });
        const wire = "*p12,*p13";
        const pending = g.validateMove(wire);
        expect(pending.valid).to.be.true;
        expect(pending.canrender).to.be.true;
        const [lc, lr] = g.algebraic2coords("p1");
        const bad = g.handleClick(wire, lr, lc);
        expect(bad.valid).to.be.false;
        expect(bad.move).to.equal(wire);
        expect(bad.canrender).to.be.true;
    });

    it("accept flow stages releases manually then requires a board move from the proposer", () => {
        const prison: rank[] = Array(12).fill(1);
        const hospital: rank[] = Array(12).fill(1);
        const g = suffFrom({
            currplayer: 1,
            board: [["e6", [1, 1]]],
            prison: [...prison],
            hospital: [...hospital],
        });
        g.move("exchange2");
        g.move("exchange-accept");
        expect(g.currplayer).to.equal(1);
        expect(g.exchange?.step).to.equal("releaseProposer");
        const pliesBeforeRelease = g.stack.length;
        g.move("b6,b5");
        expect(g.stack.length).to.equal(pliesBeforeRelease + 1);
        expect(g.currplayer).to.equal(2);
        expect(g.exchange?.step).to.equal("releaseOpponent");
        g.move("p17,p16");
        expect(g.currplayer).to.equal(1);
        expect(g.exchange?.step).to.equal("boardOnly");
        expect(g.prison.length).to.equal(10);
        expect(g.hospital.length).to.equal(10);
        g.move("e6");
        expect(g.exchange).to.equal(undefined);
        expect(g.currplayer).to.equal(2);
    });

    it("round-trips serialize with captives and exchange state", () => {
        const g = suffFrom({
            currplayer: 2,
            board: [["e6", [1, 1]]],
            prison: [1, 2],
            hospital: [2],
            exchange: { proposer: 1, step: "response", count: 3 },
        });
        const g2 = new SuffragettoGame(g.serialize());
        expect(g2.prison).to.deep.equal([1, 2]);
        expect(g2.hospital).to.deep.equal([2]);
        expect(g2.exchange).to.deep.equal({ proposer: 1, step: "response", count: 3 });
        expect(g2.currplayer).to.equal(2);
    });
});
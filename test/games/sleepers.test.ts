import "mocha";
import { expect } from "chai";
import { games } from "../../src/games";
import { replacer } from "../../src/common/index.js";
import { SleepersGame } from "../../src/games/sleepers.js";
import { emptyOpeningStack, gameFrom, gameFromStack0 } from "../fixtures/sleepers/helpers.js";
import { beforeRingleaderPlyBoard } from "../fixtures/sleepers/ringleader-diversion-regression.js";
import {
    AGENT_COUNTS,
    AGENT_TYPE_CODE,
    AGENT_TYPES,
    RESERVE_SORT_NAMES,
    TILES_PER_PLAYER,
    buildSeatBagUids,
    expandAgentMultiset,
    parseAgentUid,
    type AgentType,
} from "../../src/games/sleepers/agents.js";
import { drawFromBag, buildSeatBags } from "../../src/games/sleepers/pool.js";
import { plyStateAfterInProgress } from "../../src/games/sleepers/moves.js";
import {
    SLEEPERS_GRAPH,
    cellCount,
    isPerimeterCell,
    lineThrough,
    neighbours,
    oppositePairsForCell,
    stepCell,
} from "../../src/games/sleepers/graph.js";
import {
    MORALE_ELIMINATION_KILLS,
    attritionEliminationOwners,
    captureEliminationOwners,
    checkGoals,
    eogReasonForWinners,
    countsAsMilitiaForCapture,
    countsAsScientistForLiberation,
    hasLiberationWin,
    hasSuccessWin,
    killAgentOnBoard,
} from "../../src/games/sleepers/goals.js";
import {
    policeJumpFromCell,
    policeJumpsFrom,
    policeNextJumpLands,
    policePathIsComplete,
} from "../../src/games/sleepers/police.js";
import {
    isMainRecruitSegment,
    parseRecruitSegment,
    parseRecruiterSegment,
} from "../../src/games/sleepers/moves.js";
import { boardHasEmptyCell } from "../../src/games/sleepers/recruitment.js";
import type { HexDir } from "../../src/common/graphs/hextri.js";
import type { playerid } from "../../src/games/sleepers/agents.js";
import type { BoardAgent } from "../../src/games/sleepers.js";
import type { APRenderRep } from "@abstractplay/renderer/build/schemas/schema";
import { agentPieceKey, SLEEPER_SYMBOL_OPACITY } from "../../src/games/sleepers/glyphs.js";
import { assertChatLogParity } from "../fixtures/chat/helpers.js";
import { formatChatLogEntryNodes } from "../../src/common/chat-log.js";
import { addResource } from "../../src/index.js";
import { redactMoveStateForExport, redactStackForPlayer } from "../../src/games/sleepers/strip.js";
import i18next from "i18next";

describe("Sleepers", () => {
    it("is registered in the game catalogue", () => {
        expect(games.has("sleepers")).to.equal(true);
        expect(games.get("sleepers")).to.equal(SleepersGame);
    });

    it("declares experimental catalogue flags without random-start", () => {
        expect(SleepersGame.gameinfo.flags).to.include.members([
            "experimental",
            "custom-colours",
            "no-moves",
            "custom-randomization",
        ]);
        expect(SleepersGame.gameinfo.flags).to.not.include("random-start");
        expect(SleepersGame.gameinfo.uid).to.equal("sleepers");
        expect(SleepersGame.gameinfo.playercounts).to.deep.equal([2, 3]);
    });

    it("returns an empty public movelist while in progress", () => {
        const g = new SleepersGame(2);
        expect(g.moves()).to.deep.equal([]);
        const g3 = new SleepersGame(3);
        expect(g3.moves()).to.deep.equal([]);
    });

    it("accepts 2p and 3p constructors", () => {
        const two = new SleepersGame(2);
        expect(two.numplayers).to.equal(2);
        expect(two.hands).to.have.length(2);
        const three = new SleepersGame(3);
        expect(three.numplayers).to.equal(3);
        expect(three.bags).to.have.length(3);
    });

    it("loads fixed fixture stacks without dealing", () => {
        const hands: string[][] = [["1/scientist/0", "1/scientist/1"], ["2/militia/0"]];
        const bags: string[][] = [["1/militia/0"], ["2/militia/1", "2/militia/2"]];
        const g = gameFromStack0({ currplayer: 2, hands, bags }, 2);
        expect(g.currplayer).to.equal(2);
        expect(g.hands[0]).to.deep.equal(["1/scientist/0", "1/scientist/1"]);
        expect(g.bags[1]).to.deep.equal(["2/militia/1", "2/militia/2"]);
        expect(g.typesByUid.get("1/scientist/0")!.type).to.equal("scientist");
        expect(g.board.size).to.equal(0);
    });

    it("new game deals four tiles per seat and leaves 26 in each bag", () => {
        const g = new SleepersGame(2);
        expect(g.hands[0]).to.have.length(4);
        expect(g.hands[1]).to.have.length(4);
        expect(g.bags[0]).to.have.length(26);
        expect(g.bags[1]).to.have.length(26);
        expect(g.typesByUid.size).to.equal(60);
    });

    describe("agents and pool", () => {
        it("multiset matches rulebook counts and sums to 30", () => {
            expect(TILES_PER_PLAYER).to.equal(30);
            expect(AGENT_COUNTS.scientist).to.equal(8);
            expect(AGENT_COUNTS.militia).to.equal(5);
            expect(AGENT_COUNTS.saboteur).to.equal(1);
            expect(expandAgentMultiset()).to.have.length(30);
        });

        it("buildSeatBagUids assigns 30 unique uids for one seat", () => {
            const uids = buildSeatBagUids(1);
            expect(uids).to.have.length(30);
            expect(new Set(uids).size).to.equal(30);
            for (const uid of uids) {
                expect(parseAgentUid(uid).owner).to.equal(1);
            }
        });

        it("drawFromBag shuffles, shrinks the bag, and appends to hand", () => {
            const bags = buildSeatBags(1);
            const hands = [[] as string[]];
            expect(bags[0]).to.have.length(30);
            const first = drawFromBag(bags, hands, 0);
            expect(first).to.be.a("string");
            expect(bags[0]).to.have.length(29);
            expect(hands[0]).to.have.length(1);
            expect(hands[0]![0]).to.equal(first);
        });

        it("shuffle-before-draw does not always return the same tile from a fresh bag", () => {
            const drawn = new Set<string>();
            for (let trial = 0; trial < 6; trial++) {
                const bags = [["a", "b", "c", "d", "e", "f"]];
                const hands = [[] as string[]];
                const uid = drawFromBag(bags, hands, 0);
                expect(uid).to.be.a("string");
                drawn.add(uid!);
            }
            expect(drawn.size).to.be.greaterThan(1);
        });
    });

    function sleeperAt(
        cell: string,
        type: AgentType,
        owner: playerid,
        faceUp = false,
    ): [string, BoardAgent] {
        const uid = `${owner}/${type}/9`;
        return [cell, { uid, owner, type, faceUp }];
    }

    function wakeFixture(
        entries: Array<[string, BoardAgent]>,
        currplayer: playerid = 1,
    ): ReturnType<typeof gameFrom> {
        const types = new Map(entries.map(([, a]) => [a.uid, { type: a.type, owner: a.owner }]));
        return gameFrom(
            {
                currplayer,
                board: new Map(entries),
                hands: [["1/scientist/0"], ["2/militia/0"]],
                bags: [["1/militia/1"], ["2/militia/1"]],
                typesByUid: types,
            },
            2,
        );
    }

    describe("recruit ply", () => {
        it("places a face-down agent and advances turn with public lastmove", () => {
            const uid = "1/scientist/0";
            const g = gameFrom(
                {
                    currplayer: 1,
                    hands: [[uid, "1/militia/0"], ["2/militia/0"]],
                    bags: [[], ["2/militia/1"]],
                },
                2,
            );
            g.move("recruit@a1,0");
            expect(g.board.get("a1")).to.deep.include({ uid, owner: 1, faceUp: false, type: "scientist" });
            expect(g.hands[0]).to.deep.equal(["1/militia/0"]);
            expect(g.currplayer).to.equal(2);
            expect(g.lastmove).to.equal("recruit@a1");
            expect(g.stack).to.have.length(2);
            const place = g.results.find((r) => r.type === "place");
            expect(place).to.deep.include({ type: "place", where: "a1", what: uid, how: "recruit" });
        });

        it("refills to four tiles when hand size was at most four before draw step", () => {
            const bag = ["1/police/0", "1/police/1", "1/recruiter/0"];
            const g = gameFrom(
                {
                    currplayer: 1,
                    hands: [["1/scientist/0"], ["2/militia/0"]],
                    bags: [bag, ["2/militia/1"]],
                },
                2,
            );
            g.move("recruit@e5,0");
            expect(g.hands[0]).to.have.length(3);
            expect(g.bags[0]).to.have.length(0);
        });

        it("skips draw when hand already has more than four tiles", () => {
            const g = gameFrom(
                {
                    currplayer: 1,
                    hands: [
                        ["1/scientist/0", "1/scientist/1", "1/scientist/2", "1/militia/0", "1/militia/1"],
                        [],
                    ],
                    bags: [["1/police/0"], []],
                },
                2,
            );
            g.move("recruit@a2,0");
            expect(g.hands[0]).to.have.length(4);
            expect(g.bags[0]).to.have.length(1);
        });

        it("round-trips through serialize after recruit", () => {
            const g = gameFrom(
                {
                    currplayer: 1,
                    hands: [["1/scientist/0"], ["2/militia/0"]],
                    bags: [["1/militia/1"], ["2/militia/1"]],
                },
                2,
            );
            g.move("recruit@c5,0");
            const json = JSON.stringify(g.state(), replacer);
            const restored = new SleepersGame(json);
            expect(restored.board.get("c5")?.uid).to.equal("1/scientist/0");
            expect(restored.currplayer).to.equal(2);
        });

        it("randomMove returns a valid recruit when one exists", () => {
            const g = gameFrom(
                {
                    currplayer: 1,
                    hands: [["1/scientist/0"], []],
                    bags: [[], []],
                },
                2,
            );
            const wire = g.randomMove();
            expect(wire).to.match(/^recruit@[a-z]\d+,/);
            expect(g.validateMove(wire).complete).to.equal(1);
        });
    });

    describe("wake ply", () => {
        it("one activation is legal with complete 0 (optional second)", () => {
            const g = wakeFixture([sleeperAt("a1", "scientist", 1)]);
            const v = g.validateMove("wake@a1");
            expect(v.valid).to.equal(true);
            expect(v.complete).to.equal(0);
        });

        it("commits a single wake and advances the turn", () => {
            const g = wakeFixture([sleeperAt("b2", "militia", 1)]);
            g.move("wake@b2");
            expect(g.board.get("b2")!.faceUp).to.equal(true);
            expect(g.currplayer).to.equal(2);
            expect(g.lastmove).to.equal("wake@b2");
        });

        it("allows two wakes in one ply with complete 1", () => {
            const g = wakeFixture([sleeperAt("a1", "scientist", 1), sleeperAt("c3", "militia", 1)]);
            const v = g.validateMove("wake@a1; wake@c3");
            expect(v.valid).to.equal(true);
            expect(v.complete).to.equal(1);
            g.move("wake@a1; wake@c3");
            expect(g.board.get("a1")!.faceUp).to.equal(true);
            expect(g.board.get("c3")!.faceUp).to.equal(true);
        });

        it("rejects recruit and wake in the same ply", () => {
            const g = wakeFixture([sleeperAt("a1", "scientist", 1)]);
            g.hands[0] = ["1/recruiter/0"];
            expect(g.validateMove("recruit@d4,0").valid).to.equal(true);
            expect(g.validateMove("recruit@d4,0; wake@a1").valid).to.equal(false);
            expect(g.validateMove("wake@a1; recruit@d4,0").valid).to.equal(false);
        });

        it("stays incomplete when the second wake is invalid", () => {
            const g = wakeFixture([sleeperAt("a1", "scientist", 1)]);
            const v = g.validateMove("wake@a1; wake@missing");
            expect(v.valid).to.equal(true);
            expect(v.complete).to.equal(-1);
        });

        it("inProgress applies only complete prefix when the second wake is unfinished", () => {
            const g = wakeFixture([sleeperAt("a1", "scientist", 1)]);
            const mid = g.inProgress("wake@a1; wake@missing");
            expect(mid.board.get("a1")!.faceUp).to.equal(true);
        });

        it("partial move flips a trailing wake while the ply still needs a follow-up ability", () => {
            const firstWake = "a1";
            const diversionCell = "c4";
            const adjacent = neighbours(diversionCell)[0]!;
            const g = wakeFixture([
                sleeperAt(firstWake, "scientist", 1),
                sleeperAt(diversionCell, "diversion", 1),
                sleeperAt(adjacent, "militia", 2),
            ]);
            const wire = `wake@${firstWake}; wake@${diversionCell}`;
            const v = g.validateMove(wire);
            expect(v.valid).to.equal(true);
            expect(v.complete).to.equal(-1);
            g.move(wire, { partial: true });
            expect(g.board.get(diversionCell)!.faceUp).to.equal(true);
        });

        it("handleClick keeps interim preview when a second wake targets an awake sleeper", () => {
            const g = wakeFixture([
                sleeperAt("a1", "scientist", 1, false),
                sleeperAt("b2", "militia", 1, true),
            ]);
            const [c1, r1] = SLEEPERS_GRAPH.algebraic2coords("a1");
            const [c2, r2] = SLEEPERS_GRAPH.algebraic2coords("b2");
            const first = g.handleClick("", r1, c1);
            expect(first.valid).to.equal(true);
            expect(first.complete).to.equal(0);
            expect(first.canrender).to.equal(true);
            const second = g.handleClick(first.move, r2, c2);
            expect(second.valid).to.equal(false);
            expect(second.move).to.equal(first.move);
            expect(second.canrender).to.equal(true);
            expect(second.complete).to.equal(0);
        });

        it("handleClick appends a wake segment", () => {
            const g = wakeFixture([sleeperAt("a1", "scientist", 1)]);
            const [col, row] = SLEEPERS_GRAPH.algebraic2coords("a1");
            const click = g.handleClick("", row, col);
            expect(click.valid).to.equal(true);
            expect(click.move).to.equal("wake@a1");
            expect(click.complete).to.equal(0);
        });

        it("handleClick wakes a sleeper when the client passes a board legend key as piece", () => {
            const g = wakeFixture([sleeperAt("a1", "scientist", 1)]);
            const [col, row] = SLEEPERS_GRAPH.algebraic2coords("a1");
            const boardPieceKey = agentPieceKey(1, "scientist", "sleeper");
            const click = g.handleClick("", row, col, boardPieceKey);
            expect(click.valid).to.equal(true);
            expect(click.move).to.equal("wake@a1");
            expect(click.complete).to.equal(0);
        });

        it("handleClick selects a hand tile by legend key then completes recruit on the board", () => {
            const g = new SleepersGame(2);
            const uid = g.hands[0]![0]!;
            const type = parseAgentUid(uid).type;
            const handKey = agentPieceKey(1, type, "active");
            const pick = g.handleClick("", -1, -1, handKey);
            expect(pick.valid).to.equal(true);
            expect(pick.move).to.equal("recruit@,0");
            expect(pick.complete).to.equal(-1);
            const cell = (SLEEPERS_GRAPH.listCells() as string[]).find((c) => !g.board.has(c))!;
            const place = clickCell(g, pick.move, cell);
            expect(place.valid).to.equal(true);
            expect(place.move).to.equal(`recruit@${cell},0`);
            expect(place.complete).to.equal(1);
        });

        it("completes partial recruit when the client still passes a board legend key as piece", () => {
            const g = gameFrom(
                {
                    hands: [
                        ["1/scientist/0", "1/police/1", "1/militia/2", "1/ringleader/3"],
                        ["2/scientist/4", "2/police/5", "2/militia/6", "2/ringleader/7"],
                    ],
                    bags: [[], []],
                },
                2,
            );
            const handIndex = 1;
            const uid = g.hands[0]![handIndex]!;
            const type = parseAgentUid(uid).type;
            const handKey = agentPieceKey(1, type, "active");
            const pick = g.handleClick("", -1, -1, handKey);
            expect(pick.move).to.equal(`recruit@,${handIndex}`);
            const cell = (SLEEPERS_GRAPH.listCells() as string[]).find((c) => !g.board.has(c))!;
            const [col, row] = SLEEPERS_GRAPH.algebraic2coords(cell);
            const boardPieceKey = agentPieceKey(2, "militia", "sleeper");
            const place = g.handleClick(pick.move, row, col, boardPieceKey);
            expect(place.valid).to.equal(true);
            expect(place.move).to.equal(`recruit@${cell},${handIndex}`);
        });

        function clickCell(g: ReturnType<typeof gameFrom>, move: string, cell: string, piece?: string) {
            const [col, row] = SLEEPERS_GRAPH.algebraic2coords(cell);
            return g.handleClick(move, row, col, piece);
        }

        it("handleClick rejects an eliminated seat with INACTIVE_SEAT on validateMove", () => {
            addResource("en");
            const g = gameFrom(
                {
                    currplayer: 1,
                    eliminated: [true, false],
                    board: new Map([sleeperAt("a1", "scientist", 1)]),
                    hands: [[], ["2/militia/0"]],
                    bags: [[], ["2/militia/1"]],
                    typesByUid: new Map([["1/scientist/9", { type: "scientist", owner: 1 }]]),
                },
                2,
            );
            expect(clickCell(g, "", "a1").valid).to.equal(false);
            expect(g.validateMove("wake@a1").message).to.equal(
                i18next.t("apgames:validation.sleepers.INACTIVE_SEAT"),
            );
            const withHand = gameFrom(
                {
                    currplayer: 1,
                    eliminated: [true, false],
                    hands: [["1/scientist/0"], ["2/militia/0"]],
                    bags: [[], ["2/militia/1"]],
                },
                2,
            );
            expect(withHand.validateMove("recruit@d4,0").message).to.equal(
                i18next.t("apgames:validation.sleepers.INACTIVE_SEAT"),
            );
        });

        it("validateMove reports ELIMINATED_OWNER for a sleeper whose owner was eliminated", () => {
            addResource("en");
            const cell = "a1";
            const g = gameFrom(
                {
                    currplayer: 2,
                    eliminated: [true, false],
                    board: new Map([sleeperAt(cell, "scientist", 1)]),
                    hands: [[], ["2/militia/0"]],
                    bags: [[], ["2/militia/1"]],
                    typesByUid: new Map([["1/scientist/9", { type: "scientist", owner: 1 }]]),
                },
                2,
            );
            expect(g.validateMove(`wake@${cell}`).message).to.equal(
                i18next.t("apgames:validation.sleepers.ELIMINATED_OWNER", { where: cell }),
            );
        });

        it("handleClick builds diversion@from,to in two clicks", () => {
            const diversionCell = "c4";
            const adjacent = neighbours(diversionCell)[0]!;
            const board = new Map<string, BoardAgent>([
                [diversionCell, { uid: "1/diversion/0", owner: 1, type: "diversion", faceUp: false }],
                [adjacent, { uid: "2/militia/0", owner: 2, type: "militia", faceUp: false }],
            ]);
            const empty = (SLEEPERS_GRAPH.listCells() as string[]).find(
                (c) => !board.has(c) && c !== adjacent && c !== diversionCell,
            )!;
            const types = new Map([...board.values()].map((a) => [a.uid, { type: a.type!, owner: a.owner }]));
            const g = gameFrom(
                {
                    currplayer: 1,
                    board,
                    hands: [["1/scientist/0"], ["2/militia/0"]],
                    bags: [["1/militia/1"], ["2/militia/1"]],
                    typesByUid: types,
                },
                2,
            );
            const wakeClick = clickCell(g, "", diversionCell);
            expect(wakeClick.valid).to.equal(true);
            expect(wakeClick.move).to.equal(`wake@${diversionCell}`);
            const partial = clickCell(g, wakeClick.move, adjacent);
            expect(partial.move).to.equal(`wake@${diversionCell}; diversion@${adjacent}`);
            const done = clickCell(g, partial.move, empty);
            expect(done.valid).to.equal(true);
            expect(done.move).to.equal(`wake@${diversionCell}; diversion@${adjacent},${empty}`);
        });

        it("handleClick appends informant@ after an informant wake", () => {
            const informantCell = "c4";
            const target = neighbours(informantCell)[0]!;
            const board = new Map<string, BoardAgent>([
                [informantCell, { uid: "1/informant/0", owner: 1, type: "informant", faceUp: false }],
                [target, { uid: "2/scientist/0", owner: 2, type: "scientist", faceUp: true }],
            ]);
            const types = new Map([...board.values()].map((a) => [a.uid, { type: a.type!, owner: a.owner }]));
            const g = gameFrom(
                {
                    currplayer: 1,
                    board,
                    hands: [["1/scientist/0"], ["2/militia/0"]],
                    bags: [["1/militia/1"], ["2/militia/1"]],
                    typesByUid: types,
                },
                2,
            );
            const wakeClick = clickCell(g, "", informantCell);
            const follow = clickCell(g, wakeClick.move, target);
            expect(follow.valid).to.equal(true);
            expect(follow.move).to.equal(`wake@${informantCell}; informant@${target}`);
        });
    });

    describe("graph", () => {
        it("hexhex-5 has 61 cells", () => {
            expect(cellCount()).to.equal(61);
        });

        it("exposes perimeter and neighbour helpers", () => {
            const corner = "a1";
            expect(SLEEPERS_GRAPH.graph.hasNode(corner)).to.equal(true);
            expect(isPerimeterCell(corner)).to.equal(true);
            expect(neighbours(corner).length).to.be.greaterThan(0);
            expect(oppositePairsForCell(corner).length).to.be.greaterThan(0);
        });

        it("lineThrough returns an axial ray including the start cell", () => {
            const line = lineThrough("c5", "E");
            expect(line[0]).to.equal("c5");
            expect(line.length).to.be.greaterThan(1);
            for (const cell of line) {
                expect(SLEEPERS_GRAPH.graph.hasNode(cell)).to.equal(true);
            }
        });
    });

    it("emptyOpeningStack matches fresh constructor shape", () => {
        const s = emptyOpeningStack(3, 1);
        expect(s.eliminated).to.deep.equal([false, false, false]);
        expect(s.kills).to.deep.equal([0, 0, 0]);
        expect(s.hands.every((h) => h.length === 0)).to.equal(true);
    });

    it("renders a hex-of-hex board shell", () => {
        const g = gameFrom({ currplayer: 1 }, 2);
        const rep = g.render();
        expect(rep.board).to.deep.include({ style: "hex-of-hex", minWidth: 5, maxWidth: 9 });
        expect(rep.renderer).to.equal(undefined);
        expect(rep.pieces).to.be.a("string");
    });

    it("uses nestorgames default agent colours (white, black, grey)", () => {
        const g = gameFrom({}, 3);
        expect(g.getPlayerColour(1)).to.deep.equal({ func: "custom", default: "#ffffff", palette: 1 });
        expect(g.getPlayerColour(2)).to.deep.equal({ func: "custom", default: "#000000", palette: 2 });
        expect(g.getPlayerColour(3)).to.deep.equal({ func: "custom", default: "#888888", palette: 3 });
    });

    describe("render and sidebar", () => {
        function symbolOpacity(rep: APRenderRep, key: string): number | undefined {
            const raw = rep.legend?.[key];
            if (raw === undefined) {
                return undefined;
            }
            const layers = Array.isArray(raw) ? raw : [raw];
            for (const layer of layers) {
                if (typeof layer === "object" && layer.name !== undefined && layer.name !== "piece") {
                    return layer.opacity ?? 1;
                }
            }
            return undefined;
        }

        function sleeperAt(cell: string, type: AgentType, owner: playerid, faceUp: boolean): BoardAgent {
            return { uid: `${owner}/${type}/0`, owner, type, faceUp };
        }

        it("uses full symbol opacity for face-up agents and dim for face-down sleepers", () => {
            const g = gameFrom(
                {
                    board: new Map([
                        ["a1", sleeperAt("a1", "scientist", 1, true)],
                        ["b2", sleeperAt("b2", "militia", 1, false)],
                    ]),
                },
                2,
            );
            const rep = g.render();
            const activeKey = agentPieceKey(1, "scientist", "active");
            const sleeperKey = agentPieceKey(1, "militia", "sleeper");
            expect(rep.pieces).to.include(activeKey);
            expect(rep.pieces).to.include(sleeperKey);
            expect(symbolOpacity(rep, activeKey)).to.equal(1);
            expect(symbolOpacity(rep, sleeperKey)).to.equal(SLEEPER_SYMBOL_OPACITY);
            const activeGlyphs = Array.isArray(rep.legend![activeKey])
                ? rep.legend![activeKey]
                : [rep.legend![activeKey]];
            const overlay = activeGlyphs!.find((g) => g && typeof g === "object" && "name" in g && g.name !== "piece");
            expect(overlay?.name).to.equal("scientist");
        });

        function pieceKeyInArea(
            area: NonNullable<APRenderRep["areas"]>[number],
            key: string,
        ): boolean {
            if (area.type !== "pieces") {
                return false;
            }
            return area.pieces.some((p) => (typeof p === "string" ? p : p.piece) === key);
        }

        it("renders unknown hand tiles as disc-only glyphs", () => {
            const uid = "1/scientist/9";
            const types = new Map([[uid, { type: "scientist" as AgentType, owner: 1 as playerid }]]);
            const g = gameFrom(
                {
                    hands: [[uid], []],
                    typesByUid: types,
                },
                2,
            );
            g.typesByUid.delete(uid);
            const rep = g.render();
            const unknownKey = agentPieceKey(1, undefined, "unknown");
            expect(rep.areas?.some((a) => pieceKeyInArea(a, unknownKey))).to.equal(true);
            expect(symbolOpacity(rep, unknownKey)).to.equal(undefined);
        });

        it("hand tiles are plain legend keys without name captions", () => {
            const uid = "1/scientist/0";
            const types = new Map([[uid, { type: "scientist" as AgentType, owner: 1 as playerid }]]);
            const g = gameFrom({ hands: [[uid], []], typesByUid: types }, 2);
            const handArea = g
                .render()
                .areas?.find(
                    (a) =>
                        a.type === "pieces" &&
                        typeof a.label !== "string" &&
                        a.label.textKey.includes("LABEL_HAND"),
                );
            expect(handArea).to.not.equal(undefined);
            expect(typeof handArea!.pieces[0]).to.equal("string");
        });

        it("reserve rows show only × counts under glyphs", () => {
            const militiaUid = "1/militia/1";
            const types = new Map([
                [militiaUid, { type: "militia" as AgentType, owner: 1 as playerid }],
            ]);
            const g = gameFrom({ bags: [[militiaUid], []], typesByUid: types }, 2);
            const reserveArea = g
                .render()
                .areas?.find(
                    (a) =>
                        a.type === "pieces" &&
                        typeof a.label !== "string" &&
                        a.label.textKey.includes("LABEL_RESERVE"),
                );
            const militiaKey = agentPieceKey(1, "militia", "active");
            const row = reserveArea!.pieces.find(
                (p) => typeof p !== "string" && p.piece === militiaKey,
            );
            expect((row as { text?: string }).text).to.equal("×1");
        });

        it("includes a non-clickable agent key with all eleven types by default", () => {
            const g = gameFrom({}, 2);
            const key = g.render().areas?.find((a) => a.type === "key");
            expect(key).to.not.equal(undefined);
            if (key === undefined || key.type !== "key") {
                return;
            }
            expect(key.clickable).to.equal(false);
            expect(key.list).to.have.length(AGENT_TYPES.length);
            const names = key.list.map((e) => e.name);
            for (const type of AGENT_TYPES) {
                expect(names).to.include(RESERVE_SORT_NAMES[type]);
            }
        });

        it("hide-agent-key omits the key area", () => {
            const g = gameFrom({}, 2);
            const rep = g.render({ altDisplays: ["hide-agent-key"] });
            expect(rep.areas?.find((a) => a.type === "key")).to.equal(undefined);
        });

        it("omits hand and reserve areas for eliminated seats", () => {
            const g = gameFrom(
                {
                    hands: [["1/scientist/0"], ["2/militia/0"]],
                    bags: [["1/police/0"], ["2/police/1"]],
                    eliminated: [false, true],
                },
                2,
            );
            const rep = g.render();
            const pieceAreas = (rep.areas ?? []).filter((a) => a.type === "pieces");
            expect(pieceAreas.every((a) => a.ownerMark === undefined)).to.equal(true);
            expect(pieceAreas.length).to.be.greaterThan(0);
            const labelKey = (a: (typeof pieceAreas)[number]) =>
                typeof a.label === "string" ? a.label : a.label.textKey;
            expect(pieceAreas.every((a) => labelKey(a).includes("validation.sleepers.LABEL_"))).to.equal(
                true,
            );
        });

        it("sidebar supply is hand plus bag and zero when eliminated", () => {
            const g = gameFrom(
                {
                    hands: [["1/scientist/0", "1/militia/0"], ["2/police/0"]],
                    bags: [["1/recruiter/0"], []],
                    eliminated: [false, true],
                },
                2,
            );
            const row = g.sidebarScores()[0]!;
            expect(row.scores).to.deep.equal([3, 0]);
        });
    });

    it("uses skip-turn turn model", () => {
        const g = gameFrom({ currplayer: 1, eliminated: [false, true] }, 2);
        expect(g.turnModel()).to.equal("skip-turn");
        expect(g.eliminated[1]).to.equal(true);
    });

    describe("abilities 6a — saboteur and diversion", () => {
        function abilityFixture(
            board: Map<string, BoardAgent>,
            currplayer: playerid = 1,
        ): ReturnType<typeof gameFrom> {
            const types = new Map(
                [...board.values()].map((a) => [a.uid, { type: a.type, owner: a.owner }]),
            );
            return gameFrom(
                {
                    currplayer,
                    board,
                    hands: [["1/scientist/0"], ["2/militia/0"]],
                    bags: [["1/militia/1"], ["2/militia/1"]],
                    typesByUid: types,
                    kills: [0, 0],
                    graveyard: [],
                },
                2,
            );
        }

        it("saboteur wake kills itself and all adjacent agents", () => {
            const board = new Map<string, BoardAgent>([
                ["d4", { uid: "1/saboteur/0", owner: 1, type: "saboteur", faceUp: false }],
                ["d5", { uid: "2/scientist/0", owner: 2, type: "scientist", faceUp: true }],
            ]);
            for (const n of neighbours("d4")) {
                if (!board.has(n)) {
                    board.set(n, { uid: `1/militia/${n}`, owner: 1, type: "militia", faceUp: false });
                }
            }
            const g = abilityFixture(board);
            g.move("wake@d4");
            expect(g.board.has("d4")).to.equal(false);
            expect(g.board.has("d5")).to.equal(false);
            expect(g.kills[0]).to.be.greaterThan(0);
            expect(g.kills[1]).to.be.greaterThan(0);
            expect(g.graveyard.length).to.be.greaterThan(1);
        });

        it("render shows exit marks on every saboteur blast cell during a partial wake", () => {
            const sabCell = "c5";
            const board = new Map<string, BoardAgent>([
                [
                    sabCell,
                    { uid: "1/saboteur/0", owner: 1, type: "saboteur", faceUp: false },
                ],
                [
                    "c4",
                    { uid: "2/scientist/2", owner: 2, type: "scientist", faceUp: false },
                ],
            ]);
            for (const n of neighbours(sabCell)) {
                if (!board.has(n)) {
                    board.set(n, {
                        uid: `1/militia/${n}`,
                        owner: 1,
                        type: "militia",
                        faceUp: false,
                    });
                }
            }
            const g = abilityFixture(board);
            g.move(`wake@${sabCell}`, { partial: true, trusted: true });
            const destroyed = g.results
                .filter((r) => r.type === "destroy" && r.where !== undefined)
                .map((r) => r.where!.toLowerCase());
            expect(destroyed.length).to.be.greaterThan(1);
            const exitAnn = g.render().annotations?.find((a) => a.type === "exit");
            expect(exitAnn).to.not.equal(undefined);
            const marked =
                (exitAnn as { targets: { row: number; col: number }[] }).targets.map((t) =>
                    SLEEPERS_GRAPH.coords2algebraic(t.col, t.row).toLowerCase(),
                ) ?? [];
            expect(marked.sort()).to.deep.equal([...new Set(destroyed)].sort());
        });

        it("diversion alone on the board completes on wake alone", () => {
            const board = new Map<string, BoardAgent>([
                ["c4", { uid: "1/diversion/0", owner: 1, type: "diversion", faceUp: false }],
            ]);
            const g = abilityFixture(board);
            const v = g.validateMove("wake@c4");
            expect(v.valid).to.equal(true);
            expect(v.complete).to.equal(0);
            g.move("wake@c4");
            expect(g.board.get("c4")?.faceUp).to.equal(true);
            expect(g.currplayer).to.equal(2);
        });

        it("diversion with a non-adjacent agent requires diversion@from,to", () => {
            const diversionCell = "c4";
            const distant = (SLEEPERS_GRAPH.listCells() as string[]).find(
                (c) => c !== diversionCell && !neighbours(diversionCell).includes(c),
            )!;
            const board = new Map<string, BoardAgent>([
                [diversionCell, { uid: "1/diversion/0", owner: 1, type: "diversion", faceUp: false }],
                [distant, { uid: "2/militia/0", owner: 2, type: "militia", faceUp: false }],
            ]);
            const g = abilityFixture(board);
            const pending = g.validateMove(`wake@${diversionCell}`);
            expect(pending.valid).to.equal(true);
            expect(pending.complete).to.equal(-1);
            const empty = (SLEEPERS_GRAPH.listCells() as string[]).find(
                (c) => !board.has(c),
            )!;
            g.move(`wake@${diversionCell}; diversion@${distant},${empty}`);
            expect(g.board.get(empty)?.uid).to.equal("2/militia/0");
        });

        it("diversion with an adjacent agent requires diversion@from,to", () => {
            const diversionCell = "c4";
            const adjacent = neighbours(diversionCell)[0]!;
            const board = new Map<string, BoardAgent>([
                [diversionCell, { uid: "1/diversion/0", owner: 1, type: "diversion", faceUp: false }],
                [adjacent, { uid: "2/militia/0", owner: 2, type: "militia", faceUp: false }],
            ]);
            const g = abilityFixture(board);
            const pending = g.validateMove(`wake@${diversionCell}`);
            expect(pending.valid).to.equal(true);
            expect(pending.complete).to.equal(-1);
        });

        it("diversion relocates an agent without flipping", () => {
            const diversionCell = "c4";
            const adjacent = neighbours(diversionCell)[0]!;
            const board = new Map<string, BoardAgent>([
                [diversionCell, { uid: "1/diversion/0", owner: 1, type: "diversion", faceUp: false }],
                [adjacent, { uid: "2/militia/0", owner: 2, type: "militia", faceUp: false }],
            ]);
            const empty = (SLEEPERS_GRAPH.listCells() as string[]).find(
                (c) => !board.has(c) && c !== adjacent && c !== diversionCell,
            )!;
            const g = abilityFixture(board);
            g.move(`wake@${diversionCell}; diversion@${adjacent},${empty}`);
            const moved = g.board.get(empty);
            expect(moved?.uid).to.equal("2/militia/0");
            expect(moved?.faceUp).to.equal(false);
            expect(g.board.has(adjacent)).to.equal(false);
            expect(g.board.get(diversionCell)?.faceUp).to.equal(true);
            const moveAnn = g.render().annotations?.find((a) => a.type === "move");
            expect(moveAnn).to.not.equal(undefined);
            const endpoints =
                (moveAnn as { targets: { row: number; col: number }[] }).targets.map((t) =>
                    SLEEPERS_GRAPH.coords2algebraic(t.col, t.row).toLowerCase(),
                );
            expect(endpoints).to.deep.equal([adjacent.toLowerCase(), empty.toLowerCase()]);
        });
    });

    describe("abilities 6b — informant", () => {
        function abilityFixture(
            board: Map<string, BoardAgent>,
            currplayer: playerid = 1,
        ): ReturnType<typeof gameFrom> {
            const types = new Map(
                [...board.values()].map((a) => [a.uid, { type: a.type, owner: a.owner }]),
            );
            return gameFrom(
                {
                    currplayer,
                    board,
                    hands: [["1/scientist/0"], ["2/militia/0"]],
                    bags: [["1/militia/1"], ["2/militia/1"]],
                    typesByUid: types,
                    kills: [0, 0],
                    graveyard: [],
                },
                2,
            );
        }

        it("informant alone on the board completes on wake alone", () => {
            const board = new Map<string, BoardAgent>([
                ["c4", { uid: "1/informant/0", owner: 1, type: "informant", faceUp: false }],
            ]);
            const g = abilityFixture(board);
            const v = g.validateMove("wake@c4");
            expect(v.valid).to.equal(true);
            expect(v.complete).to.equal(0);
            g.move("wake@c4");
            expect(g.board.get("c4")?.faceUp).to.equal(true);
            expect(g.currplayer).to.equal(2);
        });

        it("validateMove does not mutate the live board during simulation", () => {
            const informantCell = "c4";
            const other = neighbours(informantCell)[0]!;
            const board = new Map<string, BoardAgent>([
                [informantCell, { uid: "1/informant/0", owner: 1, type: "informant", faceUp: false }],
                [other, { uid: "2/scientist/0", owner: 2, type: "scientist", faceUp: true }],
            ]);
            const g = abilityFixture(board);
            const wire = `wake@${informantCell}; informant@${other}`;
            g.validateMove(wire);
            expect(g.board.get(informantCell)?.faceUp).to.equal(false);
            expect(g.board.get(other)?.faceUp).to.equal(true);
        });

        it("informant with another agent requires informant@target", () => {
            const informantCell = "c4";
            const other = neighbours(informantCell)[0]!;
            const board = new Map<string, BoardAgent>([
                [informantCell, { uid: "1/informant/0", owner: 1, type: "informant", faceUp: false }],
                [other, { uid: "2/militia/0", owner: 2, type: "militia", faceUp: false }],
            ]);
            const g = abilityFixture(board);
            const pending = g.validateMove(`wake@${informantCell}`);
            expect(pending.valid).to.equal(true);
            expect(pending.complete).to.equal(-1);
        });

        it("informant flip to face-up does not run the target on-reveal ability", () => {
            const informantCell = "c4";
            const saboteurCell = neighbours(informantCell)[0]!;
            const board = new Map<string, BoardAgent>([
                [informantCell, { uid: "1/informant/0", owner: 1, type: "informant", faceUp: false }],
                [saboteurCell, { uid: "2/saboteur/0", owner: 2, type: "saboteur", faceUp: false }],
            ]);
            const g = abilityFixture(board);
            const wire = `wake@${informantCell}; informant@${saboteurCell}`;
            const v = g.validateMove(wire);
            expect(v.valid, JSON.stringify(v)).to.equal(true);
            expect(v.complete).to.equal(0);
            g.move(wire);
            expect(g.board.get(saboteurCell)?.faceUp).to.equal(true);
            expect(g.board.has(saboteurCell)).to.equal(true);
            expect(g.board.has(informantCell)).to.equal(true);
            expect(g.kills).to.deep.equal([0, 0]);
        });

        it("informant can flip an active agent face-down", () => {
            const informantCell = "c4";
            const other = neighbours(informantCell)[0]!;
            const board = new Map<string, BoardAgent>([
                [informantCell, { uid: "1/informant/0", owner: 1, type: "informant", faceUp: false }],
                [other, { uid: "2/scientist/0", owner: 2, type: "scientist", faceUp: true }],
            ]);
            const g = abilityFixture(board);
            g.move(`wake@${informantCell}; informant@${other}`);
            expect(g.board.get(other)?.faceUp).to.equal(false);
        });

        it("re-wake after informant flip-down runs on-reveal ability", () => {
            const informantCell = "c4";
            const saboteurCell = neighbours(informantCell)[0]!;
            const board = new Map<string, BoardAgent>([
                [informantCell, { uid: "1/informant/0", owner: 1, type: "informant", faceUp: false }],
                [saboteurCell, { uid: "1/saboteur/0", owner: 1, type: "saboteur", faceUp: true }],
            ]);
            for (const n of neighbours(saboteurCell)) {
                if (!board.has(n) && n !== informantCell) {
                    board.set(n, { uid: `2/militia/${n}`, owner: 2, type: "militia", faceUp: false });
                }
            }
            const g = abilityFixture(board);
            g.move(`wake@${informantCell}; informant@${saboteurCell}`);
            expect(g.board.get(saboteurCell)?.faceUp).to.equal(false);
            expect(g.kills).to.deep.equal([0, 0]);
            const afterFlip = new Map(
                [...g.board.entries()].map(([cell, agent]) => [cell, { ...agent }]),
            );
            const g2 = gameFrom(
                {
                    currplayer: 1,
                    board: afterFlip,
                    hands: g.hands.map((h) => [...h]),
                    bags: g.bags.map((b) => [...b]),
                    typesByUid: new Map(g.typesByUid),
                    kills: [...g.kills],
                    graveyard: [...g.graveyard],
                },
                2,
            );
            g2.move(`wake@${saboteurCell}`);
            expect(g2.board.has(saboteurCell)).to.equal(false);
            expect(g2.kills[0]).to.be.greaterThan(0);
        });
    });

    describe("abilities 6c — police", () => {
        const DIRS: HexDir[] = ["NE", "E", "SE", "SW", "W", "NW"];

        function abilityFixture(
            board: Map<string, BoardAgent>,
            currplayer: playerid = 1,
        ): ReturnType<typeof gameFrom> {
            const types = new Map(
                [...board.values()].map((a) => [a.uid, { type: a.type, owner: a.owner }]),
            );
            return gameFrom(
                {
                    currplayer,
                    board,
                    hands: [["1/scientist/0"], ["2/militia/0"]],
                    bags: [["1/militia/1"], ["2/militia/1"]],
                    typesByUid: types,
                    kills: [0, 0],
                    graveyard: [],
                },
                2,
            );
        }

        function findJumpLine(): { police: string; over: string; land: string } {
            for (const police of SLEEPERS_GRAPH.listCells() as string[]) {
                for (const dir of DIRS) {
                    const over = stepCell(police, dir);
                    if (over === undefined) {
                        continue;
                    }
                    const land = stepCell(over, dir);
                    if (land === undefined) {
                        continue;
                    }
                    return { police, over, land };
                }
            }
            throw new Error("no jump line on board");
        }

        function findDoubleJumpFixture(): {
            board: Map<string, BoardAgent>;
            start: string;
            land1: string;
            land2: string;
        } {
            const enemy = (cell: string): BoardAgent => ({
                uid: `2/militia/${cell}`,
                owner: 2,
                type: "militia",
                faceUp: false,
            });
            const policeAt = (cell: string): BoardAgent => ({
                uid: `1/police/${cell}`,
                owner: 1,
                type: "police",
                faceUp: false,
            });
            for (const start of SLEEPERS_GRAPH.listCells() as string[]) {
                for (const dir1 of DIRS) {
                    const over1 = stepCell(start, dir1);
                    if (over1 === undefined) {
                        continue;
                    }
                    const land1 = stepCell(over1, dir1);
                    if (land1 === undefined) {
                        continue;
                    }
                    for (const dir2 of DIRS) {
                        const over2 = stepCell(land1, dir2);
                        if (over2 === undefined) {
                            continue;
                        }
                        const land2 = stepCell(over2, dir2);
                        if (land2 === undefined) {
                            continue;
                        }
                        const occupied = new Set([start, over1, land1, over2, land2]);
                        if (occupied.size < 5) {
                            continue;
                        }
                        const board = new Map<string, BoardAgent>([
                            [start, policeAt(start)],
                            [over1, enemy(over1)],
                            [over2, enemy(over2)],
                        ]);
                        if (policePathIsComplete(board, 1, start, [start, land1, land2])) {
                            return { board, start, land1, land2 };
                        }
                    }
                }
            }
            throw new Error("no double-jump fixture on board");
        }

        function findBranchingJumpStart(): { start: string; jumps: ReturnType<typeof policeJumpsFrom> } {
            for (const start of SLEEPERS_GRAPH.listCells() as string[]) {
                const jumps: ReturnType<typeof policeJumpsFrom> = [];
                for (const dir of DIRS) {
                    const over = stepCell(start, dir);
                    if (over === undefined) {
                        continue;
                    }
                    const land = stepCell(over, dir);
                    if (land === undefined) {
                        continue;
                    }
                    jumps.push({ over, land, dir });
                }
                const uniqueLand = new Set(jumps.map((j) => j.land));
                if (uniqueLand.size >= 2) {
                    return { start, jumps };
                }
            }
            throw new Error("no branching jump start on board");
        }

        it("police with no capture jump completes on wake alone", () => {
            const board = new Map<string, BoardAgent>([
                ["c4", { uid: "1/police/0", owner: 1, type: "police", faceUp: false }],
            ]);
            const g = abilityFixture(board);
            const v = g.validateMove("wake@c4");
            expect(v.valid).to.equal(true);
            expect(v.complete).to.equal(0);
        });

        it("police with a capture available requires police@path", () => {
            const { police, over } = findJumpLine();
            const board = new Map<string, BoardAgent>([
                [police, { uid: "1/police/0", owner: 1, type: "police", faceUp: false }],
                [over, { uid: "2/militia/0", owner: 2, type: "militia", faceUp: false }],
            ]);
            const g = abilityFixture(board);
            const pending = g.validateMove(`wake@${police}`);
            expect(pending.valid).to.equal(true);
            expect(pending.complete).to.equal(-1);
        });

        it("police jump kills the jumped agent and relocates the police", () => {
            const { police, over, land } = findJumpLine();
            const board = new Map<string, BoardAgent>([
                [police, { uid: "1/police/0", owner: 1, type: "police", faceUp: false }],
                [over, { uid: "2/militia/0", owner: 2, type: "militia", faceUp: false }],
            ]);
            const g = abilityFixture(board);
            g.move(`wake@${police}; police@${police},${land}`);
            expect(g.board.has(over)).to.equal(false);
            expect(g.board.get(land)?.type).to.equal("police");
            expect(g.board.get(land)?.faceUp).to.equal(true);
            expect(g.kills[1]).to.equal(1);
        });

        it("rejects an incomplete jump path when more captures are mandatory", () => {
            const { board, start, land1, land2 } = findDoubleJumpFixture();
            expect(policePathIsComplete(board, 1, start, [start, land1])).to.equal(false);
            const g = abilityFixture(board);
            const partial = `wake@${start}; police@${start},${land1}`;
            const v = g.validateMove(partial);
            expect(v.valid).to.equal(true);
            expect(v.complete).to.equal(-1);
            g.move(`wake@${start}; police@${start},${land1},${land2}`);
            expect(g.board.get(land2)?.type).to.equal("police");
            expect(g.kills[1]).to.equal(2);
        });

        it("handleClick appends police@ after a capture wake", () => {
            const { police, over, land } = findJumpLine();
            const board = new Map<string, BoardAgent>([
                [police, { uid: "1/police/0", owner: 1, type: "police", faceUp: false }],
                [over, { uid: "2/militia/0", owner: 2, type: "militia", faceUp: false }],
            ]);
            const g = abilityFixture(board);
            const [pCol, pRow] = SLEEPERS_GRAPH.algebraic2coords(police);
            const wakeClick = g.handleClick("", pRow, pCol);
            expect(wakeClick.move).to.equal(`wake@${police}`);
            const [lCol, lRow] = SLEEPERS_GRAPH.algebraic2coords(land);
            const jumpClick = g.handleClick(wakeClick.move, lRow, lCol);
            expect(jumpClick.valid).to.equal(true);
            expect(jumpClick.move).to.equal(`wake@${police}; police@${police},${land}`);
        });

        it("render shows capture jump dots after a partial police wake", () => {
            const { police, over, land } = findJumpLine();
            const board = new Map<string, BoardAgent>([
                [police, { uid: "1/police/0", owner: 1, type: "police", faceUp: false }],
                [over, { uid: "2/militia/0", owner: 2, type: "militia", faceUp: false }],
            ]);
            const g = abilityFixture(board);
            g.move(`wake@${police}`, { partial: true, trusted: true });
            const rep = g.render();
            const dots = rep.annotations?.find((a) => a.type === "dots");
            expect(dots).to.not.equal(undefined);
            const targets =
                (dots as { targets: { row: number; col: number }[] }).targets?.map((t) =>
                    SLEEPERS_GRAPH.coords2algebraic(t.col, t.row).toLowerCase(),
                ) ?? [];
            expect(targets).to.include(land);
        });

        it("partial police jump relocates the piece, captures, and marks exit cells", () => {
            const { police, over, land } = findJumpLine();
            const board = new Map<string, BoardAgent>([
                [police, { uid: "1/police/0", owner: 1, type: "police", faceUp: false }],
                [over, { uid: "2/militia/0", owner: 2, type: "militia", faceUp: false }],
            ]);
            const g = abilityFixture(board);
            g.move(`wake@${police}; police@${police},${land}`, { partial: true, trusted: true });
            expect(g.board.has(police)).to.equal(false);
            expect(g.board.has(over)).to.equal(false);
            expect(g.board.get(land)?.type).to.equal("police");
            expect(g.board.get(land)?.faceUp).to.equal(true);
            const exitAnn = g.render().annotations?.find((a) => a.type === "exit");
            expect(exitAnn).to.not.equal(undefined);
            const marked =
                (exitAnn as { targets: { row: number; col: number }[] }).targets.map((t) =>
                    SLEEPERS_GRAPH.coords2algebraic(t.col, t.row).toLowerCase(),
                );
            expect(marked).to.include(over);
        });

        it("next-jump dots use the police position on the board, not the wake cell", () => {
            const { board, start, land1, land2 } = findDoubleJumpFixture();
            let over1: string | undefined;
            for (const dir of DIRS) {
                const mid = stepCell(start, dir);
                if (mid !== undefined && stepCell(mid, dir) === land1) {
                    over1 = mid;
                    break;
                }
            }
            expect(over1).to.not.equal(undefined);
            const afterFirst = new Map(
                [...board.entries()].map(([cell, agent]) => [cell, { ...agent }]),
            );
            const police = afterFirst.get(start)!;
            afterFirst.delete(over1!);
            afterFirst.delete(start);
            afterFirst.set(land1, { ...police, faceUp: true });
            const path = [start, land1, land2];
            expect(policeJumpFromCell(afterFirst, 1, start, path)).to.equal(land1);
            const lands = policeNextJumpLands(afterFirst, 1, start, path);
            expect(lands).to.include(land2);
            expect(policeJumpsFrom(afterFirst, 1, start).map((j) => j.land)).to.not.include(land2);
        });

        it("partial double jump applies the first landing while the ply stays open", () => {
            const { board, start, land1, land2 } = findDoubleJumpFixture();
            const g = abilityFixture(board);
            const wire = `wake@${start}; police@${start},${land1}`;
            g.move(wire, { partial: true, trusted: true });
            expect(g.board.get(land1)?.type).to.equal("police");
            expect(g.pendingAbility?.type).to.equal("police");
            const dots = g.render().annotations?.find((a) => a.type === "dots");
            expect(dots).to.not.equal(undefined);
            const lands =
                (dots as { targets: { row: number; col: number }[] }).targets.map((t) =>
                    SLEEPERS_GRAPH.coords2algebraic(t.col, t.row).toLowerCase(),
                );
            expect(lands).to.include(land2);
        });

        it("police can land back on the wake cell after a jump loop", function () {
            const enemy = (cell: string): BoardAgent => ({
                uid: `2/militia/${cell}`,
                owner: 2,
                type: "militia",
                faceUp: false,
            });
            let fixture:
                | { board: Map<string, BoardAgent>; start: string; land1: string }
                | undefined;
            for (const start of SLEEPERS_GRAPH.listCells() as string[]) {
                for (const dir1 of DIRS) {
                    const over1 = stepCell(start, dir1);
                    if (over1 === undefined) {
                        continue;
                    }
                    const land1 = stepCell(over1, dir1);
                    if (land1 === undefined) {
                        continue;
                    }
                    for (const dir2 of DIRS) {
                        const over2 = stepCell(land1, dir2);
                        if (over2 === undefined) {
                            continue;
                        }
                        const land2 = stepCell(over2, dir2);
                        if (land2 !== start) {
                            continue;
                        }
                        const board = new Map<string, BoardAgent>([
                            [
                                start,
                                {
                                    uid: "1/police/0",
                                    owner: 1,
                                    type: "police",
                                    faceUp: false,
                                },
                            ],
                            [over1, enemy(over1)],
                            [over2, enemy(over2)],
                        ]);
                        if (policePathIsComplete(board, 1, start, [start, land1, start])) {
                            fixture = { board, start, land1 };
                            break;
                        }
                    }
                    if (fixture !== undefined) {
                        break;
                    }
                }
                if (fixture !== undefined) {
                    break;
                }
            }
            if (fixture === undefined) {
                this.skip();
                return;
            }
            const { board, start, land1 } = fixture;
            const g = abilityFixture(board);
            g.move(`wake@${start}; police@${start},${land1},${start}`);
            expect(g.board.get(start)?.type).to.equal("police");
            expect(g.board.get(start)?.faceUp).to.equal(true);
            expect(g.board.has(land1)).to.equal(false);
            expect(g.kills[1]).to.equal(2);
        });

        it("accepts either branch when multiple first jumps exist", () => {
            const { start, jumps } = findBranchingJumpStart();
            const seenLand = new Set<string>();
            for (const jump of jumps) {
                if (seenLand.has(jump.land)) {
                    continue;
                }
                seenLand.add(jump.land);
                if (seenLand.size > 2) {
                    break;
                }
                const board = new Map<string, BoardAgent>([
                    [start, { uid: "1/police/0", owner: 1, type: "police", faceUp: false }],
                    [jump.over, { uid: `2/militia/${jump.over}`, owner: 2, type: "militia", faceUp: false }],
                ]);
                const path = [start, jump.land];
                expect(policePathIsComplete(board, 1, start, path)).to.equal(true);
                const g = abilityFixture(board);
                g.move(`wake@${start}; police@${path.join(",")}`);
                expect(g.board.get(jump.land)?.type).to.equal("police");
                expect(g.board.has(jump.over)).to.equal(false);
            }
            expect(seenLand.size).to.be.greaterThan(1);
        });
    });

    describe("abilities 6d — immigration and recruiter", () => {
        function abilityFixture(
            board: Map<string, BoardAgent>,
            partial: {
                currplayer?: playerid;
                hands?: string[][];
                bags?: string[][];
                eliminated?: boolean[];
            } = {},
        ): ReturnType<typeof gameFrom> {
            const types = new Map(
                [...board.values()].map((a) => [a.uid, { type: a.type, owner: a.owner }]),
            );
            const hands = partial.hands ?? [["1/scientist/0", "1/militia/1"], ["2/militia/0"]];
            for (const uid of hands.flat()) {
                if (!types.has(uid)) {
                    const meta = uid.split("/");
                    types.set(uid, {
                        type: (meta[1] ?? "scientist") as AgentType,
                        owner: Number(meta[0]) as playerid,
                    });
                }
            }
            return gameFrom(
                {
                    currplayer: partial.currplayer ?? 1,
                    board,
                    hands,
                    bags: partial.bags ?? [["1/militia/2"], ["2/militia/1"]],
                    typesByUid: types,
                    kills: [0, 0],
                    graveyard: [],
                    eliminated: partial.eliminated,
                },
                2,
            );
        }

        function firstEmptyCell(board: Map<string, BoardAgent>): string {
            for (const cell of SLEEPERS_GRAPH.listCells() as string[]) {
                if (!board.has(cell)) {
                    return cell;
                }
            }
            throw new Error("board full");
        }

        it("does not treat recruiter@ as main recruit@", () => {
            expect(isMainRecruitSegment("recruiter@a3,0")).to.equal(false);
            expect(parseRecruitSegment("recruiter@a3,0")).to.equal(undefined);
            expect(parseRecruiterSegment("recruiter@a3,0")).to.deep.equal({ cell: "a3", handIndex: 0 });
        });

        it("recruiter with no hand tile or no empty hex completes on wake alone", () => {
            const full = new Map<string, BoardAgent>();
            for (const cell of SLEEPERS_GRAPH.listCells() as string[]) {
                full.set(cell, {
                    uid: `2/militia/${cell}`,
                    owner: 2,
                    type: "militia",
                    faceUp: false,
                });
            }
            full.set("c4", { uid: "1/recruiter/0", owner: 1, type: "recruiter", faceUp: false });
            expect(boardHasEmptyCell(full)).to.equal(false);
            const gFull = abilityFixture(full, { hands: [["1/scientist/0"], []] });
            expect(gFull.validateMove("wake@c4").complete).to.equal(0);

            const sparse = new Map<string, BoardAgent>([
                ["c4", { uid: "1/recruiter/0", owner: 1, type: "recruiter", faceUp: false }],
            ]);
            const gEmptyHand = abilityFixture(sparse, { hands: [[], ["2/militia/0"]] });
            expect(gEmptyHand.validateMove("wake@c4").complete).to.equal(0);
        });

        it("recruiter with hand and empty hex requires recruiter@cell,handIndex", () => {
            const board = new Map<string, BoardAgent>([
                ["c4", { uid: "1/recruiter/0", owner: 1, type: "recruiter", faceUp: false }],
            ]);
            const g = abilityFixture(board);
            const pending = g.validateMove("wake@c4");
            expect(pending.valid).to.equal(true);
            expect(pending.complete).to.equal(-1);
        });

        it("recruiter ability places a face-down sleeper from hand", () => {
            const board = new Map<string, BoardAgent>([
                ["c4", { uid: "1/recruiter/0", owner: 1, type: "recruiter", faceUp: false }],
            ]);
            const handUid = "1/scientist/0";
            const empty = firstEmptyCell(board);
            const g = abilityFixture(board);
            g.move(`wake@c4; recruiter@${empty},0`);
            expect(g.board.get(empty)).to.deep.include({ uid: handUid, owner: 1, faceUp: false });
            expect(g.hands[0]!.includes(handUid)).to.equal(false);
            expect(g.board.get("c4")?.faceUp).to.equal(true);
            expect(g.lastmove).to.equal(`wake@c4; recruiter@${empty}`);
        });

        it("stripped stack lastmove omits recruiter hand index like main recruit", () => {
            const board = new Map<string, BoardAgent>([
                ["c4", { uid: "1/recruiter/0", owner: 1, type: "recruiter", faceUp: false }],
            ]);
            const empty = firstEmptyCell(board);
            const g = abilityFixture(board);
            g.move(`wake@c4; recruiter@${empty},0`);
            const entry = g.state({ strip: true, player: 2 }).stack[g.stack.length - 1]!;
            expect(entry.lastmove).to.equal(`wake@c4; recruiter@${empty}`);
            expect(entry.lastmove).to.not.match(/recruiter@[^;]+,\d/);
        });

        it("handleClick builds recruiter@cell,handIndex after recruiter hand pick in a wake ply", () => {
            const board = new Map<string, BoardAgent>([
                ["c4", { uid: "1/recruiter/0", owner: 1, type: "recruiter", faceUp: false }],
            ]);
            const g = abilityFixture(board);
            const partial = "wake@c4";
            expect(g.validateMove(partial).complete).to.equal(-1);
            const handUid = g.hands[0]![0]!;
            const type = parseAgentUid(handUid).type;
            const handKey = agentPieceKey(1, type, "active");
            const pick = g.handleClick(partial, -1, -1, handKey);
            expect(pick.valid).to.equal(true);
            expect(pick.move).to.equal(`${partial}; recruiter@,0`);
            expect(pick.complete).to.equal(-1);
            const empty = firstEmptyCell(board);
            const [col, row] = SLEEPERS_GRAPH.algebraic2coords(empty);
            const place = g.handleClick(pick.move, row, col);
            expect(place.valid).to.equal(true);
            expect(place.move).to.equal(`${partial}; recruiter@${empty},0`);
            expect(place.complete).to.equal(0);
        });

        it("immigration alone on the board completes on wake alone", () => {
            const board = new Map<string, BoardAgent>([
                ["c4", { uid: "1/immigration/0", owner: 1, type: "immigration", faceUp: false }],
            ]);
            const g = abilityFixture(board);
            expect(g.validateMove("wake@c4").complete).to.equal(0);
        });

        it("immigration with another agent requires immigration@targets", () => {
            const immigrationCell = "c4";
            const other = neighbours(immigrationCell)[0]!;
            const board = new Map<string, BoardAgent>([
                [immigrationCell, { uid: "1/immigration/0", owner: 1, type: "immigration", faceUp: false }],
                [other, { uid: "2/militia/0", owner: 2, type: "militia", faceUp: true }],
            ]);
            const g = abilityFixture(board);
            expect(g.validateMove(`wake@${immigrationCell}`).complete).to.equal(-1);
        });

        it("partial immigration@cell removes the agent and marks exit before finishing", () => {
            const immigrationCell = "e9";
            const a = "d4";
            const b = neighbours(immigrationCell).find((c) => c !== a) ?? neighbours(immigrationCell)[0]!;
            const board = new Map<string, BoardAgent>([
                [immigrationCell, { uid: "1/immigration/0", owner: 1, type: "immigration", faceUp: false }],
                [a, { uid: "1/scientist/0", owner: 1, type: "scientist", faceUp: true }],
                [b, { uid: "2/militia/0", owner: 2, type: "militia", faceUp: false }],
            ]);
            const g = abilityFixture(board);
            g.move(`wake@${immigrationCell}; immigration@${a}`, { partial: true, trusted: true });
            expect(g.board.has(a)).to.equal(false);
            expect(g.pendingAbility?.type).to.equal("immigration");
            const exitCells =
                g
                    .render()
                    .annotations?.find((ann) => ann.type === "exit")
                    ?.targets.map((t) => SLEEPERS_GRAPH.coords2algebraic(t.col, t.row).toLowerCase()) ?? [];
            expect(exitCells).to.include(a);
        });

        it("one immigration target with other agents still on board requires finishing the return step", () => {
            const immigrationCell = "c4";
            const a = neighbours(immigrationCell)[0]!;
            const b = neighbours(immigrationCell)[1]!;
            const board = new Map<string, BoardAgent>([
                [immigrationCell, { uid: "1/immigration/0", owner: 1, type: "immigration", faceUp: false }],
                [a, { uid: "1/scientist/0", owner: 1, type: "scientist", faceUp: true }],
                [b, { uid: "2/militia/0", owner: 2, type: "militia", faceUp: false }],
            ]);
            const g = abilityFixture(board);
            const v = g.validateMove(`wake@${immigrationCell}; immigration@${a}`);
            expect(v.valid).to.equal(true);
            expect(v.complete).to.equal(-1);
            expect(v.canrender).to.equal(true);
            expect(v.message).to.equal(
                i18next.t("apgames:validation.sleepers.OPTIONAL_SECOND_IMMIGRATION"),
            );
        });

        it("handleClick appends a second immigration target before resolving", () => {
            const immigrationCell = "c4";
            const a = neighbours(immigrationCell)[0]!;
            const b = neighbours(immigrationCell)[1]!;
            const board = new Map<string, BoardAgent>([
                [immigrationCell, { uid: "1/immigration/0", owner: 1, type: "immigration", faceUp: false }],
                [a, { uid: "1/scientist/0", owner: 1, type: "scientist", faceUp: true }],
                [b, { uid: "2/militia/0", owner: 2, type: "militia", faceUp: false }],
            ]);
            const types = new Map([...board.values()].map((x) => [x.uid, { type: x.type!, owner: x.owner }]));
            const g = gameFrom(
                {
                    currplayer: 1,
                    board,
                    hands: [["1/militia/1"], ["2/militia/2"]],
                    bags: [["1/militia/2"], ["2/militia/1"]],
                    typesByUid: types,
                },
                2,
            );
            const clickCell = (move: string, cell: string) => {
                const [col, row] = SLEEPERS_GRAPH.algebraic2coords(cell);
                return g.handleClick(move, row, col);
            };
            const wakeClick = clickCell("", immigrationCell);
            expect(wakeClick.move).to.equal(`wake@${immigrationCell}`);
            const one = clickCell(wakeClick.move, a);
            expect(one.move).to.equal(`wake@${immigrationCell}; immigration@${a}`);
            const two = clickCell(one.move, b);
            expect(two.move).to.equal(`wake@${immigrationCell}; immigration@${a},${b}`);
        });

        it("immigration@cell,- resolves a single return when more agents remain on the board", () => {
            const immigrationCell = "c4";
            const a = neighbours(immigrationCell)[0]!;
            const b = neighbours(immigrationCell)[1]!;
            const board = new Map<string, BoardAgent>([
                [immigrationCell, { uid: "1/immigration/0", owner: 1, type: "immigration", faceUp: false }],
                [a, { uid: "1/scientist/0", owner: 1, type: "scientist", faceUp: true }],
                [b, { uid: "2/militia/0", owner: 2, type: "militia", faceUp: false }],
            ]);
            const g = abilityFixture(board, { hands: [["1/militia/1"], ["2/militia/2"]] });
            g.move(`wake@${immigrationCell}; immigration@${a},-`);
            expect(g.board.has(a)).to.equal(false);
            expect(g.board.has(b)).to.equal(true);
            expect(g.hands[0]!.slice(0, 2)).to.deep.equal(["1/militia/1", "1/scientist/0"]);
        });

        function immigrationExitCells(g: ReturnType<typeof abilityFixture>): string[] {
            const exitAnn = g.render().annotations?.find((ann) => ann.type === "exit");
            expect(exitAnn).to.not.equal(undefined);
            return (exitAnn as { targets: { row: number; col: number }[] }).targets.map((t) =>
                SLEEPERS_GRAPH.coords2algebraic(t.col, t.row).toLowerCase(),
            );
        }

        it("partial and committed immigration returns mark exit cells like police captures", () => {
            const immigrationCell = "c4";
            const a = neighbours(immigrationCell)[0]!;
            const b = neighbours(immigrationCell)[1]!;
            const board = new Map<string, BoardAgent>([
                [immigrationCell, { uid: "1/immigration/0", owner: 1, type: "immigration", faceUp: false }],
                [a, { uid: "1/scientist/0", owner: 1, type: "scientist", faceUp: true }],
                [b, { uid: "2/militia/0", owner: 2, type: "militia", faceUp: false }],
            ]);
            const partial = abilityFixture(board, { hands: [["1/militia/1"], ["2/militia/2"]] });
            partial.move(`wake@${immigrationCell}; immigration@${a},${b}`, {
                partial: true,
                trusted: true,
            });
            expect(partial.board.has(a)).to.equal(false);
            expect(partial.board.has(b)).to.equal(false);
            expect(immigrationExitCells(partial).sort()).to.deep.equal([a, b].sort());

            const committed = abilityFixture(board, { hands: [["1/militia/1"], ["2/militia/2"]] });
            committed.move(`wake@${immigrationCell}; immigration@${a},${b}`);
            expect(immigrationExitCells(committed).sort()).to.deep.equal([a, b].sort());
        });

        it("immigration chat names face-up agents and hides face-down sleepers; strip matches police captures", () => {
            const immigrationCell = "c4";
            const faceUp = neighbours(immigrationCell)[0]!;
            const faceDown = neighbours(immigrationCell)[1]!;
            const board = new Map<string, BoardAgent>([
                [immigrationCell, { uid: "1/immigration/0", owner: 1, type: "immigration", faceUp: false }],
                [faceUp, { uid: "1/scientist/0", owner: 1, type: "scientist", faceUp: true }],
                [faceDown, { uid: "2/militia/0", owner: 2, type: "militia", faceUp: false }],
            ]);
            const pg = gameFrom(
                {
                    currplayer: 1,
                    board,
                    hands: [["1/militia/1"], ["2/militia/2"]],
                    bags: [["1/militia/2"], ["2/militia/1"]],
                    typesByUid: new Map([
                        ["1/immigration/0", { type: "immigration", owner: 1 }],
                        ["1/scientist/0", { type: "scientist", owner: 1 }],
                        ["2/militia/0", { type: "militia", owner: 2 }],
                    ]),
                },
                2,
            );
            pg.move(`wake@${immigrationCell}; immigration@${faceUp},${faceDown}`);

            const removes = pg.results.filter((r) => r.type === "remove");
            expect(removes).to.have.length(2);
            const pub = removes.find((r) => r.where === faceUp);
            const hid = removes.find((r) => r.where === faceDown);
            expect(pub?.how).to.equal("immigration");
            expect(hid?.how).to.equal("hidden");

            addResource("en");
            const nodes = formatChatLogEntryNodes(
                pg.chatLogEntries(["Alice", "Bob"]),
                ["Alice", "Bob"],
                (key, params) => i18next.t(key, params),
            );
            const text = nodes.join(" ");
            expect(text).to.include("Scientist");
            expect(text).to.include("returned");
            expect(text).to.match(/sleeper was returned/i);
            expect(text).to.not.include("Militia");

            const entry = pg.stack[pg.stack.length - 1]!;
            const activatorStrip = redactMoveStateForExport(entry, {
                viewer: 1,
                memory: false,
                gameover: false,
            });
            const ownerStrip = redactMoveStateForExport(entry, {
                viewer: 2,
                memory: false,
                gameover: false,
            });
            const actHidden = activatorStrip._results.find(
                (r) => r.type === "remove" && r.where === faceDown,
            );
            const ownHidden = ownerStrip._results.find((r) => r.type === "remove" && r.where === faceDown);
            expect(actHidden?.what).to.equal(undefined);
            expect(actHidden?.how).to.equal("hidden");
            expect(ownHidden?.what).to.equal("2/militia/0");
            expect(ownHidden?.how).to.equal("immigration");

            const fmt = (g: SleepersGame) =>
                formatChatLogEntryNodes(
                    g.chatLogEntries(["Alice", "Bob"]),
                    ["Alice", "Bob"],
                    (key, params) => i18next.t(key, params),
                )
                    .join(" ");

            const activatorClient = new SleepersGame(
                JSON.stringify(pg.state({ strip: true, player: 1 }), replacer),
            );
            const ownerClient = new SleepersGame(
                JSON.stringify(pg.state({ strip: true, player: 2 }), replacer),
            );
            expect(fmt(activatorClient)).to.match(/sleeper was returned/i);
            expect(fmt(activatorClient)).to.not.include("Militia");
            expect(fmt(ownerClient)).to.include("Militia");
        });

        it("empty cell click finishes immigration then allows a second wake", () => {
            const immigrationCell = "c4";
            const a = neighbours(immigrationCell)[0]!;
            const b = neighbours(immigrationCell)[1]!;
            const sleeper2 = neighbours(immigrationCell)[2]!;
            const board = new Map<string, BoardAgent>([
                [immigrationCell, { uid: "1/immigration/0", owner: 1, type: "immigration", faceUp: false }],
                [a, { uid: "1/scientist/0", owner: 1, type: "scientist", faceUp: true }],
                [b, { uid: "2/militia/0", owner: 2, type: "militia", faceUp: false }],
                [sleeper2, { uid: "1/militia/3", owner: 1, type: "militia", faceUp: false }],
            ]);
            const types = new Map([...board.values()].map((x) => [x.uid, { type: x.type!, owner: x.owner }]));
            const g = gameFrom(
                {
                    currplayer: 1,
                    board,
                    hands: [["1/militia/1"], ["2/militia/2"]],
                    bags: [["1/militia/2"], ["2/militia/1"]],
                    typesByUid: types,
                },
                2,
            );
            const clickCell = (move: string, cell: string) => {
                const [col, row] = SLEEPERS_GRAPH.algebraic2coords(cell);
                return g.handleClick(move, row, col);
            };
            const empty = (SLEEPERS_GRAPH.listCells() as string[]).find(
                (c) => !board.has(c),
            )!;
            const afterReturn = clickCell(`wake@${immigrationCell}; immigration@${a}`, empty);
            expect(afterReturn.valid).to.equal(true);
            expect(afterReturn.move).to.equal(`wake@${immigrationCell}; immigration@${a},-`);
            const afterSecondWake = clickCell(afterReturn.move, sleeper2);
            expect(afterSecondWake.valid).to.equal(true);
            expect(afterSecondWake.move).to.equal(
                `wake@${immigrationCell}; immigration@${a},-; wake@${sleeper2}`,
            );
            expect(afterSecondWake.complete).to.equal(1);
        });

        it("immigration returns agents to owners' hands in order", () => {
            const immigrationCell = "c4";
            const a = neighbours(immigrationCell)[0]!;
            const b = neighbours(immigrationCell)[1]!;
            const board = new Map<string, BoardAgent>([
                [immigrationCell, { uid: "1/immigration/0", owner: 1, type: "immigration", faceUp: false }],
                [a, { uid: "1/scientist/0", owner: 1, type: "scientist", faceUp: true }],
                [b, { uid: "2/militia/0", owner: 2, type: "militia", faceUp: false }],
            ]);
            const g = abilityFixture(board, {
                hands: [["1/militia/1"], ["2/militia/2"]],
            });
            const p2HandBefore = [...g.hands[1]!];
            g.move(`wake@${immigrationCell}; immigration@${a},${b}`);
            expect(g.board.has(a)).to.equal(false);
            expect(g.board.has(b)).to.equal(false);
            expect(g.hands[0]!.slice(0, 2)).to.deep.equal(["1/militia/1", "1/scientist/0"]);
            expect(g.hands[1]!.slice(0, p2HandBefore.length + 1)).to.deep.equal([
                ...p2HandBefore,
                "2/militia/0",
            ]);
        });

        it("immigration may return agents to an eliminated owner's hand", () => {
            const immigrationCell = "c4";
            const victim = neighbours(immigrationCell)[0]!;
            const board = new Map<string, BoardAgent>([
                [immigrationCell, { uid: "1/immigration/0", owner: 1, type: "immigration", faceUp: false }],
                [victim, { uid: "2/scientist/0", owner: 2, type: "scientist", faceUp: true }],
            ]);
            const g = abilityFixture(board, {
                eliminated: [false, true],
                hands: [["1/militia/0"], ["2/militia/1"]],
            });
            g.move(`wake@${immigrationCell}; immigration@${victim}`);
            expect(g.board.has(victim)).to.equal(false);
            expect(g.hands[1]).to.deep.equal(["2/militia/1", "2/scientist/0"]);
        });
    });

    describe("abilities 6e — double agent", () => {
        function abilityFixture(board: Map<string, BoardAgent>): ReturnType<typeof gameFrom> {
            const types = new Map(
                [...board.values()].map((a) => [a.uid, { type: a.type, owner: a.owner }]),
            );
            return gameFrom(
                {
                    currplayer: 1,
                    board,
                    hands: [["1/scientist/0"], ["2/militia/0"]],
                    bags: [["1/militia/1"], ["2/militia/1"]],
                    typesByUid: types,
                    kills: [0, 0],
                    graveyard: [],
                },
                2,
            );
        }

        it("double alone on the board completes on wake alone", () => {
            const board = new Map<string, BoardAgent>([
                ["c4", { uid: "1/double/0", owner: 1, type: "double", faceUp: false }],
            ]);
            const g = abilityFixture(board);
            expect(g.validateMove("wake@c4").complete).to.equal(0);
        });

        it("double with another agent requires double@target", () => {
            const doubleCell = "c4";
            const other = neighbours(doubleCell)[0]!;
            const board = new Map<string, BoardAgent>([
                [doubleCell, { uid: "1/double/0", owner: 1, type: "double", faceUp: false }],
                [other, { uid: "2/militia/0", owner: 2, type: "militia", faceUp: false }],
            ]);
            const g = abilityFixture(board);
            expect(g.validateMove(`wake@${doubleCell}`).complete).to.equal(-1);
        });

        it("double swap exchanges position and identity including faceUp", () => {
            const doubleCell = "c4";
            const other = neighbours(doubleCell)[0]!;
            const board = new Map<string, BoardAgent>([
                [doubleCell, { uid: "1/double/0", owner: 1, type: "double", faceUp: false }],
                [other, { uid: "2/scientist/0", owner: 2, type: "scientist", faceUp: true }],
            ]);
            const g = abilityFixture(board);
            g.move(`wake@${doubleCell}; double@${other}`);
            expect(g.board.get(doubleCell)).to.deep.equal({
                uid: "2/scientist/0",
                owner: 2,
                type: "scientist",
                faceUp: true,
            });
            expect(g.board.get(other)).to.deep.equal({
                uid: "1/double/0",
                owner: 1,
                type: "double",
                faceUp: true,
            });
        });
    });

    describe("abilities 6f — ringleader", () => {
        function abilityFixture(board: Map<string, BoardAgent>): ReturnType<typeof gameFrom> {
            const types = new Map(
                [...board.values()].map((a) => [a.uid, { type: a.type, owner: a.owner }]),
            );
            return gameFrom(
                {
                    currplayer: 1,
                    board,
                    hands: [["1/scientist/0"], ["2/militia/0"]],
                    bags: [["1/militia/1"], ["2/militia/1"]],
                    typesByUid: types,
                    kills: [0, 0],
                    graveyard: [],
                },
                2,
            );
        }

        it("ringleader with no friendly sleepers completes on wake alone", () => {
            const board = new Map<string, BoardAgent>([
                ["c4", { uid: "1/ringleader/0", owner: 1, type: "ringleader", faceUp: false }],
            ]);
            const g = abilityFixture(board);
            expect(g.validateMove("wake@c4").complete).to.equal(0);
        });

        it("ringleader with a friendly sleeper requires ringleader@target", () => {
            const ringCell = "c4";
            const sleeper = neighbours(ringCell)[0]!;
            const board = new Map<string, BoardAgent>([
                [ringCell, { uid: "1/ringleader/0", owner: 1, type: "ringleader", faceUp: false }],
                [sleeper, { uid: "1/scientist/0", owner: 1, type: "scientist", faceUp: false }],
            ]);
            const g = abilityFixture(board);
            expect(g.validateMove(`wake@${ringCell}`).complete).to.equal(-1);
        });

        it("ringleader wakes a friendly sleeper with full ability", () => {
            const ringCell = "c4";
            const sleeper = neighbours(ringCell)[0]!;
            const board = new Map<string, BoardAgent>([
                [ringCell, { uid: "1/ringleader/0", owner: 1, type: "ringleader", faceUp: false }],
                [sleeper, { uid: "1/militia/0", owner: 1, type: "militia", faceUp: false }],
            ]);
            const g = abilityFixture(board);
            g.move(`wake@${ringCell}; ringleader@${sleeper}`);
            expect(g.board.get(ringCell)?.faceUp).to.equal(true);
            expect(g.board.get(sleeper)?.faceUp).to.equal(true);
        });

        it("ringleader may wake two friendly sleepers in one ply", () => {
            const ringCell = "c4";
            const s1 = neighbours(ringCell)[0]!;
            const s2 = neighbours(ringCell)[1]!;
            const board = new Map<string, BoardAgent>([
                [ringCell, { uid: "1/ringleader/0", owner: 1, type: "ringleader", faceUp: false }],
                [s1, { uid: "1/scientist/0", owner: 1, type: "scientist", faceUp: false }],
                [s2, { uid: "1/militia/0", owner: 1, type: "militia", faceUp: false }],
            ]);
            const g = abilityFixture(board);
            g.move(`wake@${ringCell}; ringleader@${s1}; ringleader@${s2}`);
            expect(g.board.get(s1)?.faceUp).to.equal(true);
            expect(g.board.get(s2)?.faceUp).to.equal(true);
        });

        it("nested disguise follow-up after ringleader wake resolves in one ply", () => {
            const ringCell = "c4";
            const disguiseCell = neighbours(ringCell)[0]!;
            const informantCell = neighbours(disguiseCell)[0]!;
            const victim = neighbours(informantCell).find((c) => c !== disguiseCell && c !== ringCell)!;
            const board = new Map<string, BoardAgent>([
                [ringCell, { uid: "1/ringleader/0", owner: 1, type: "ringleader", faceUp: false }],
                [disguiseCell, { uid: "1/disguise/0", owner: 1, type: "disguise", faceUp: false }],
                [informantCell, { uid: "2/informant/0", owner: 2, type: "informant", faceUp: true }],
                [victim, { uid: "2/scientist/0", owner: 2, type: "scientist", faceUp: true }],
            ]);
            const g = abilityFixture(board);
            g.move(
                `wake@${ringCell}; ringleader@${disguiseCell}; disguise@${informantCell}; informant@${victim}`,
            );
            expect(g.board.get(disguiseCell)?.faceUp).to.equal(true);
            expect(g.board.get(victim)?.faceUp).to.equal(false);
            expect(g.results.some((r) => r.type === "use" && r.what === "informant")).to.equal(true);
            expect(g.results.filter((r) => r.type === "flip").length).to.be.greaterThan(0);
        });

        it("ringleader diversion follow-up blocks optional second ringleader until diversion resolves", () => {
            const types = new Map(
                [...beforeRingleaderPlyBoard.values()]
                    .filter((a) => a.type !== undefined)
                    .map((a) => [a.uid, { type: a.type!, owner: a.owner }]),
            );
            types.set("1/immigration/1", { type: "immigration", owner: 1 });
            types.set("1/militia/4", { type: "militia", owner: 1 });
            const g = gameFrom(
                {
                    currplayer: 2,
                    board: beforeRingleaderPlyBoard,
                    hands: [[], ["2/recruiter/0", "2/militia/1", "2/diversion/0", "2/militia/4"]],
                    typesByUid: types,
                },
                2,
            );
            const prefix = "wake@f8; ringleader@d8";
            expect(g.validateMove(prefix).complete).to.equal(-1);
            const afterDiversion = `${prefix}; diversion@f4,g2`;
            const v = g.validateMove(afterDiversion);
            expect(v.complete).to.equal(0);
            expect(v.valid).to.equal(true);
            const midPly = plyStateAfterInProgress(g.validationCtx(), afterDiversion);
            expect(midPly.pendingAbility?.type).to.equal("ringleader");
            expect(midPly.pendingAbility?.awakened).to.deep.equal(["d8"]);
            const [e7c, e7r] = SLEEPERS_GRAPH.algebraic2coords("e7");
            const secondRingClick = g.handleClick(afterDiversion, e7r, e7c);
            expect(secondRingClick.valid).to.equal(true);
            expect(secondRingClick.move).to.equal(`${afterDiversion}; ringleader@e7`);
            const threeAwake = `${afterDiversion}; ringleader@e7`;
            expect(g.validateMove(threeAwake).complete).to.equal(0);
            const fourAwake = `${threeAwake}; wake@f6`;
            expect(g.validateMove(fourAwake).complete).to.equal(1);
            const g2 = gameFrom(
                {
                    currplayer: 2,
                    board: beforeRingleaderPlyBoard,
                    hands: [[], ["2/recruiter/0", "2/militia/1", "2/diversion/0", "2/militia/4"]],
                    typesByUid: types,
                },
                2,
            );
            g2.move(fourAwake);
            expect(g2.board.get("f8")?.faceUp).to.equal(true);
            expect(g2.board.get("d8")?.faceUp).to.equal(true);
            expect(g2.board.get("e7")?.faceUp).to.equal(true);
            expect(g2.board.get("f6")?.faceUp).to.equal(true);
        });

        it("nested diversion follow-up after ringleader wake resolves in one ply", () => {
            const ringCell = "c4";
            const diversionCell = neighbours(ringCell)[0]!;
            const adjacent = neighbours(diversionCell)[0]!;
            const empty = (SLEEPERS_GRAPH.listCells() as string[]).find(
                (c) => c !== ringCell && c !== diversionCell && c !== adjacent,
            )!;
            const board = new Map<string, BoardAgent>([
                [ringCell, { uid: "1/ringleader/0", owner: 1, type: "ringleader", faceUp: false }],
                [diversionCell, { uid: "1/diversion/0", owner: 1, type: "diversion", faceUp: false }],
                [adjacent, { uid: "2/militia/0", owner: 2, type: "militia", faceUp: false }],
            ]);
            const g = abilityFixture(board);
            g.move(`wake@${ringCell}; ringleader@${diversionCell}; diversion@${adjacent},${empty}`);
            expect(g.board.get(diversionCell)?.faceUp).to.equal(true);
            expect(g.board.get(empty)?.uid).to.equal("2/militia/0");
            expect(g.board.has(adjacent)).to.equal(false);
        });

        it("ringleader wakes do not consume the main two-wake budget", () => {
            const ringCell = "c4";
            const ringleaderSleeper = neighbours(ringCell)[0]!;
            const secondWake = neighbours(ringCell)[1]!;
            const board = new Map<string, BoardAgent>([
                [ringCell, { uid: "1/ringleader/0", owner: 1, type: "ringleader", faceUp: false }],
                [ringleaderSleeper, { uid: "1/scientist/0", owner: 1, type: "scientist", faceUp: false }],
                [secondWake, { uid: "1/militia/0", owner: 1, type: "militia", faceUp: false }],
            ]);
            const g = abilityFixture(board);
            const wire = `wake@${ringCell}; ringleader@${ringleaderSleeper}; wake@${secondWake}`;
            expect(g.validateMove(wire).complete).to.equal(1);
            g.move(wire);
            expect(g.board.get(secondWake)?.faceUp).to.equal(true);
        });
    });

    describe("abilities 6g — master of disguise", () => {
        function abilityFixture(board: Map<string, BoardAgent>): ReturnType<typeof gameFrom> {
            const types = new Map(
                [...board.values()].map((a) => [a.uid, { type: a.type, owner: a.owner }]),
            );
            return gameFrom(
                {
                    currplayer: 1,
                    board,
                    hands: [["1/scientist/0"], ["2/militia/0"]],
                    bags: [["1/militia/1"], ["2/militia/1"]],
                    typesByUid: types,
                    kills: [0, 0],
                    graveyard: [],
                },
                2,
            );
        }

        it("disguise with no adjacent activatable agents completes on wake alone", () => {
            const disguiseCell = "c4";
            const sleeper = neighbours(disguiseCell)[0]!;
            const board = new Map<string, BoardAgent>([
                [disguiseCell, { uid: "1/disguise/0", owner: 1, type: "disguise", faceUp: false }],
                [sleeper, { uid: "2/militia/0", owner: 2, type: "militia", faceUp: false }],
            ]);
            const g = abilityFixture(board);
            expect(g.validateMove(`wake@${disguiseCell}`).complete).to.equal(0);
        });

        it("disguise ignores adjacent scientist and militia when choosing whether copy is mandatory", () => {
            const disguiseCell = "c4";
            const militiaCell = neighbours(disguiseCell)[0]!;
            const scientistCell = neighbours(disguiseCell)[1]!;
            const board = new Map<string, BoardAgent>([
                [disguiseCell, { uid: "1/disguise/0", owner: 1, type: "disguise", faceUp: false }],
                [militiaCell, { uid: "2/militia/0", owner: 2, type: "militia", faceUp: true }],
                [scientistCell, { uid: "1/scientist/1", owner: 1, type: "scientist", faceUp: true }],
            ]);
            const g = abilityFixture(board);
            expect(g.validateMove(`wake@${disguiseCell}`).complete).to.equal(0);
        });

        it("disguise with an adjacent activatable agent requires disguise@target", () => {
            const disguiseCell = "c4";
            const adjacent = neighbours(disguiseCell)[0]!;
            const board = new Map<string, BoardAgent>([
                [disguiseCell, { uid: "1/disguise/0", owner: 1, type: "disguise", faceUp: false }],
                [adjacent, { uid: "2/saboteur/0", owner: 2, type: "saboteur", faceUp: true }],
            ]);
            const g = abilityFixture(board);
            expect(g.validateMove(`wake@${disguiseCell}`).complete).to.equal(-1);
        });

        it("rejects copying passive scientist or militia when an activatable neighbour exists", () => {
            const disguiseCell = "c4";
            const militiaCell = neighbours(disguiseCell)[0]!;
            const saboteurCell = neighbours(disguiseCell)[1]!;
            const g = abilityFixture(
                new Map([
                    [disguiseCell, { uid: "1/disguise/0", owner: 1, type: "disguise", faceUp: false }],
                    [militiaCell, { uid: "2/militia/0", owner: 2, type: "militia", faceUp: true }],
                    [saboteurCell, { uid: "2/saboteur/0", owner: 2, type: "saboteur", faceUp: true }],
                ]),
            );
            const wire = `wake@${disguiseCell}; disguise@${militiaCell}`;
            expect(g.validateMove(wire).valid).to.equal(true);
            expect(g.validateMove(wire).complete).to.equal(-1);
        });

        it("disguise copying saboteur explodes from the disguise cell", () => {
            const disguiseCell = "c4";
            const saboteurCell = neighbours(disguiseCell)[0]!;
            const board = new Map<string, BoardAgent>([
                [disguiseCell, { uid: "1/disguise/0", owner: 1, type: "disguise", faceUp: false }],
                [saboteurCell, { uid: "2/saboteur/0", owner: 2, type: "saboteur", faceUp: true }],
            ]);
            const g = abilityFixture(board);
            g.move(`wake@${disguiseCell}; disguise@${saboteurCell}`);
            expect(g.board.has(disguiseCell)).to.equal(false);
            expect(g.board.has(saboteurCell)).to.equal(false);
        });

        it("disguise copying informant flips a target without running its ability", () => {
            const disguiseCell = "c4";
            const informantCell = neighbours(disguiseCell)[0]!;
            const victim = neighbours(disguiseCell)[1]!;
            const board = new Map<string, BoardAgent>([
                [disguiseCell, { uid: "1/disguise/0", owner: 1, type: "disguise", faceUp: false }],
                [informantCell, { uid: "1/informant/0", owner: 1, type: "informant", faceUp: true }],
                [victim, { uid: "2/scientist/0", owner: 2, type: "scientist", faceUp: false }],
            ]);
            const g = abilityFixture(board);
            g.move(`wake@${disguiseCell}; disguise@${informantCell}; informant@${victim}`);
            expect(g.board.get(victim)?.faceUp).to.equal(true);
            expect(g.board.get(disguiseCell)?.faceUp).to.equal(true);
        });

        it("active disguise counts as both scientist and militia for goals", () => {
            const disguise = {
                uid: "1/disguise/0",
                owner: 1 as playerid,
                type: "disguise" as const,
                faceUp: true,
            };
            expect(countsAsScientistForLiberation(disguise)).to.equal(true);
            expect(countsAsMilitiaForCapture(disguise)).to.equal(true);
            const victim = {
                uid: "2/scientist/0",
                owner: 2 as playerid,
                type: "scientist" as const,
                faceUp: true,
            };
            const board = new Map<string, BoardAgent>([["d4", victim]]);
            for (const dir of ["NE", "E", "SE", "SW", "W", "NW"] as const) {
                const n = stepCell("d4", dir);
                if (n === undefined) {
                    continue;
                }
                if (n === neighbours("d4")[0]) {
                    board.set(n, disguise);
                } else {
                    board.set(n, {
                        uid: `1/militia/${n}`,
                        owner: 1,
                        type: "militia",
                        faceUp: true,
                    });
                }
            }
            expect(captureEliminationOwners(board, [false, false])).to.deep.equal([2]);
        });

        it("handleClick appends double@ after disguise copies an adjacent double", () => {
            const disguiseCell = "f2";
            const doubleCell = "e2";
            const swapTarget = "e9";
            const board = new Map<string, BoardAgent>([
                [disguiseCell, { uid: "2/disguise/1", owner: 2, type: "disguise", faceUp: false }],
                [doubleCell, { uid: "2/double/0", owner: 2, type: "double", faceUp: true }],
                [swapTarget, { uid: "2/immigration/0", owner: 2, type: "immigration", faceUp: true }],
            ]);
            const types = new Map([...board.values()].map((a) => [a.uid, { type: a.type!, owner: a.owner }]));
            const g = gameFrom(
                {
                    currplayer: 2,
                    board,
                    hands: [["1/militia/0"], ["2/militia/1"]],
                    bags: [["1/scientist/0"], ["2/scientist/0"]],
                    typesByUid: types,
                    kills: [0, 0],
                    graveyard: [],
                },
                2,
            );
            const wakeCoords = SLEEPERS_GRAPH.algebraic2coords(disguiseCell);
            const wakeClick = g.handleClick("", wakeCoords[1], wakeCoords[0]);
            expect(wakeClick.valid).to.equal(true);
            expect(wakeClick.move).to.equal(`wake@${disguiseCell}`);
            const doubleCoords = SLEEPERS_GRAPH.algebraic2coords(doubleCell);
            const afterCopy = g.handleClick(wakeClick.move, doubleCoords[1], doubleCoords[0]);
            expect(afterCopy.valid).to.equal(true);
            expect(afterCopy.move).to.equal(`wake@${disguiseCell}; disguise@${doubleCell}`);
            const swapCoords = SLEEPERS_GRAPH.algebraic2coords(swapTarget);
            const afterSwap = g.handleClick(afterCopy.move, swapCoords[1], swapCoords[0]);
            expect(afterSwap.valid).to.equal(true);
            expect(afterSwap.move).to.equal(
                `wake@${disguiseCell}; disguise@${doubleCell}; double@${swapTarget}`,
            );
        });
    });

    describe("goals and elimination", () => {
        function agent(
            type: AgentType,
            owner: playerid,
            faceUp: boolean,
            uid?: string,
        ): BoardAgent {
            return {
                uid: uid ?? `${owner}/${type}/7`,
                owner,
                type,
                faceUp,
            };
        }

        function militiaRingAround(victimCell: string, victim: BoardAgent, militiaOwner: playerid): Map<string, BoardAgent> {
            const board = new Map<string, BoardAgent>([[victimCell, victim]]);
            for (const dir of ["NE", "E", "SE", "SW", "W", "NW"] as const) {
                const n = stepCell(victimCell, dir);
                if (n !== undefined) {
                    board.set(n, agent("militia", militiaOwner, true, `${militiaOwner}/militia/${n}`));
                }
            }
            return board;
        }

        it("eliminates a seat at morale threshold and awards elimination win in 2p", () => {
            const g = gameFrom(
                {
                    currplayer: 1,
                    kills: [MORALE_ELIMINATION_KILLS, 0],
                    hands: [["1/scientist/0"], ["2/militia/0"]],
                    bags: [["1/militia/1"], ["2/militia/2"]],
                },
                2,
            );
            g.move("recruit@d4,0");
            expect(g.eliminated[0]).to.equal(true);
            expect(g.gameover).to.equal(true);
            expect(g.winner).to.deep.equal([2]);
            const eog = g.results.find((r) => r.type === "eog");
            expect(eog?.type === "eog" && eog.reason).to.equal("morale");
        });

        it("keeps playing in 3p when one seat is eliminated but two remain", () => {
            const g = gameFrom(
                {
                    currplayer: 1,
                    kills: [0, 0, MORALE_ELIMINATION_KILLS],
                    hands: [["1/scientist/0"], ["2/militia/0"], ["3/militia/1"]],
                    bags: [["1/militia/1"], ["2/militia/2"], ["3/police/0"]],
                },
                3,
            );
            g.move("recruit@d4,0");
            expect(g.eliminated[2]).to.equal(true);
            expect(g.gameover).to.equal(false);
            expect(g.winner).to.deep.equal([]);
            addResource("en");
            const midGameElimChat = formatChatLogEntryNodes(
                g.chatLogEntries(["Alice", "Bob", "Carol"]),
                ["Alice", "Bob", "Carol"],
                (key, params) => i18next.t(key, params),
            ).join(" ");
            expect(midGameElimChat).to.match(/Carol was eliminated/i);
        });

        it("eliminates an owner when any of their agents is capture-surrounded", () => {
            const victim = agent("scientist", 2, true);
            const board = militiaRingAround("d4", victim, 1);
            const eliminated = [false, false];
            const owners = captureEliminationOwners(board, eliminated);
            expect(owners).to.deep.equal([2]);
        });

        it("counts eliminated owners militia toward capture surround", () => {
            const victim = agent("scientist", 2, true);
            const board = militiaRingAround("d4", victim, 1);
            const ne = stepCell("d4", "NE");
            if (ne !== undefined) {
                board.set(ne, agent("militia", 3, true));
            }
            expect(captureEliminationOwners(board, [false, false, true])).to.deep.equal([2]);
        });

        it("eliminates on attrition when hand, bag, and sleepers are all empty", () => {
            const board = new Map<string, BoardAgent>();
            const owners = attritionEliminationOwners({
                numplayers: 2,
                currplayer: 1,
                board,
                hands: [["1/scientist/0"], []],
                bags: [[], []],
                kills: [0, 0],
                eliminated: [false, false],
            });
            expect(owners).to.deep.equal([2]);
        });

        it("detects liberation and success wins", () => {
            let liberationLine: string[] | undefined;
            const cells = SLEEPERS_GRAPH.listCells() as string[];
            for (const start of cells) {
                for (const dir of ["NE", "E", "SE", "SW", "W", "NW"] as const) {
                    const run: string[] = [];
                    let cur: string | undefined = start;
                    while (cur !== undefined && run.length < 5) {
                        run.push(cur);
                        cur = stepCell(cur, dir);
                    }
                    if (run.length >= 5) {
                        liberationLine = run.slice(0, 5);
                        break;
                    }
                }
                if (liberationLine !== undefined) {
                    break;
                }
            }
            expect(liberationLine).to.be.an("array").with.length(5);
            const board = new Map<string, BoardAgent>();
            for (const cell of liberationLine!) {
                board.set(cell, agent("scientist", 1, true, `1/scientist/${cell}`));
            }
            expect(hasLiberationWin(1, board)).to.equal(true);

            const edges = SLEEPERS_GRAPH.getEdges();
            const north = edges.get("N")![0]!;
            const south = edges.get("S")![0]!;
            const path = SLEEPERS_GRAPH.path(north, south);
            expect(path).to.not.equal(null);
            expect(path!.length).to.be.greaterThan(0);
            const successBoard = new Map<string, BoardAgent>();
            for (const cell of path!) {
                successBoard.set(cell, agent("militia", 1, true));
            }
            expect(hasSuccessWin(1, successBoard)).to.equal(true);
        });

        it("breaks simultaneous wins in favour of the current player", () => {
            const boardOccupied = new Set<string>();
            const findLine = (): string[] => {
                for (const start of SLEEPERS_GRAPH.listCells() as string[]) {
                    if (boardOccupied.has(start)) {
                        continue;
                    }
                    for (const dir of ["NE", "E", "SE", "SW", "W", "NW"] as const) {
                        const run: string[] = [];
                        let cur: string | undefined = start;
                        while (cur !== undefined && run.length < 5) {
                            if (boardOccupied.has(cur)) {
                                run.length = 0;
                                break;
                            }
                            run.push(cur);
                            cur = stepCell(cur, dir);
                        }
                        if (run.length >= 5) {
                            return run.slice(0, 5);
                        }
                    }
                }
                throw new Error("no line found");
            };
            const line1 = findLine();
            for (const c of line1) {
                boardOccupied.add(c);
            }
            const line2 = findLine();
            const board = new Map<string, BoardAgent>();
            for (const cell of line1) {
                board.set(cell, agent("scientist", 1, true));
            }
            for (const cell of line2) {
                board.set(cell, agent("scientist", 2, true));
            }
            const eliminated = [false, false];
            const outcome = checkGoals({
                numplayers: 2,
                currplayer: 2,
                board,
                hands: [["1/scientist/1"], ["2/militia/1"]],
                bags: [["1/militia/2"], ["2/militia/2"]],
                kills: [0, 0],
                eliminated,
            });
            expect(outcome.gameover).to.equal(true);
            expect(outcome.winner).to.deep.equal([2]);
            const eog = outcome.results.find((r) => r.type === "eog");
            expect(eog?.type === "eog" && eog.reason).to.equal("liberation");
        });

        it("emits attrition as the eog reason when the sole opponent is eliminated by attrition", () => {
            const board = new Map<string, BoardAgent>();
            const hands: string[][] = [["1/scientist/0"], []];
            const bags: string[][] = [[], []];
            const eliminated = [false, false];
            const eliminationReasons = new Map<playerid, "attrition">([[2, "attrition"]]);
            const reason = eogReasonForWinners(
                [1],
                {
                    numplayers: 2,
                    currplayer: 1,
                    board,
                    hands,
                    bags,
                    kills: [0, 0],
                    eliminated,
                },
                eliminationReasons,
            );
            expect(reason).to.equal("attrition");
        });

        it("does not refill an eliminated seat after another player moves", () => {
            const g = gameFrom(
                {
                    currplayer: 2,
                    eliminated: [true, false],
                    hands: [["1/scientist/0"], ["2/militia/0", "2/police/0"]],
                    bags: [[], ["2/recruiter/0"]],
                },
                2,
            );
            const p1HandBefore = [...g.hands[0]!];
            const p1BagBefore = [...g.bags[0]!];
            g.move("recruit@a2,0");
            expect(g.hands[0]).to.deep.equal(p1HandBefore);
            expect(g.bags[0]).to.deep.equal(p1BagBefore);
        });

        it("increments morale kills when killAgentOnBoard runs", () => {
            const board = new Map([["a1", agent("scientist", 2, false)]]);
            const graveyard: Array<{ uid: string; owner: playerid; wasActive: boolean }> = [];
            const kills = [0, 0];
            killAgentOnBoard(board, graveyard, kills, "a1");
            expect(kills[1]).to.equal(1);
            expect(board.has("a1")).to.equal(false);
            expect(graveyard).to.have.length(1);
        });

        it("skips turn order over eliminated seats", () => {
            const g = gameFrom(
                {
                    currplayer: 1,
                    eliminated: [false, true, false],
                    hands: [["1/scientist/0"], ["2/militia/0"], ["3/scientist/1"]],
                    bags: [["1/militia/0"], [], ["3/militia/0"]],
                },
                3,
            );
            g.move("recruit@a4,0");
            expect(g.currplayer).to.equal(3);
        });
    });

    describe("move results", () => {
        const policeDirs: HexDir[] = ["NE", "E", "SE", "SW", "W", "NW"];

        it("emits flip on wake, destroy on saboteur, and move plus capture on police jumps", () => {
            const sabBoard = new Map<string, BoardAgent>([
                ["d4", { uid: "1/saboteur/0", owner: 1, type: "saboteur", faceUp: false }],
            ]);
            const types = new Map([["1/saboteur/0", { type: "saboteur" as const, owner: 1 }]]);
            const sab = gameFrom(
                {
                    currplayer: 1,
                    board: sabBoard,
                    hands: [["1/scientist/0"], ["2/militia/0"]],
                    bags: [["1/militia/1"], ["2/militia/1"]],
                    typesByUid: types,
                },
                2,
            );
            sab.move("wake@d4");
            expect(sab.results.some((r) => r.type === "flip")).to.equal(true);
            expect(sab.results.some((r) => r.type === "destroy")).to.equal(true);

            addResource("en");
            const destroyed = sab.results
                .filter((x) => x.type === "destroy" && x.where !== undefined)
                .map((x) => x.where!.toLowerCase());
            const sabChat = formatChatLogEntryNodes(
                sab.chatLogEntries(["Alice", "Bob"]),
                ["Alice", "Bob"],
                (key, params) => i18next.t(key, params),
            ).join(" ");
            for (const cell of destroyed) {
                expect(sabChat).to.include(cell);
            }
            expect(sabChat).to.match(/destroyed at/i);

            const jumpLine = (() => {
                for (const start of SLEEPERS_GRAPH.listCells() as string[]) {
                    for (const dir of policeDirs) {
                        const mid = stepCell(start, dir);
                        if (mid === undefined) {
                            continue;
                        }
                        const end = stepCell(mid, dir);
                        if (end !== undefined && !SLEEPERS_GRAPH.graph.hasNode(end)) {
                            continue;
                        }
                        if (end !== undefined) {
                            return { police: start, over: mid, land: end };
                        }
                    }
                }
                throw new Error("no police jump line");
            })();
            const { police, over, land } = jumpLine;
            const pBoard = new Map<string, BoardAgent>([
                [police, { uid: "1/police/0", owner: 1, type: "police", faceUp: false }],
                [over, { uid: "2/militia/0", owner: 2, type: "militia", faceUp: false }],
            ]);
            const pTypes = new Map([
                ["1/police/0", { type: "police" as const, owner: 1 }],
                ["2/militia/0", { type: "militia" as const, owner: 2 }],
            ]);
            const pg = gameFrom(
                {
                    currplayer: 1,
                    board: pBoard,
                    hands: [["1/scientist/0"], ["2/militia/0"]],
                    bags: [["1/militia/1"], ["2/militia/1"]],
                    typesByUid: pTypes,
                },
                2,
            );
            pg.move(`wake@${police}; police@${police},${land}`);
            expect(pg.results.some((r) => r.type === "move")).to.equal(true);
            const capture = pg.results.find((r) => r.type === "capture");
            expect(capture).to.not.equal(undefined);
            expect(capture?.how).to.equal("hidden");
            expect(capture?.what).to.equal("2/militia/0");

            addResource("en");
            const nodes = formatChatLogEntryNodes(
                pg.chatLogEntries(["Alice", "Bob"]),
                ["Alice", "Bob"],
                (key, params) => i18next.t(key, params),
            );
            const text = nodes.join(" ");
            expect(text).to.include("Police");
            expect(text).to.match(/sleeper was captured/i);
            expect(text).to.not.include("Militia");
            expect(text).to.not.match(/1\/police\/\d/);
            expect(text).to.not.match(/2\/militia\/\d/);

            const jumpEntry = pg.stack[pg.stack.length - 1]!;
            const jumperStrip = redactMoveStateForExport(jumpEntry, {
                viewer: 1,
                memory: false,
                gameover: false,
            });
            const oppStrip = redactMoveStateForExport(jumpEntry, {
                viewer: 2,
                memory: false,
                gameover: false,
            });
            const jumperCap = jumperStrip._results.find((r) => r.type === "capture");
            const oppCap = oppStrip._results.find((r) => r.type === "capture");
            expect(jumperCap?.what).to.equal(undefined);
            expect(oppCap?.what).to.equal("2/militia/0");
        });

        it("chat from state({ strip, player }) matches strip redaction for hidden captures", () => {
            const jumpLine = (() => {
                const policeDirs: HexDir[] = ["NE", "E", "SE", "SW", "W", "NW"];
                for (const start of SLEEPERS_GRAPH.listCells() as string[]) {
                    for (const dir of policeDirs) {
                        const mid = stepCell(start, dir);
                        if (mid === undefined) {
                            continue;
                        }
                        const end = stepCell(mid, dir);
                        if (end !== undefined && !SLEEPERS_GRAPH.graph.hasNode(end)) {
                            continue;
                        }
                        if (end !== undefined) {
                            return { police: start, over: mid, land: end };
                        }
                    }
                }
                throw new Error("no police jump line");
            })();
            const { police, over, land } = jumpLine;
            const pg = gameFrom(
                {
                    currplayer: 1,
                    board: new Map([
                        [police, { uid: "1/police/0", owner: 1, type: "police", faceUp: false }],
                        [over, { uid: "2/militia/0", owner: 2, type: "militia", faceUp: false }],
                    ]),
                    hands: [["1/scientist/0"], ["2/militia/1"]],
                    bags: [["1/militia/1"], ["2/militia/2"]],
                    typesByUid: new Map([
                        ["1/police/0", { type: "police", owner: 1 }],
                        ["2/militia/0", { type: "militia", owner: 2 }],
                    ]),
                },
                2,
            );
            pg.move(`wake@${police}; police@${police},${land}`);

            addResource("en");
            const fmt = (g: SleepersGame) =>
                formatChatLogEntryNodes(
                    g.chatLogEntries(["Alice", "Bob"]),
                    ["Alice", "Bob"],
                    (key, params) => i18next.t(key, params),
                )
                    .join(" ");

            const jumperClient = new SleepersGame(
                JSON.stringify(pg.state({ strip: true, player: 1 }), replacer),
            );
            const opponentClient = new SleepersGame(
                JSON.stringify(pg.state({ strip: true, player: 2 }), replacer),
            );
            expect(fmt(jumperClient)).to.match(/sleeper was captured/i);
            expect(fmt(jumperClient)).to.not.include("Militia");
            expect(fmt(opponentClient)).to.include("Militia");
        });

        it("emits swap on double agent and use on disguise copy", () => {
            const doubleCell = "c4";
            const target = neighbours(doubleCell)[0]!;
            const dBoard = new Map<string, BoardAgent>([
                [doubleCell, { uid: "1/double/0", owner: 1, type: "double", faceUp: false }],
                [target, { uid: "2/scientist/0", owner: 2, type: "scientist", faceUp: true }],
            ]);
            const dTypes = new Map(
                [...dBoard.values()].map((a) => [a.uid, { type: a.type!, owner: a.owner }]),
            );
            const dg = gameFrom(
                {
                    currplayer: 1,
                    board: dBoard,
                    hands: [["1/scientist/0"], ["2/militia/0"]],
                    bags: [["1/militia/1"], ["2/militia/1"]],
                    typesByUid: dTypes,
                },
                2,
            );
            dg.move(`wake@${doubleCell}; double@${target}`);
            expect(dg.results.some((r) => r.type === "swap")).to.equal(true);

            const disguiseCell = "d5";
            const adjacent = neighbours(disguiseCell)[0]!;
            const victim = neighbours(adjacent).find((c) => c !== disguiseCell)!;
            const gBoard = new Map<string, BoardAgent>([
                [disguiseCell, { uid: "1/disguise/0", owner: 1, type: "disguise", faceUp: false }],
                [adjacent, { uid: "2/informant/0", owner: 2, type: "informant", faceUp: true }],
                [victim, { uid: "2/scientist/0", owner: 2, type: "scientist", faceUp: true }],
            ]);
            const gTypes = new Map(
                [...gBoard.values()].map((a) => [a.uid, { type: a.type!, owner: a.owner }]),
            );
            const gg = gameFrom(
                {
                    currplayer: 1,
                    board: gBoard,
                    hands: [["1/scientist/0"], ["2/militia/0"]],
                    bags: [["1/militia/1"], ["2/militia/1"]],
                    typesByUid: gTypes,
                },
                2,
            );
            gg.move(`wake@${disguiseCell}; disguise@${adjacent}; informant@${victim}`);
            expect(gg.results.some((r) => r.type === "use" && r.what === "informant")).to.equal(true);

            addResource("en");
            const informantChat = formatChatLogEntryNodes(
                gg.chatLogEntries(["Alice", "Bob"]),
                ["Alice", "Bob"],
                (key, params) => i18next.t(key, params),
            ).join(" ");
            expect(informantChat).to.match(/used Informant/i);

            const disguiseCell2 = "e2";
            const doubleAt = neighbours(disguiseCell2)[0]!;
            const swapTarget = neighbours(doubleAt).find((c) => c !== disguiseCell2)!;
            const dBoard2 = new Map<string, BoardAgent>([
                [disguiseCell2, { uid: "1/disguise/0", owner: 1, type: "disguise", faceUp: false }],
                [doubleAt, { uid: "2/double/0", owner: 2, type: "double", faceUp: true }],
                [swapTarget, { uid: "2/scientist/0", owner: 2, type: "scientist", faceUp: true }],
            ]);
            const dTypes2 = new Map(
                [...dBoard2.values()].map((a) => [a.uid, { type: a.type!, owner: a.owner }]),
            );
            const gg2 = gameFrom(
                {
                    currplayer: 1,
                    board: dBoard2,
                    hands: [["1/scientist/0"], ["2/militia/0"]],
                    bags: [["1/militia/1"], ["2/militia/1"]],
                    typesByUid: dTypes2,
                },
                2,
            );
            gg2.move(`wake@${disguiseCell2}; disguise@${doubleAt}; double@${swapTarget}`);
            expect(gg2.results.some((r) => r.type === "use" && r.what === "double")).to.equal(true);
            expect(gg2.results.some((r) => r.type === "swap")).to.equal(true);
            const disguiseDoubleChat = formatChatLogEntryNodes(
                gg2.chatLogEntries(["Alice", "Bob"]),
                ["Alice", "Bob"],
                (key, params) => i18next.t(key, params),
            ).join(" ");
            expect(disguiseDoubleChat).to.match(/used Double agent/i);
            expect(disguiseDoubleChat).to.match(/swapped/i);
        });
    });

    describe("phase 7 — strip, chat, and randomMove", () => {
        it("stripped export redacts recruit results and opponent hands mid-game", () => {
            const g = gameFrom(
                {
                    currplayer: 1,
                    hands: [["1/scientist/0"], ["2/militia/0"]],
                    bags: [["1/police/0"], ["2/police/1"]],
                },
                2,
            );
            g.move("recruit@d4,0");
            const idx = g.stack.length - 1;
            const full = g.state().stack[idx]!;
            const stripped = g.state({ strip: true, player: 1 }).stack[idx]!;
            const fullPlace = full._results.find((r) => r.type === "place" && r.how === "recruit");
            const stripPlace = stripped._results.find((r) => r.type === "place" && r.how === "recruit");
            expect(fullPlace?.what).to.be.a("string");
            expect(stripPlace?.what).to.equal(undefined);
            expect(stripped.hands[1]).to.deep.equal([]);
            expect(stripped.hands[0]!.length).to.equal(g.hands[0]!.length);
        });

        it("ignores strip when gameover so review keeps recruit identities", () => {
            const g = gameFrom(
                {
                    kills: [MORALE_ELIMINATION_KILLS, 0],
                    hands: [["1/scientist/0"], ["2/militia/0"]],
                    bags: [["1/militia/1"], ["2/militia/2"]],
                },
                2,
            );
            g.move("recruit@d4,0");
            expect(g.gameover).to.equal(true);
            const idx = g.stack.length - 1;
            const stripped = g.state({ strip: true, player: 1 }).stack[idx]!;
            expect(
                stripped._results.some((r) => r.type === "place" && r.how === "recruit" && r.what !== undefined),
            ).to.equal(true);
        });

        it("memory variant redacts the viewer own face-down sleepers in export", () => {
            const cell = "d4";
            const uid = "1/scientist/0";
            const base = gameFrom(
                {
                    board: new Map([[cell, { uid, owner: 1, type: "scientist", faceUp: false }]]),
                    hands: [[], []],
                    bags: [[], []],
                    typesByUid: new Map([[uid, { type: "scientist", owner: 1 }]]),
                },
                2,
                ["memory"],
            );
            const entry = redactMoveStateForExport(base.stack[0]!, {
                viewer: 1,
                memory: true,
                gameover: false,
            });
            expect(entry.typesByUid.has(uid)).to.equal(false);
            expect(entry.board.get(cell)?.type).to.equal(undefined);
        });

        it("render trusts stripped export for opponent sleepers on the board", () => {
            const cell = "d4";
            const g = gameFrom(
                {
                    currplayer: 2,
                    board: new Map([
                        [cell, { uid: "1/scientist/0", owner: 1, type: "scientist", faceUp: false }],
                    ]),
                    hands: [[], ["2/militia/0"]],
                    bags: [[], ["2/police/0"]],
                },
                2,
            );
            const exported = g.state({ strip: true, player: 2 });
            const view = new SleepersGame(exported);
            view.load(exported.stack.length - 1);
            const unknownKey = agentPieceKey(1, undefined, "unknown");
            expect(view.render().pieces).to.include(unknownKey);
        });

        it("stripped render JSON does not encode hidden opponent types in piece keys or uids", () => {
            const hiddenCell = "d4";
            const publicCell = "c4";
            const hiddenUid = "1/militia/0";
            const publicUid = "1/scientist/0";
            const sleeperUid = "1/police/0";
            const g = gameFrom(
                {
                    currplayer: 2,
                    board: new Map([
                        [
                            hiddenCell,
                            { uid: hiddenUid, owner: 1, type: "militia", faceUp: false },
                        ],
                        [
                            publicCell,
                            { uid: publicUid, owner: 1, type: "scientist", faceUp: true },
                        ],
                    ]),
                    hands: [
                        [sleeperUid, "1/recruiter/0"],
                        ["2/saboteur/0"],
                    ],
                    bags: [["1/informant/0"], ["2/double/0"]],
                    graveyard: [{ uid: sleeperUid, owner: 1, wasActive: false }],
                    typesByUid: new Map([
                        [hiddenUid, { type: "militia", owner: 1 }],
                        [publicUid, { type: "scientist", owner: 1 }],
                        [sleeperUid, { type: "police", owner: 1 }],
                        ["1/recruiter/0", { type: "recruiter", owner: 1 }],
                        ["2/saboteur/0", { type: "saboteur", owner: 2 }],
                        ["1/informant/0", { type: "informant", owner: 1 }],
                        ["2/double/0", { type: "double", owner: 2 }],
                    ]),
                },
                2,
            );
            const view = new SleepersGame(g.state({ strip: true, player: 2 }));
            view.load(view.stack.length - 1);
            const rep = view.render();
            const blob = JSON.stringify(rep);

            expect(blob).to.not.include(hiddenUid);
            expect(blob).to.not.include(sleeperUid);
            expect(rep.pieces).to.include(agentPieceKey(1, undefined, "unknown"));
            expect(rep.pieces).to.include(agentPieceKey(1, "scientist", "active"));
            for (const type of Object.keys(AGENT_TYPE_CODE) as AgentType[]) {
                if (type === "scientist") {
                    continue;
                }
                const code = AGENT_TYPE_CODE[type];
                expect(rep.pieces).to.not.include(`s1${code}`);
                expect(rep.pieces).to.not.include(`a1${code}`);
            }

            const handAreas = (rep.areas ?? []).filter((a) => {
                if (a.type !== "pieces") {
                    return false;
                }
                const label =
                    typeof a.label === "string" ? a.label : (a.label as { textKey: string }).textKey;
                return label.includes("LABEL_HAND");
            });
            expect(handAreas.length).to.equal(1);
            expect(handAreas[0]!.ownerMark).to.equal(undefined);

            for (const [key, glyph] of Object.entries(rep.legend ?? {})) {
                if (!key.startsWith("u1")) {
                    continue;
                }
                const layers = Array.isArray(glyph) ? glyph : [glyph];
                for (const layer of layers) {
                    if (typeof layer === "object" && layer.name !== undefined && layer.name !== "piece") {
                        expect.fail(`unknown legend ${key} must not expose symbol ${layer.name}`);
                    }
                }
            }
        });

        it("assertChatLogParity for recruit with full results on the server game", () => {
            addResource("en");
            const names = ["Red", "Blue"];
            const g = gameFrom(
                {
                    currplayer: 1,
                    hands: [["1/scientist/0"], ["2/militia/0"]],
                    bags: [["1/police/0"], ["2/police/1"]],
                },
                2,
            );
            g.move("recruit@d4,0");
            assertChatLogParity(g, names);
            const moveLines = g.chatLogEntries(names)[0]!.lines.map((l) => l.textKey);
            expect(moveLines).to.include("apresults:sleepers.RECRUIT.default");
        });

        it("redactStackForPlayer matches redactMoveStateForExport", () => {
            const g = gameFrom(
                {
                    currplayer: 1,
                    hands: [["1/scientist/0"], ["2/militia/0"]],
                    bags: [["1/police/0"], ["2/police/1"]],
                },
                2,
            );
            g.move("recruit@d4,0");
            const entry = g.stack[g.stack.length - 1]!;
            const opts = { viewer: 1 as const, memory: false, gameover: false };
            expect(redactStackForPlayer(entry, opts)).to.deep.equal(redactMoveStateForExport(entry, opts));
        });

        it("strip masks opponent reserve uids and graveyard sleeper identities", () => {
            const sleeperUid = "1/scientist/0";
            const g = gameFrom(
                {
                    currplayer: 2,
                    board: new Map(),
                    hands: [[sleeperUid], ["2/militia/0"]],
                    bags: [["1/police/0"], ["2/police/1"]],
                    graveyard: [{ uid: sleeperUid, owner: 1, wasActive: false }],
                },
                2,
            );
            const entry = g.stack[0]!;
            const stripped = redactMoveStateForExport(entry, {
                viewer: 2,
                memory: false,
                gameover: false,
            });
            expect(stripped.bags[0]).to.deep.equal([""]);
            expect(stripped.hands[0]).to.deep.equal([]);
            expect(stripped.typesByUid.has(sleeperUid)).to.equal(false);
        });

        it("graveyard hidden sleepers use owner colour discs, not neutral grey", () => {
            const sleeperUid = "2/ringleader/0";
            const g = gameFrom(
                {
                    currplayer: 1,
                    board: new Map(),
                    hands: [["1/scientist/0"], ["2/militia/0"]],
                    bags: [["1/police/0"], ["2/police/1"]],
                    graveyard: [{ uid: sleeperUid, owner: 2, wasActive: false }],
                    typesByUid: new Map(),
                },
                2,
            );
            const rep = g.render();
            const unknownP2 = agentPieceKey(2, undefined, "unknown");
            const areaDiscs =
                rep.areas
                    ?.filter((a) => a.type === "pieces")
                    .flatMap((a) =>
                        typeof a.pieces[0] === "string" ? (a.pieces as string[]) : [],
                    ) ?? [];
            expect(areaDiscs).to.include(unknownP2);
            expect(rep.legend?.UNKSLEEP).to.equal(undefined);
        });

        it("strip redacts recruit identities but keeps public activation results", () => {
            const recruitG = gameFrom(
                {
                    currplayer: 1,
                    hands: [["1/scientist/0"], ["2/militia/0"]],
                    bags: [["1/police/0"], ["2/police/1"]],
                },
                2,
            );
            recruitG.move("recruit@a2,0");
            const stripRecruit = redactMoveStateForExport(recruitG.stack[1]!, {
                viewer: 1,
                memory: false,
                gameover: false,
            });
            expect(
                stripRecruit._results.some(
                    (r) => r.type === "place" && r.how === "recruit" && r.what === undefined,
                ),
            ).to.equal(true);

            const wakeG = gameFrom(
                {
                    currplayer: 1,
                    board: new Map([
                        ["d4", { uid: "1/saboteur/0", owner: 1, type: "saboteur", faceUp: false }],
                    ]),
                    hands: [["1/scientist/0"], ["2/militia/0"]],
                    bags: [["1/militia/1"], ["2/militia/1"]],
                    typesByUid: new Map([["1/saboteur/0", { type: "saboteur", owner: 1 }]]),
                },
                2,
            );
            wakeG.move("wake@d4");
            const stripWake = redactMoveStateForExport(wakeG.stack[1]!, {
                viewer: 1,
                memory: false,
                gameover: false,
            });
            expect(stripWake._results.some((r) => r.type === "flip")).to.equal(true);
            expect(stripWake._results.some((r) => r.type === "destroy")).to.equal(true);
        });

        it("strip keeps hidden capture uid for the captured agent owner only", () => {
            const jumpLine = (() => {
                const policeDirs: HexDir[] = ["NE", "E", "SE", "SW", "W", "NW"];
                for (const start of SLEEPERS_GRAPH.listCells() as string[]) {
                    for (const dir of policeDirs) {
                        const mid = stepCell(start, dir);
                        if (mid === undefined) {
                            continue;
                        }
                        const end = stepCell(mid, dir);
                        if (end !== undefined && !SLEEPERS_GRAPH.graph.hasNode(end)) {
                            continue;
                        }
                        if (end !== undefined) {
                            return { police: start, over: mid, land: end };
                        }
                    }
                }
                throw new Error("no police jump line");
            })();
            const { police, over, land } = jumpLine;
            const pg = gameFrom(
                {
                    currplayer: 1,
                    board: new Map([
                        [police, { uid: "1/police/0", owner: 1, type: "police", faceUp: false }],
                        [over, { uid: "2/militia/0", owner: 2, type: "militia", faceUp: false }],
                    ]),
                    hands: [["1/scientist/0"], ["2/militia/1"]],
                    bags: [["1/militia/1"], ["2/militia/2"]],
                    typesByUid: new Map([
                        ["1/police/0", { type: "police", owner: 1 }],
                        ["2/militia/0", { type: "militia", owner: 2 }],
                    ]),
                },
                2,
            );
            pg.move(`wake@${police}; police@${police},${land}`);
            const entry = pg.stack[pg.stack.length - 1]!;
            const forJumper = redactMoveStateForExport(entry, {
                viewer: 1,
                memory: false,
                gameover: false,
            });
            const forOpponent = redactMoveStateForExport(entry, {
                viewer: 2,
                memory: false,
                gameover: false,
            });
            const jumperCapture = forJumper._results.find((r) => r.type === "capture" && r.where === over);
            const oppCapture = forOpponent._results.find((r) => r.type === "capture" && r.where === over);
            expect(jumperCapture?.what).to.equal(undefined);
            expect(jumperCapture?.how).to.equal("hidden");
            expect(oppCapture?.what).to.equal("2/militia/0");
            expect(oppCapture?.how).to.equal(undefined);
        });

        it("randomMove returns a validateMove-complete recruit from a fixture", () => {
            const g = gameFrom(
                {
                    currplayer: 1,
                    hands: [["1/scientist/0"], ["2/militia/0"]],
                    bags: [["1/police/0"], ["2/police/1"]],
                },
                2,
            );
            const wire = g.randomMove();
            expect(wire.length).to.be.greaterThan(0);
            const v = g.validateMove(wire);
            expect(v.valid).to.equal(true);
            expect(v.complete).to.equal(1);
        });
    });
});
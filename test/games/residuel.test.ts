import { expect } from "chai";
import { ResiduelGame } from "../../src/games/residuel.js";
import { normalizeHexMove, RhombilleEvenGraph } from "../../src/common/graphs/rhombille-even.js";
import { replacer, reviver } from "../../src/common/index.js";
import { chatCollectFakePlayerNames } from "../fixtures/chat/collectFake.js";
import { residuelMidgameMoves } from "../fixtures/residuel-midgame-moves.js";
import type { APRenderRep } from "@abstractplay/renderer/build/schemas/schema";
import type { ChatLogLine } from "../../src/games/_base.js";

describe("Residuel", () => {
    const graph = new RhombilleEvenGraph();

    function firstLegalFootprint(g: ResiduelGame): string {
        const mv = g.moves().find((m) => m !== "pass");
        if (mv === undefined) {
            throw new Error("no legal footprint");
        }
        return mv;
    }

    function setTerritoryScore(g: ResiduelGame, seat: 1 | 2, diamonds: number): void {
        if (diamonds <= 0) {
            return;
        }
        const cells = Array.from({ length: diamonds }, (_, i) => `score${seat}x${i}`);
        g.claims.set(cells.join(","), seat);
    }

    function finishOpening(g: ResiduelGame): void {
        if (g.hexPlacements.length >= 2) {
            return;
        }
        g.move(firstLegalFootprint(g));
        g.move(firstLegalFootprint(g));
    }

    function runCheckEog(g: ResiduelGame): void {
        (g as unknown as { checkEOG(): ResiduelGame }).checkEOG();
    }

    function endgameFrom(
        opts: { lastOwner: 1 | 2; swapped: boolean; scores: [number, number] },
    ): ResiduelGame {
        const g = new ResiduelGame();
        finishOpening(g);
        g.swapped = opts.swapped;
        g.claims = new Map();
        setTerritoryScore(g, 1, opts.scores[0]);
        setTerritoryScore(g, 2, opts.scores[1]);
        const placements = [...g.hexPlacements];
        placements[placements.length - 1] = {
            ...placements[placements.length - 1]!,
            owner: opts.lastOwner,
        };
        g.hexPlacements = placements;
        g.tilesLeft = [0, 0];
        g.currplayer = opts.lastOwner === 1 ? 2 : 1;
        g.gameover = false;
        g.winner = [];
        g.results = [];
        runCheckEog(g);
        return g;
    }

    it("normalizes hex moves lexicographically", () => {
        const cells = ["b2", "a1", "c1"];
        expect(normalizeHexMove(cells)).to.equal("a1,b2,c1");
    });

    it("sameMove compares normalized hex footprints and pass", () => {
        const g = new ResiduelGame();
        expect(g.sameMove("j8, j9, k4", "k4,j8,j9")).to.equal(true);
        expect(g.sameMove("j8", "j8")).to.equal(true);
        expect(g.sameMove("j8,j9,k4", "i4,j7,j8")).to.equal(false);
        expect(g.sameMove("pass", "pass")).to.equal(true);
    });

    it("P1 opens, P2 places second — main play starts with P1", () => {
        const g = new ResiduelGame();
        const m1 = firstLegalFootprint(g);
        g.move(m1);
        expect(g.hexPlacements).to.have.length(1);
        expect(g.currplayer).to.equal(2);
        const m2 = firstLegalFootprint(g);
        g.move(m2);
        expect(g.hexPlacements).to.have.length(2);
        expect(g.swapped).to.equal(false);
        expect(g.currplayer).to.equal(1);
    });

    it("getButtons swap issues pass move validated by validateMove", () => {
        const g = new ResiduelGame();
        g.move(firstLegalFootprint(g));
        expect(g.getButtons()).to.deep.equal([
            { label: "apgames:buttons.residuel.swapColours", move: "pass" },
        ]);
        const v = g.validateMove("pass");
        expect(v.valid).to.equal(true);
        expect(v.complete).to.equal(1);
    });

    it("P2 swap passes ownership and palette role", () => {
        const g = new ResiduelGame();
        const m1 = firstLegalFootprint(g);
        g.move(m1);
        expect(g.board.size).to.equal(3);
        g.move("pass");
        expect(g.swapped).to.equal(true);
        expect(g.currplayer).to.equal(1);
        expect(g.paletteRole(2)).to.equal(1);
        expect(g.getPlayerColour(2).palette).to.equal(1);
        const m2 = firstLegalFootprint(g);
        g.move(m2);
        expect(g.currplayer).to.equal(2);
        expect(g.hexPlacements).to.have.length(2);
    });

    it("handleClick deselects an already selected diamond", () => {
        const g = new ResiduelGame();
        const fp = "h8,h9,i5";
        const [colH8, rowH8] = g.algebraic2coords("h8");
        const deselect = g.handleClick(fp, rowH8, colH8, undefined);
        expect(deselect.valid).to.equal(true);
        expect(deselect.move).to.equal("h9,i5");
        expect(deselect.complete).to.equal(-1);

        const [colH9, rowH9] = g.algebraic2coords("h9");
        const spaced = g.handleClick("h8, h9", rowH9, colH9, undefined);
        expect(spaced.valid).to.equal(true);
        expect(spaced.move).to.equal("h8");
    });

    it("autocompletes when two diamonds determine a unique legal hex", () => {
        const g = new ResiduelGame();
        const fp = "h8,h9,i5";
        expect(g.graph.isFootprint(fp.split(","))).to.equal(true);
        expect(g.moves()).to.include(fp);
        const partial = "h8,h9";
        const v = g.validateMove(partial);
        expect(v.valid).to.equal(true);
        expect(v.autocomplete).to.equal(fp);

        const [col, row] = g.algebraic2coords("h9");
        const click = g.handleClick("h8", row, col, undefined);
        expect(click.valid).to.equal(true);
        expect(click.move).to.equal(fp);
        expect(click.complete).to.equal(1);
    });

    it("rejects a second diamond that cannot complete a legal hex", () => {
        const g = new ResiduelGame();
        const fp = firstLegalFootprint(g);
        const [first] = fp.split(",");
        const neighbours = new Set(g.graph.neighbours(first!));
        const cells = g.graph.listCells(false) as string[];
        const disjoint = cells.find((c) => !neighbours.has(c) && !g.board.has(c));
        expect(disjoint).to.not.equal(undefined);
        const bad = g.validateMove(`${first},${disjoint}`);
        expect(bad.valid).to.equal(false);

        const [c0, c1] = fp.split(",");
        const ok = g.validateMove(`${c0},${c1}`);
        expect(ok.valid).to.equal(true);
        expect(ok.complete).to.equal(-1);
    });

    it("invalid third diamond keeps prior partial selection for render", () => {
        const g = new ResiduelGame();
        const fp = "h8,h9,i5";
        expect(g.graph.isFootprint(fp.split(","))).to.equal(true);
        expect(g.coords2algebraic(9, 4)).to.equal("n10");
        g.move("h8,h9", { partial: true, trusted: true });
        const click = g.handleClick("h8,h9", 4, 9, undefined) as {
            valid: boolean;
            move: string;
            canrender?: boolean;
        };
        expect(click.valid).to.equal(false);
        expect(click.move).to.equal("h8,h9");
        expect(click.canrender).to.equal(true);

        g.move("h8,h9", { partial: true, trusted: true });
        const complete = g.handleClick("h8,h9", 9, 4, undefined);
        expect(complete.move).to.equal(fp);
        expect(complete.valid).to.equal(true);
        expect(complete.complete).to.equal(1);
    });

    it("enter annotation marks the placed hex", () => {
        const g = new ResiduelGame();
        const fp = firstLegalFootprint(g);
        g.move(fp);
        const rep = g.render();
        expect(rep.annotations).to.not.equal(undefined);
        const enters = rep.annotations!.filter((a) => a.type === "enter");
        expect(enters).to.have.length(1);
        expect(enters[0]!.targets).to.have.length(3);
    });

    it("partial move previews each selected diamond in render", () => {
        const g = new ResiduelGame();
        const fp = firstLegalFootprint(g);
        const [c0, c1] = fp.split(",");
        g.move(c0!, { partial: true, trusted: true });
        expect(g.pendingCells).to.deep.equal([c0]);
        const one = g.render().pieces as { cells: unknown[] }[];
        expect(one).to.have.length(1);
        expect(one[0]!.cells).to.have.length(1);

        g.move(`${c0},${c1}`, { partial: true, trusted: true });
        const two = g.render().pieces as { cells: unknown[] }[];
        expect(two.length).to.be.at.least(2);

        g.move(fp, { partial: true, trusted: true });
        const hex = g.render().pieces as { cells: unknown[] }[];
        expect(hex).to.have.length(1);
        expect(hex[0]!.cells).to.have.length(3);
        const committed = new ResiduelGame();
        committed.move(fp);
        expect(committed.pendingCells).to.have.length(0);
        expect((committed.render().pieces as unknown[]).length).to.equal(1);
    });

    it("rejects non-footprint triples", () => {
        const g = new ResiduelGame();
        const cells = graph.listCells(false) as string[];
        let bad = "";
        outer: for (let i = 0; i < cells.length; i++) {
            for (let j = i + 1; j < cells.length; j++) {
                for (let k = j + 1; k < cells.length; k++) {
                    const triple = [cells[i]!, cells[j]!, cells[k]!];
                    if (!graph.isFootprint(triple)) {
                        bad = normalizeHexMove(triple);
                        break outer;
                    }
                }
            }
        }
        if (bad === "") {
            return;
        }
        const v = g.validateMove(bad);
        expect(v.valid).to.equal(false);
    });

    it("serializes swapped flag and claims", () => {
        const g = new ResiduelGame();
        g.move(firstLegalFootprint(g));
        g.move("pass");
        const raw = JSON.stringify(g.state(), replacer);
        const g2 = new ResiduelGame(JSON.parse(raw, reviver));
        expect(g2.swapped).to.equal(true);
        expect(g2.tilesLeft).to.deep.equal(g.tilesLeft);
    });

    it("claims enclosed interior pockets on the carved board (midgame replay)", () => {
        const g = new ResiduelGame();
        for (const mv of residuelMidgameMoves) {
            g.move(mv, { trusted: true });
        }
        expect(g.claims.has("a3,b4,b5")).to.equal(true);
        expect(g.claims.has("a4,a5,b8,b9")).to.equal(true);
        let diamonds = 0;
        for (const key of g.claims.keys()) {
            diamonds += key.split(",").length;
        }
        expect(diamonds).to.be.lessThan(40);
        expect(diamonds).to.be.greaterThan(0);

        const rep = g.render() as APRenderRep;
        const markers = rep.board && "markers" in rep.board ? rep.board.markers : undefined;
        expect(markers).to.not.equal(undefined);
        expect(markers!.filter((m) => m.type === "flood")).to.not.have.length(0);
    });

    it("palette 2 receives +1 when palette 1 placed the last piece", () => {
        const g = endgameFrom({ lastOwner: 1, swapped: false, scores: [3, 3] });
        expect(g.gameover).to.equal(true);
        expect(g.winner).to.deep.equal([2]);
        expect(g.getPlayerScore(1)).to.equal(3);
        expect(g.getPlayerScore(2)).to.equal(4);
        expect(g.sidebarScores()[0]!.scores).to.deep.equal(["3", "4"]);
        const bonus = g.results.find(
            (r) => r.type === "claim" && "how" in r && r.how === "final_placement_bonus",
        );
        expect(bonus).to.not.equal(undefined);
        expect((bonus as { who?: number }).who).to.equal(2);
    });

    it("no final bonus when palette 2 placed the last piece", () => {
        const g = endgameFrom({ lastOwner: 2, swapped: false, scores: [3, 3] });
        expect(g.winner).to.deep.equal([]);
        expect(g.getPlayerScore(1)).to.equal(3);
        expect(g.getPlayerScore(2)).to.equal(3);
        expect(
            g.results.some((r) => r.type === "claim" && "how" in r && r.how === "final_placement_bonus"),
        ).to.equal(false);
    });

    it("final bonus respects colour swap (palette role, not seat number)", () => {
        const g = endgameFrom({ lastOwner: 2, swapped: true, scores: [4, 4] });
        expect(g.paletteRole(2)).to.equal(1);
        expect(g.seatForPalette(2)).to.equal(1);
        expect(g.winner).to.deep.equal([1]);
        expect(g.getPlayerScore(1)).to.equal(5);
        expect(g.getPlayerScore(2)).to.equal(4);
        expect(g.sidebarScores()[0]!.scores).to.deep.equal(["5", "4"]);
        const bonus = g.results.find(
            (r) => r.type === "claim" && "how" in r && r.how === "final_placement_bonus",
        ) as { who?: number } | undefined;
        expect(bonus?.who).to.equal(1);
    });

    it("logs the final-placement bonus in the chat catalog", () => {
        const g = new ResiduelGame();
        const lines: ChatLogLine[] = [];
        const ctx = { results: [], currplayer: 2, defaultSeat: 2 as const, players: chatCollectFakePlayerNames };
        expect(
            g.collectChatLogLine(
                lines,
                {
                    type: "claim",
                    who: 2,
                    whose: 1,
                    count: 1,
                    how: "final_placement_bonus",
                },
                ctx,
            ),
        ).to.equal(true);
        expect(lines[0]!.textKey).to.equal("apresults:residuel.CLAIM.final_placement_bonus");
        expect(lines[0]!.textParams).to.deep.include({ player: "Bob", lastPlayer: "Alice" });
    });

    it("sidebar and getPlayerScore count claimed diamonds (no bonus before EOG)", () => {
        const g = new ResiduelGame();
        for (const mv of residuelMidgameMoves) {
            g.move(mv, { trusted: true });
        }
        expect(g.gameover).to.equal(false);
        const scores = g.sidebarScores();
        expect(scores).to.have.length(1);
        expect(scores[0]!.scores).to.deep.equal([
            String(g.getPlayerScore(1)),
            String(g.getPlayerScore(2)),
        ]);
        expect(Number(scores[0]!.scores[0]) + Number(scores[0]!.scores[1])).to.be.greaterThan(0);
    });
});
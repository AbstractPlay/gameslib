import { expect } from "chai";
import { ResiduelGame } from "../../src/games/residuel.js";
import { normalizeHexMove, RhombilleEvenGraph } from "../../src/common/graphs/rhombille-even.js";
import { replacer, reviver } from "../../src/common/index.js";
import { residuelMidgameMoves } from "../fixtures/residuel-midgame-moves.js";
import type { APRenderRep } from "@abstractplay/renderer/build/schemas/schema";

describe("Residuel", () => {
    const graph = new RhombilleEvenGraph();

    function firstLegalFootprint(g: ResiduelGame): string {
        const mv = g.moves().find((m) => m !== "pass");
        if (mv === undefined) {
            throw new Error("no legal footprint");
        }
        return mv;
    }

    it("normalizes hex moves lexicographically", () => {
        const cells = ["b2", "a1", "c1"];
        expect(normalizeHexMove(cells)).to.equal("a1,b2,c1");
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

    it("sidebar shows claimed-area scores only", () => {
        const g = new ResiduelGame();
        for (const mv of residuelMidgameMoves) {
            g.move(mv, { trusted: true });
        }
        const scores = g.sidebarScores();
        expect(scores).to.have.length(1);
        expect(Number(scores[0]!.scores[0]) + Number(scores[0]!.scores[1])).to.be.greaterThan(0);
    });
});
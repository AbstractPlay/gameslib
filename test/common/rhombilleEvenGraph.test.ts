import { expect } from "chai";
import { readFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { RESIDUEL_CARVED_BLOCKED, RhombilleEvenGraph, normalizeHexMove } from "../../src/common/graphs/rhombille-even.js";

const carvedBlockedFixture = JSON.parse(
    readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../fixtures/residuel-carved-blocked.json"), "utf8"),
) as { row: number; col: number }[];

describe("RhombilleEvenGraph", () => {
    const g = new RhombilleEvenGraph();

    it("matches renderer carved 8×9 blocked list", () => {
        const norm = (cells: { row: number; col: number }[]) =>
            [...cells].map((c) => `${c.row},${c.col}`).sort();
        expect(norm([...RESIDUEL_CARVED_BLOCKED])).to.deep.equal(norm(carvedBlockedFixture));
    });

    it("round-trips algebraic coords for playable cells", () => {
        const cell = "a3";
        const [col, row] = g.algebraic2coords(cell);
        expect(g.coords2algebraic(col, row)).to.equal(cell);
    });

    it("exposes hex footprints as sorted triples", () => {
        expect(g.footprints.length).to.be.greaterThan(0);
        for (const mv of g.footprints) {
            const parts = mv.split(",");
            expect(parts).to.have.length(3);
            expect(mv).to.equal(normalizeHexMove(parts));
        }
    });

    it("detects outer rim via exposed edges, not low neighbour count alone", () => {
        let rim = 0;
        let lowDegreeInterior = 0;
        for (const node of g.graph.nodes()) {
            if (g.hasExposedPlayfieldEdge(node)) {
                rim++;
            }
            if (g.neighbours(node).length < 6 && !g.hasExposedPlayfieldEdge(node)) {
                lowDegreeInterior++;
            }
        }
        expect(rim).to.be.greaterThan(0);
        expect(lowDegreeInterior).to.be.greaterThan(0);
    });

    it("neighbour relation is symmetric", () => {
        for (const node of g.graph.nodes()) {
            for (const n of g.neighbours(node)) {
                expect(g.neighbours(n)).to.include(node);
            }
        }
    });

    it("recognises valid footprint triples", () => {
        const mv = g.footprints[0]!;
        expect(g.isFootprint(mv.split(","))).to.equal(true);
        expect(g.isFootprint([...mv.split(","), mv.split(",")[0]!].slice(0, 3))).to.equal(true);
    });

    it("treats three rhombi meeting at a vertex as one hex footprint", () => {
        expect(g.isFootprint(["h8", "h9", "i5"])).to.equal(true);
    });

    it("recognises Residuel regression hex placement", () => {
        expect(g.isFootprint(["l8", "l9", "m5"])).to.equal(true);
    });

    it("rejects contiguous triples that are not six-edge hex tiles", () => {
        const cells = [
            g.coords2algebraic(1, 2),
            g.coords2algebraic(2, 2),
            g.coords2algebraic(1, 3),
        ];
        expect(g.isFootprint(cells)).to.equal(false);
    });
});
import { expect } from "chai";
import { boardPieceDotsToHexLintels } from "../../src/common/hexPolyToLintels.js";
import { PunctGraph } from "../../src/games/punct/graph.js";
import { pieceDots } from "../../src/games/punct/pieces.js";

describe("PÜNCT board lintels from hex adjacency", () => {
    const graph = new PunctGraph();

    it("T at e8/1 uses connected lintels from board adjacency", () => {
        const dots = pieceDots(graph, "T", 1, "e8");
        expect(dots.map((d) => d.cell).sort()).to.deep.equal(["d7", "e7", "e8"]);
        expect(dots.find((d) => d.role === "punct")?.cell).to.equal("e8");
        const lintels = boardPieceDotsToHexLintels(graph, dots);
        expect(lintels.map((c) => c.lintel).sort()).to.deep.equal(
            ["lintelp_E_SE", "lintelp_NE_NW", "lintelp_SW_W"].sort(),
        );
    });
});
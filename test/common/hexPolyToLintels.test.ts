import { expect } from "chai";
import { pointyHexLintelPiece, polyformBoardFootprintToHexLintels } from "../../src/common/hexPolyToLintels.js";

describe("hexPolyToLintels", () => {
    it("names niche straight trihex lintels", () => {
        expect(pointyHexLintelPiece(["E"])).to.equal("lintelp_E");
        expect(pointyHexLintelPiece(["E", "W"])).to.equal("lintelp_E_W");
        expect(pointyHexLintelPiece(["W"])).to.equal("lintelp_W");
    });

    it("expands a horizontal trihex footprint", () => {
        const matrix = [[1, 1, 1]];
        const cells = polyformBoardFootprintToHexLintels(matrix);
        expect(cells).to.have.length(3);
        const byX = new Map(cells.map((c) => [c.matrixX, c.lintel]));
        expect(byX.get(0)).to.equal("lintelp_E");
        expect(byX.get(1)).to.equal("lintelp_E_W");
        expect(byX.get(2)).to.equal("lintelp_W");
    });
});
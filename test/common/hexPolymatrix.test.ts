import { expect } from "chai";
import { normalizeAxialShapeKey, rotatePolymatrixHex60 } from "../../src/common/hexPolymatrix.js";
import { distinctOrients, rotatedAxialTemplate } from "../../src/games/punct/pieces.js";

describe("hexPolymatrix", () => {
    it("normalizes SC to three distinct staging orients with 180° duplicate steps", () => {
        expect(distinctOrients("SC")).to.deep.equal([0, 1, 2]);
        const k0 = normalizeAxialShapeKey(rotatedAxialTemplate("SC", 0));
        const k3 = normalizeAxialShapeKey(rotatedAxialTemplate("SC", 3));
        expect(k0).to.equal(k3);
        const k1 = normalizeAxialShapeKey(rotatedAxialTemplate("SC", 1));
        const k4 = normalizeAxialShapeKey(rotatedAxialTemplate("SC", 4));
        expect(k1).to.equal(k4);
    });

    it("T staging uses six distinct orient indices", () => {
        expect(distinctOrients("T")).to.deep.equal([0, 1, 2, 3, 4, 5]);
    });

    it("rotatePolymatrixHex60 returns to identity after six steps", () => {
        const base = rotatedAxialTemplate("AM", 0);
        const [pq, pr] = [0, 0];
        let cur = base;
        for (let i = 1; i <= 6; i++) {
            cur = rotatePolymatrixHex60(base, i, pq, pr);
            if (i === 6) {
                expect(normalizeAxialShapeKey(cur)).to.equal(normalizeAxialShapeKey(base));
            }
        }
    });
});
import { expect } from "chai";
import { isAxialPolymatrixHexConnected, countPolymatrixHexCells } from "../../src/common/hexPolymatrix.js";
import {
    discoverAxialDistinctOrients,
    distinctOrients,
    matrixForRender,
    stepOrient,
} from "../../src/games/punct/pieces.js";
import type { PieceCode } from "../../src/games/punct/types.js";

const ALL: PieceCode[] = ["T", "SC", "SE", "AM", "AL", "AR"];

describe("PÜNCT staging orientation counts", () => {
    it("T uses six staging rotations (punct on each corner hex)", () => {
        expect(distinctOrients("T")).to.deep.equal(discoverAxialDistinctOrients("T"));
        expect(distinctOrients("T")).to.deep.equal([0, 1, 2, 3, 4, 5]);
    });

    it("SC uses three staging rotations (straight line, centred punct)", () => {
        expect(distinctOrients("SC")).to.deep.equal(discoverAxialDistinctOrients("SC"));
        expect(distinctOrients("SC")).to.deep.equal([0, 1, 2]);
    });

    it("distinctOrients always matches discovery (no manual overrides)", () => {
        for (const code of ALL) {
            expect(distinctOrients(code), code).to.deep.equal(discoverAxialDistinctOrients(code));
        }
    });

    it("SE and angled trihexes: discovered orient lists", () => {
        for (const code of ["SE", "AM", "AL", "AR"] as const) {
            const discovered = discoverAxialDistinctOrients(code);
            expect(discovered.length, `${code} count`).to.be.at.least(2);
            expect(discovered.length, `${code} count`).to.be.at.most(6);
            expect(distinctOrients(code)).to.deep.equal(discovered);
        }
    });

    for (const code of ALL) {
        describe(`${code} staging display`, () => {
            for (const orient of distinctOrients(code)) {
                it(`orient ${orient} is an axial-connected trihex`, () => {
                    const m = matrixForRender(code, orient, 1);
                    expect(countPolymatrixHexCells(m)).to.equal(3);
                    expect(isAxialPolymatrixHexConnected(m)).to.equal(true);
                });
            }
        });
    }

    it("stepOrient wraps within distinct list", () => {
        for (const code of ALL) {
            const list = distinctOrients(code);
            const last = list[list.length - 1]!;
            expect(stepOrient(code, last, 1)).to.equal(list[0]);
        }
    });
});
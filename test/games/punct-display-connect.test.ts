import { expect } from "chai";
import { isAxialPolymatrixHexConnected } from "../../src/common/hexPolymatrix.js";
import { distinctOrients, matrixForRender } from "../../src/games/punct/pieces.js";
import type { PieceCode } from "../../src/games/punct/types.js";

const ALL: PieceCode[] = ["T", "SC", "SE", "AM", "AL", "AR"];

describe("PÜNCT staging axial connectivity", () => {
    for (const code of ALL) {
        describe(code, () => {
            for (const o of distinctOrients(code)) {
                it(`orient ${o} is connected`, () => {
                    const m = matrixForRender(code, o, 1);
                    expect(isAxialPolymatrixHexConnected(m)).to.equal(true);
                });
            }
        });
    }
});
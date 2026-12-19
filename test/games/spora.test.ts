import { expect } from "chai";

import { SporaGame } from "../../src/games/spora.js";

describe("Spora", () => {
  it("exposes stack-height alternative display", () => {
    expect(SporaGame.gameinfo.displays?.some((d) => d.uid === "stack-height")).to.equal(true);
  });

  it("stack-height display uses flat disks with bestContrast numerals", () => {
    const g = new SporaGame();
    g.board.set("a1", [1, 3]);
    g.board.set("b2", [2, 1]);

    const defaultRep = g.render();
    expect(defaultRep.renderer).to.equal("stacking-offset");
    expect(JSON.stringify(defaultRep.pieces)).to.not.include("h3");

    const rep = g.render({ altDisplays: ["stack-height"] });
    expect(rep.renderer).to.equal(undefined);
    expect(JSON.stringify(rep.pieces)).to.include("Ah3");
    expect(JSON.stringify(rep.pieces)).to.include("Bh1");

    const layered = rep.legend!["Ah3"];
    expect(layered).to.be.an("array");
    const text = (layered as [{ text?: string }, { text?: string; scale?: number; colour?: unknown }])[1];
    expect(text.text).to.equal("3");
    expect(text.colour).to.deep.equal({
      func: "bestContrast",
      bg: g.getPlayerColour(1),
      fg: ["#000", "#fff"],
    });
  });
});
import { expect } from "chai";

import { IntermediumGame } from "../../src/games/intermedium.js";

describe("Intermedium", () => {
  it("exposes stack-height alternative display", () => {
    expect(IntermediumGame.gameinfo.displays?.some((d) => d.uid === "stack-height")).to.equal(true);
  });

  it("stack-height display uses flat disks with bestContrast numerals", () => {
    const g = new IntermediumGame();
    g.board.clear();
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
      bg: 1,
      fg: ["#000", "#fff"],
    });
  });

  it("sidebarScores counts individual discs on the board", () => {
    const g = new IntermediumGame();
    expect(g.sidebarScores()[0]!.scores).to.deep.equal([44, 44]);

    g.board.set("g2", [1, 2]);
    g.board.set("a7", [2, 1]);
    expect(g.sidebarScores()[0]!.scores).to.deep.equal([42, 41]);
  });
});
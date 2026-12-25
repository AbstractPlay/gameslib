import "mocha";
import { expect } from "chai";
import { addResource } from "../../src";
import { MorelliGame, type IMorelliState, type IMoveState } from "../../src/games/morelli.js";
import { GameRng } from "../../src/common/rng.js";
import {
  boardGeom,
  algebraic2coords,
  chebyshevFromCenter,
  outerRingCells,
  isThroneCell,
  frameCorners,
} from "../../src/games/morelli/geometry.js";
import { outerPairs, buildRandomBoard, serializeStartingPosition, boardFromStartingPosition } from "../../src/games/morelli/setup.js";
import { custodialVictims, applyDefections } from "../../src/games/morelli/capture.js";
import {
  cellsFromFrameId,
  completedFrameIds,
  cornersFromFrameId,
  frameCountOnBand,
  newlyCompletedFrameIds,
} from "../../src/games/morelli/frame.js";
import { isLegalSlide } from "../../src/games/morelli/move.js";
import { formatMove, parseMove } from "../../src/games/morelli/notation.js";
import { piecesPerPlayer, maxChebyshev } from "../../src/games/morelli/types.js";
import { assertChatLogParity } from "../fixtures/chat/helpers";
import type { playerid } from "../../src/games/morelli/types.js";

type BoardCell = [string, playerid];

function morelliFrom(opts: {
  board: BoardCell[];
  currplayer?: playerid;
  throne?: playerid;
  size?: number;
  variants?: string[];
  gameover?: boolean;
  winner?: playerid[];
}): MorelliGame {
  const size = opts.size ?? 13;
  const variants = opts.variants ?? (size === 13 ? [] : [`size-${size}`]);
  const moveState: IMoveState = {
    _version: MorelliGame.gameinfo.version,
    _results: [],
    _timestamp: new Date(),
    currplayer: opts.currplayer ?? 1,
    board: new Map(opts.board),
    throne: opts.throne,
  };
  const state: IMorelliState = {
    game: "morelli",
    numplayers: 2,
    variants,
    gameover: opts.gameover ?? false,
    winner: opts.winner ?? [],
    stack: [moveState],
  };
  return new MorelliGame(state);
}

describe("Morelli geometry", () => {
  it("outer ring has 4(n-1) cells per board size", () => {
    for (const size of [7, 9, 11, 13]) {
      const geom = boardGeom(size);
      expect(outerRingCells(geom).length).to.equal(4 * (size - 1));
      expect(outerPairs(geom).length).to.equal(piecesPerPlayer(size));
    }
  });

  it("opposite pairs are bijections on the outer ring", () => {
    const geom = boardGeom(13);
    const seen = new Set<string>();
    for (const [a, b] of outerPairs(geom)) {
      expect(seen.has(a)).to.equal(false);
      expect(seen.has(b)).to.equal(false);
      seen.add(a);
      seen.add(b);
      const [ax, ay] = algebraic2coords(a, geom.size);
      const [bx, by] = algebraic2coords(b, geom.size);
      expect(ax + bx).to.equal(geom.size - 1);
      expect(ay + by).to.equal(geom.size - 1);
    }
    expect(seen.size).to.equal(outerRingCells(geom).length);
  });
});

describe("Morelli setup", () => {
  it("places the correct stone count on the outer band", () => {
    for (const size of [7, 9, 11, 13]) {
      const board = buildRandomBoard(size, new GameRng(`morelli-setup-${size}`));
      expect(board.size).to.equal(piecesPerPlayer(size) * 2);
      const geom = boardGeom(size);
      const outer = maxChebyshev(size);
      for (const cell of board.keys()) {
        const [x, y] = algebraic2coords(cell, size);
        expect(chebyshevFromCenter(x, y, geom)).to.equal(outer);
      }
      boardFromStartingPosition(serializeStartingPosition(board), size);
    }
  });

  it("getStartingPosition is stable for a seeded layout", () => {
    const enc = serializeStartingPosition(buildRandomBoard(13, new GameRng("morelli-stable")));
    expect(enc).to.equal(serializeStartingPosition(buildRandomBoard(13, new GameRng("morelli-stable"))));
    const state: IMorelliState = {
      game: "morelli",
      numplayers: 2,
      variants: [],
      gameover: false,
      winner: [],
      stack: [
        {
          _version: MorelliGame.gameinfo.version,
          _results: [],
          _timestamp: new Date(),
          currplayer: 1,
          board: boardFromStartingPosition(enc, 13),
        },
      ],
    };
    expect(new MorelliGame(state).getStartingPosition()).to.equal(enc);
  });
});

describe("Morelli movement", () => {
  it("requires inward queen slides and forbids landing on the throne", () => {
    const geom = boardGeom(7);
    const throne = geom.throne;
    const board = new Map<string, playerid>([
      ["a1", 1],
      ["g1", 2],
    ]);
    expect(isLegalSlide("a1", "c3", board, 1, undefined, 7)).to.equal(true);
    expect(isLegalSlide("a1", "a1", board, 1, undefined, 7)).to.equal(false);
    expect(isLegalSlide("a1", throne, board, 1, undefined, 7)).to.equal(false);
    board.set("b2", 2);
    expect(isLegalSlide("a1", "c3", board, 1, undefined, 7)).to.equal(false);
  });

  it("may cross an empty throne but not an occupied one", () => {
    const geom = boardGeom(7);
    const throne = geom.throne;
    const board = new Map<string, playerid>([["d1", 1]]);
    expect(isLegalSlide("d1", "d6", board, 1, undefined, 7)).to.equal(true);
    expect(isLegalSlide("d1", "d6", board, 1, 1, 7)).to.equal(false);
    expect(isThroneCell(throne, geom)).to.equal(true);
  });
});

describe("Morelli custodial convert", () => {
  it("captures L–E–F sandwiches only", () => {
    const board = new Map<string, playerid>([
      ["b3", 1],
      ["b4", 2],
      ["b5", 1],
      ["c3", 1],
    ]);
    expect(custodialVictims("b3", 1, board, 13)).to.deep.equal(["b4"]);
    board.set("f4", 1);
    board.set("e4", 2);
    board.set("d4", 1);
    expect(custodialVictims("f4", 1, board, 13)).to.deep.equal(["e4"]);
  });

  it("does not ripple after defection", () => {
    const board = new Map<string, playerid>([
      ["b3", 1],
      ["b4", 2],
      ["b5", 1],
      ["c4", 2],
      ["c5", 1],
    ]);
    const victims = custodialVictims("b3", 1, board, 13);
    expect(victims).to.deep.equal(["b4"]);
    applyDefections(board, victims, 1);
    const again = custodialVictims("b3", 1, board, 13);
    expect(again).to.deep.equal([]);
  });

  it("move() records converts in lastmove and results", () => {
    const g = morelliFrom({
      size: 13,
      currplayer: 1,
      board: [
        ["d1", 1],
        ["b4", 2],
        ["b5", 1],
      ],
    });
    g.move("d1-b3");
    expect(g.board.get("b4")).to.equal(1);
    expect(g.lastmove).to.match(/^d1-b3 xb4/);
    expect(g.results.some((r) => r.type === "convert" && r.where === "b4")).to.equal(true);
  });
});

describe("Morelli frames and enthronement", () => {
  it("matches Fig 11 frame counts per band on 13×13", () => {
    expect(frameCountOnBand(1, 13)).to.equal(2);
    expect(frameCountOnBand(2, 13)).to.equal(4);
    expect(frameCountOnBand(3, 13)).to.equal(6);
    expect(frameCountOnBand(4, 13)).to.equal(8);
    expect(frameCountOnBand(5, 13)).to.equal(10);
    expect(frameCountOnBand(6, 13)).to.equal(0);
  });

  it("detects indigo I2 when the four edge cells of the band are occupied", () => {
    const i2 = cellsFromFrameId("I2", 13)!;
    expect(i2).to.deep.equal(["f7", "g8", "h7", "g6"]);
    const before = new Map<string, playerid>([
      ["g6", 2],
      ["g8", 2],
      ["h7", 2],
      ["d5", 2],
    ]);
    const after = new Map(before);
    after.delete("d5");
    after.set("f7", 2);
    expect(newlyCompletedFrameIds(before, after, 2, 13)).to.deep.equal(["I2"]);
  });

  it("emits set I2 and claim on d5-f7 when indigo edge frame completes", () => {
    const g = morelliFrom({
      currplayer: 2,
      board: [
        ["d5", 2],
        ["g6", 2],
        ["g8", 2],
        ["h7", 2],
        ["d4", 2],
        ["d6", 2],
        ["f8", 2],
        ["i8", 2],
        ["a1", 1],
        ["m13", 2],
      ],
    });
    g.move("d5-f7");
    const set = g.results.find((r) => r.type === "set");
    expect(set).to.not.equal(undefined);
    expect((set as { where?: string }).where).to.equal("I2");
    expect(g.results.some((r) => r.type === "claim")).to.equal(true);
    expect(g.throne).to.equal(2);
    const line = g.render().annotations?.find((a) => a.type === "line") as
      | { type: "line"; targets: unknown[]; anchors?: boolean }
      | undefined;
    expect(line).to.not.equal(undefined);
    expect(line?.anchors).to.equal(false);
    const cells = (line as { targets: Array<{ row: number; col: number }> }).targets.map((t) =>
      g.coords2algebraic(t.col, t.row),
    );
    expect(cells.slice(0, 4)).to.deep.equal(["f7", "g8", "h7", "g6"]);
  });

  it("detects newly completed axis-aligned frames", () => {
    const geom = boardGeom(7);
    const corners = frameCorners(1, geom);
    expect(corners).to.not.equal(undefined);
    const [c0, c1, c2, c3] = corners!;
    const before = new Map<string, playerid>([
      [c0, 1],
      [c1, 1],
      [c2, 1],
    ]);
    const after = new Map(before);
    after.set(c3, 1);
    const ids = newlyCompletedFrameIds(before, after, 1, 7);
    expect(ids).to.deep.equal(["I1"]);
    expect(cornersFromFrameId(ids[0]!, 7)).to.deep.equal(corners);
    expect(completedFrameIds(after, 1, 7)).to.include(ids[0]);
  });

  it("emits set and claim when a move completes a frame", () => {
    const geom = boardGeom(7);
    const corners = frameCorners(1, geom)!;
    const missing = corners[3]!;
    const g = morelliFrom({
      size: 7,
      currplayer: 1,
      board: [
        [corners[0], 1],
        [corners[1], 1],
        [corners[2], 1],
        ["a1", 1],
      ],
    });
    expect(completedFrameIds(g.board, 1, 7).length).to.equal(0);
    expect(isLegalSlide("a1", missing, g.board, 1, undefined, 7)).to.equal(true);
    g.move(`a1-${missing}`);
    expect(g.results.some((r) => r.type === "set")).to.equal(true);
    expect(g.results.some((r) => r.type === "claim")).to.equal(true);
    expect(g.throne).to.equal(1);
  });

  it("omits claim when the mover is already on the throne", () => {
    const geom = boardGeom(7);
    const corners = frameCorners(1, geom)!;
    const missing = corners[3]!;
    const g = morelliFrom({
      size: 7,
      throne: 1,
      currplayer: 1,
      board: [
        [corners[0], 1],
        [corners[1], 1],
        [corners[2], 1],
        ["a1", 1],
      ],
    });
    g.move(`a1-${missing}`);
    expect(g.results.some((r) => r.type === "set")).to.equal(true);
    expect(g.results.some((r) => r.type === "claim")).to.equal(false);
  });
});

describe("Morelli handleClick", () => {
  it("completes a partial from- move when clicking a destination", () => {
    const g = morelliFrom({
      currplayer: 2,
      board: [
        ["d5", 2],
        ["d6", 2],
        ["d4", 2],
        ["g8", 2],
      ],
    });
    const [cx, cy] = g.algebraic2coords("f7");
    const click = g.handleClick("d5-", cy, cx);
    expect(click.valid).to.equal(true);
    expect(click.complete).to.equal(1);
    expect(click.move).to.equal("d5-f7");
  });
});

describe("Morelli validateMove and notation", () => {
  it("exposes partial from- selection with complete 0", () => {
    const g = morelliFrom({
      board: [
        ["a1", 1],
        ["m13", 2],
      ],
    });
    const v = g.validateMove("a1-");
    expect(v.valid).to.equal(true);
    expect(v.complete).to.equal(0);
    const rep = g.render();
    expect(rep.annotations?.some((a) => a.type === "dots")).to.equal(true);
  });

  it("parseMove and formatMove round-trip", () => {
    const s = formatMove("d1", "b3", { converts: ["b4"], enthroned: true, terminal: false });
    const p = parseMove(s);
    expect(p).to.deep.equal({
      from: "d1",
      to: "b3",
      converts: ["b4"],
      enthroned: true,
      terminal: false,
    });
  });
});

describe("Morelli chat log", () => {
  before(async () => {
    await addResource("en");
  });

  it("structured chat matches legacy chatLog", () => {
    const g = morelliFrom({
      board: [
        ["d1", 1],
        ["b4", 2],
        ["b5", 1],
      ],
      currplayer: 1,
    });
    g.move("d1-b3");
    assertChatLogParity(g, ["Black", "White"]);
  });
});
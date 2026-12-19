import {
  GameBase,
  IAPGameState,
  IClickResult,
  IIndividualState,
  IRenderOpts,
  IValidationResult,
  type ChatLogCollectContext,
  type ChatLogLine,
} from "./_base.js";
import type { APGamesInformation } from "../schemas/gameinfo.js";
import type {
  AnnotationBasic,
  APRenderRep,
  Colourfuncs,
  MarkerFlood,
  RowCol,
} from "@abstractplay/renderer/build/schemas/schema";
import type { APMoveResult } from "../schemas/moveresults.js";
import { reviver, UserFacingError } from "../common/index.js";
import i18next from "i18next";
import {
  boardSizeFromVariants,
  MORELLI_P1,
  MORELLI_P2,
  BAND_RGB,
  bandColour,
  type playerid,
} from "./morelli/types.js";
import { boardGeom, chebyshevFromCenter, isThroneCell } from "./morelli/geometry.js";
import { buildRandomBoard, serializeStartingPosition } from "./morelli/setup.js";
import { allLegalMoves, hasAnyLegalMove, isLegalSlide, legalDestinationsFrom } from "./morelli/move.js";
import { applyDefections, custodialVictims } from "./morelli/capture.js";
import { cornersFromFrameId, newlyCompletedFrameIds } from "./morelli/frame.js";
import { formatMove, parseMove, parsePlayMove } from "./morelli/notation.js";

export const gameApgamesEn = {
  validation: {
    INITIAL_INSTRUCTIONS: "Click one of your pieces, then click a highlighted square to move it.",
    NOT_YOUR_PIECE: "{{where}} is not one of your pieces.",
    NO_DESTINATIONS: "That piece has no legal move.",
    INVALID_DESTINATION: "You cannot move there.",
  },
  variants: {
    "#board": { name: "13×13 board" },
    "size-11": { name: "11×11 board", group: "board" },
    "size-9": { name: "9×9 board", group: "board" },
    "size-7": { name: "7×7 board", group: "board" },
  },
};

export const gameApresultsEn = {
  CONVERT: {
    default_one: "{{player}} converted the piece at {{where}}.",
    default_other: "{{player}} converted pieces at {{where}}.",
  },
  SET: {
    default_one: "{{player}} completed frame {{frames}}.",
    default_other: "{{player}} completed frames {{frames}}.",
  },
  CLAIM: {
    default: "{{player}} claimed the throne.",
  },
  EOG: {
    no_moves: "The game has ended because the player to move has no legal move.",
    draw: "The game is a draw; the throne was never claimed.",
  },
};

interface IMoveState extends IIndividualState {
  currplayer: playerid;
  board: Map<string, playerid>;
  throne?: playerid;
  lastmove?: string;
}

export interface IMorelliState extends IAPGameState {
  winner: playerid[];
  stack: Array<IMoveState>;
}

export class MorelliGame extends GameBase {
  public static readonly gameinfo: APGamesInformation = {
    name: "Morelli",
    uid: "morelli",
    playercounts: [2],
    version: "20261219",
    dateAdded: "2026-12-19",
    description:
      "Morelli is a game of custodial conversion on a rainbow square board. Slide pieces inward toward the throne, flip sandwiched enemies, complete a frame to enthrone your king, and win if your king occupies the throne when the opponent has no legal move.",
    notes:
      "Richard Moxham's Morelli (named for a character in Cortázar's _Hopscotch_) is played on concentric colour bands. Setup places equal armies randomly on the outer band with diametric colour pairing.\n\nRules source: Richard Moxham, revised rules (2015).",
    urls: ["https://boardgamegeek.com/boardgame/103830/morelli"],
    bggid: "103830",
    people: [
      {
        type: "designer",
        name: "Richard Moxham",
        urls: ["https://boardgamegeek.com/boardgamedesigner/50724/richard-moxham"],
        apid: "50724",
      },
      {
        type: "coder",
        name: "Aaron Dalton (Perlkönig)",
        urls: [],
        apid: "124dd3ce-b309-4d14-9c8e-856e56241dfe",
      },
    ],
    variants: [
      { uid: "#board" },
      { uid: "size-11", group: "board" },
      { uid: "size-9", group: "board" },
      { uid: "size-7", group: "board" },
    ],
    categories: [
      "goal>immobilize",
      "mechanic>move",
      "mechanic>convert",
      "mechanic>random>setup",
      "board>shape>rect",
      "board>connect>rect",
      "components>simple>1per",
    ],
    flags: ["experimental", "custom-colours", "random-start"],
    customizations: [
      { num: 1, default: MORELLI_P1, explanation: "Player 1 piece fill (black)", player: 1 },
      { num: 2, default: MORELLI_P2, explanation: "Player 2 piece fill (white)", player: 2 },
      { num: 3, default: BAND_RGB[0], explanation: "Violet band (throne)" },
      { num: 4, default: BAND_RGB[1], explanation: "Indigo band" },
      { num: 5, default: BAND_RGB[2], explanation: "Blue band" },
      { num: 6, default: BAND_RGB[3], explanation: "Green band" },
      { num: 7, default: BAND_RGB[4], explanation: "Yellow band" },
      { num: 8, default: BAND_RGB[5], explanation: "Orange band" },
      { num: 9, default: BAND_RGB[6], explanation: "Red band (outermost on 13×13)" },
    ],
  };

  public numplayers = 2;
  public currplayer: playerid = 1;
  public board!: Map<string, playerid>;
  public throne?: playerid;
  public gameover = false;
  public winner: playerid[] = [];
  public variants: string[] = [];
  public stack!: Array<IMoveState>;
  public results: Array<APMoveResult> = [];
  public boardSize = 13;
  private moveHighlights: string[] = [];

  constructor(state?: IMorelliState | string, variants?: string[]) {
    super();
    if (state === undefined) {
      if (variants !== undefined) {
        this.variants = [...variants];
      }
      this.boardSize = boardSizeFromVariants(this.variants);
      const board = buildRandomBoard(this.boardSize);
      const fresh: IMoveState = {
        _version: MorelliGame.gameinfo.version,
        _results: [],
        _timestamp: new Date(),
        currplayer: 1,
        board,
      };
      this.stack = [fresh];
    } else {
      if (typeof state === "string") {
        state = JSON.parse(state, reviver) as IMorelliState;
      }
      if (state.game !== MorelliGame.gameinfo.uid) {
        throw new Error(`The Morelli engine cannot process a game of '${state.game}'.`);
      }
      this.gameover = state.gameover;
      this.winner = [...state.winner];
      this.variants = [...state.variants];
      this.stack = [...state.stack];
    }
    this.load();
  }

  public load(idx = -1): MorelliGame {
    if (idx < 0) {
      idx += this.stack.length;
    }
    const s = this.stack[idx];
    if (s === undefined) {
      throw new Error("Could not load the requested state from the stack.");
    }
    this.currplayer = s.currplayer;
    this.board = new Map(s.board);
    this.throne = s.throne;
    this.lastmove = s.lastmove;
    this.results = [...s._results];
    this.boardSize = boardSizeFromVariants(this.variants);
    this.moveHighlights = [];
    return this;
  }

  public getStartingPosition(): string {
    return serializeStartingPosition(this.stack[0]!.board);
  }

  public coords2algebraic(x: number, y: number): string {
    return GameBase.coords2algebraic(x, y, this.boardSize);
  }

  public algebraic2coords(cell: string): [number, number] {
    return GameBase.algebraic2coords(cell, this.boardSize);
  }

  private clearMoveHighlights(): void {
    this.moveHighlights = [];
  }

  private syncHighlights(m: string): void {
    this.clearMoveHighlights();
    const fromOnly = /^([a-z]+\d+)-$/i.exec(m.replace(/\s/g, ""));
    if (fromOnly === null) {
      return;
    }
    const from = fromOnly[1]!.toLowerCase();
    if (this.board.get(from) !== this.currplayer) {
      return;
    }
    this.moveHighlights = legalDestinationsFrom(from, this.board, this.currplayer, this.throne, this.boardSize);
  }

  public moves(player?: playerid): string[] {
    if (this.gameover) {
      return [];
    }
    const p = player ?? this.currplayer;
    return allLegalMoves(this.board, p, this.throne, this.boardSize).map((mv) => `${mv.from}-${mv.to}`);
  }

  public getPlayerColour(p: playerid): Colourfuncs {
    return p === 1
      ? { func: "custom", default: MORELLI_P1, palette: 1 }
      : { func: "custom", default: MORELLI_P2, palette: 2 };
  }

  public randomMove(): string {
    const list = this.moves();
    if (list.length === 0) {
      return "";
    }
    return list[Math.floor(Math.random() * list.length)]!;
  }

  public handleClick(move: string, row: number, col: number): IClickResult {
    try {
      const cell = this.coords2algebraic(col, row);
      let newmove = move.toLowerCase().replace(/\s+/g, "");
      if (newmove.length === 0) {
        if (this.board.get(cell) === this.currplayer) {
          newmove = `${cell}-`;
        }
      } else if (newmove.endsWith("-")) {
        if (this.board.get(cell) === this.currplayer) {
          newmove = `${cell}-`;
        } else {
          const from = newmove.slice(0, -1);
          newmove = `${from}-${cell}`;
        }
      } else {
        const parsed = parsePlayMove(newmove);
        if (parsed !== undefined) {
          newmove = `${parsed.from}-${cell}`;
        }
      }
      const result = this.validateMove(newmove) as IClickResult;
      result.move = result.valid ? newmove : move;
      return result;
    } catch (e) {
      return {
        move,
        valid: false,
        message: i18next.t("apgames:validation._general.GENERIC", {
          move,
          row,
          col,
          emessage: (e as Error).message,
        }),
      };
    }
  }

  public validateMove(m: string): IValidationResult {
    const result: IValidationResult = {
      valid: false,
      message: i18next.t("apgames:validation._general.DEFAULT_HANDLER"),
    };
    if (this.gameover) {
      result.message = i18next.t("apgames:validation._general.MOVES_GAMEOVER");
      return result;
    }
    m = m.toLowerCase().replace(/\s+/g, "");
    if (m.length === 0) {
      this.clearMoveHighlights();
      result.valid = true;
      result.complete = -1;
      result.canrender = true;
      result.message = i18next.t("apgames:validation.morelli.INITIAL_INSTRUCTIONS");
      return result;
    }

    const fromOnly = /^([a-z]+\d+)-$/.exec(m);
    if (fromOnly !== null) {
      const from = fromOnly[1]!;
      if (this.board.get(from) !== this.currplayer) {
        this.clearMoveHighlights();
        result.message = i18next.t("apgames:validation.morelli.NOT_YOUR_PIECE", { where: from });
        return result;
      }
      const dests = legalDestinationsFrom(from, this.board, this.currplayer, this.throne, this.boardSize);
      if (dests.length === 0) {
        this.clearMoveHighlights();
        result.message = i18next.t("apgames:validation.morelli.NO_DESTINATIONS");
        return result;
      }
      result.valid = true;
      result.complete = 0;
      result.canrender = true;
      result.message = i18next.t("apgames:validation.morelli.INITIAL_INSTRUCTIONS");
      this.syncHighlights(m);
      return result;
    }

    const play = parsePlayMove(m);
    if (play === undefined) {
      this.clearMoveHighlights();
      result.message = i18next.t("apgames:validation._general.INVALID_MOVE", { move: m });
      return result;
    }
    const { from, to } = play;
    if (this.board.get(from) !== this.currplayer) {
      this.clearMoveHighlights();
      result.message = i18next.t("apgames:validation.morelli.NOT_YOUR_PIECE", { where: from });
      return result;
    }
    if (!isLegalSlide(from, to, this.board, this.currplayer, this.throne, this.boardSize)) {
      this.clearMoveHighlights();
      result.message = i18next.t("apgames:validation.morelli.INVALID_DESTINATION");
      return result;
    }
    result.valid = true;
    result.complete = 1;
    result.message = i18next.t("apgames:validation._general.VALID_MOVE");
    this.clearMoveHighlights();
    return result;
  }

  private applyPlay(from: string, to: string): void {
    const player = this.currplayer;
    const beforeTurn = new Map(this.board);
    this.results.push({ type: "move", who: player, from, to });
    this.board.delete(from);
    this.board.set(to, player);
    const victims = custodialVictims(to, player, this.board, this.boardSize);
    applyDefections(this.board, victims, player);
    for (const cell of victims) {
      this.results.push({
        type: "convert",
        what: player === 1 ? "2" : "1",
        into: player.toString(),
        where: cell,
      });
    }
    const frameIds = newlyCompletedFrameIds(beforeTurn, this.board, player, this.boardSize);
    if (frameIds.length > 0) {
      this.results.push({ type: "set", where: frameIds.join(",") });
    }
    const needEnthrone = frameIds.length > 0 && this.throne !== player;
    if (needEnthrone) {
      this.throne = player;
      this.results.push({ type: "claim" });
    }
    const terminal = !hasAnyLegalMove(this.board, player === 1 ? 2 : 1, this.throne, this.boardSize);
    this.lastmove = formatMove(from, to, {
      converts: victims,
      enthroned: needEnthrone,
      terminal,
    });
    this.currplayer = player === 1 ? 2 : 1;
    if (terminal) {
      this.finishByImmobilization();
    }
  }

  private finishByImmobilization(): void {
    this.gameover = true;
    if (this.throne === 1 || this.throne === 2) {
      this.winner = [this.throne];
      this.results.push({ type: "eog", reason: "no_moves" });
    } else {
      this.winner = [];
      this.results.push({ type: "eog", reason: "draw" });
    }
    this.results.push({ type: "winners", players: [...this.winner] });
  }

  public move(m: string, { trusted = false, partial = false } = {}): MorelliGame {
    if (this.gameover) {
      throw new UserFacingError("MOVES_GAMEOVER", i18next.t("apgames:validation._general.MOVES_GAMEOVER"));
    }
    m = m.toLowerCase().replace(/\s+/g, "");
    if (!trusted) {
      const v = this.validateMove(m);
      if (!v.valid) {
        throw new UserFacingError("VALIDATION_GENERAL", v.message);
      }
      if (partial && m.endsWith("-")) {
        this.syncHighlights(m);
        return this;
      }
      if (!partial && m.endsWith("-")) {
        if (v.complete === 0) {
          this.syncHighlights(m);
          return this;
        }
        throw new UserFacingError("VALIDATION_GENERAL", v.message);
      }
      if (!partial && v.complete !== 1) {
        throw new UserFacingError("VALIDATION_GENERAL", v.message);
      }
    }

    if (partial || m.endsWith("-")) {
      this.syncHighlights(m);
      return this;
    }

    this.results = [];
    let from: string;
    let to: string;
    if (trusted) {
      const full = parseMove(m.replace(/\s+/g, " "));
      if (full === undefined) {
        const basic = parsePlayMove(m)!;
        from = basic.from;
        to = basic.to;
      } else {
        from = full.from;
        to = full.to;
      }
    } else {
      ({ from, to } = parsePlayMove(m)!);
    }
    this.applyPlay(from, to);
    this.saveState();
    return this;
  }

  protected moveState(): IMoveState {
    return {
      _version: MorelliGame.gameinfo.version,
      _results: [...this.results],
      _timestamp: new Date(),
      currplayer: this.currplayer,
      board: new Map(this.board),
      throne: this.throne,
      lastmove: this.lastmove,
    };
  }

  public state(): IMorelliState {
    return {
      game: MorelliGame.gameinfo.uid,
      numplayers: this.numplayers,
      variants: [...this.variants],
      gameover: this.gameover,
      winner: [...this.winner],
      stack: [...this.stack],
    };
  }

  public render(opts: IRenderOpts = {}): APRenderRep {
    void opts;
    const geom = boardGeom(this.boardSize);
    const markers: MarkerFlood[] = [];
    const floods = new Map<number, RowCol[]>();
    for (let y = 0; y < this.boardSize; y++) {
      for (let x = 0; x < this.boardSize; x++) {
        const d = chebyshevFromCenter(x, y, geom);
        const pts = floods.get(d) ?? [];
        pts.push({ row: y, col: x });
        floods.set(d, pts);
      }
    }
    for (const [d, points] of floods.entries()) {
      if (points.length === 0) {
        continue;
      }
      markers.push({
        type: "flood",
        points: points as [RowCol, ...RowCol[]],
        colour: bandColour(d),
        opacity: 1,
        belowGrid: true,
      });
    }

    let pstr = "";
    for (let row = 0; row < this.boardSize; row++) {
      if (pstr.length > 0) {
        pstr += "\n";
      }
      const cells: string[] = [];
      for (let col = 0; col < this.boardSize; col++) {
        const cell = this.coords2algebraic(col, row);
        if (isThroneCell(cell, geom) && this.throne !== undefined) {
          cells.push(this.throne === 1 ? "K" : "L");
        } else if (this.board.has(cell)) {
          cells.push(this.board.get(cell) === 1 ? "A" : "B");
        } else {
          cells.push("-");
        }
      }
      pstr += cells.join(",");
    }
    const emptyRow = new RegExp(`-{${this.boardSize}}`, "g");
    pstr = pstr.replace(emptyRow, "_");

    const rep: APRenderRep = {
      board: {
        style: "squares",
        width: this.boardSize,
        height: this.boardSize,
        markers,
      },
      legend: {
        A: { name: "piece", colour: this.getPlayerColour(1) },
        B: { name: "piece", colour: this.getPlayerColour(2) },
        K: { name: "chess-king-solid-millenia", colour: this.getPlayerColour(1) },
        L: { name: "chess-king-solid-millenia", colour: this.getPlayerColour(2) },
      },
      pieces: pstr,
    };

    const ann: AnnotationBasic[] = [];
    if (this.moveHighlights.length > 0) {
      ann.push({
        type: "dots",
        targets: this.moveHighlights.map((c) => {
          const [x, y] = this.algebraic2coords(c);
          return { row: y, col: x };
        }) as [RowCol, ...RowCol[]],
      });
    }
    for (const r of this.results) {
      if (r.type === "move" && r.from && r.to) {
        const [fx, fy] = this.algebraic2coords(r.from);
        const [tx, ty] = this.algebraic2coords(r.to);
        ann.push({
          type: "move",
          targets: [
            { row: fy, col: fx },
            { row: ty, col: tx },
          ],
        });
      } else if (r.type === "convert" && r.where) {
        const [x, y] = this.algebraic2coords(r.where);
        ann.push({ type: "exit", targets: [{ row: y, col: x }] });
      } else if (r.type === "set" && r.where) {
        const ids = r.where.split(",").map((s) => s.trim()).filter((s) => s.length > 0);
        const corners = ids[0] !== undefined ? cornersFromFrameId(ids[0], this.boardSize) : undefined;
        if (corners !== undefined) {
          const targets = corners.map((c) => {
            const [x, y] = this.algebraic2coords(c);
            return { row: y, col: x };
          });
          const [c0, c1, c2, c3] = targets;
          if (c0 && c1 && c2 && c3) {
            ann.push({
              type: "line",
              targets: [c0, c1, c2, c3, c0],
              dashed: [10],
              strokeWidth: 0.1,
              arrow: false,
              anchors: false,
              colour: (this.results.find((x) => x.type === "move") as { who?: number } | undefined)?.who ?? 1,
            });
          }
        }
      } else if (r.type === "claim" && this.throne !== undefined) {
        const [x, y] = this.algebraic2coords(geom.throne);
        ann.push({ type: "enter", targets: [{ row: y, col: x }] });
      }
    }
    if (ann.length > 0) {
      rep.annotations = ann;
    }
    return rep;
  }

  public collectChatLogLine(lines: ChatLogLine[], r: APMoveResult, ctx: ChatLogCollectContext): boolean {
    switch (r.type) {
      case "move":
        this.pushSeatChatLine(lines, r.who ?? ctx.defaultSeat, "apresults:_general.MOVE.nowhat", {
          from: r.from!,
          to: r.to!,
        });
        return true;
      case "convert":
        this.pushSeatChatLine(lines, ctx.defaultSeat, "apresults:morelli.CONVERT.default", {
          where: r.where!,
          count: 1,
        });
        return true;
      case "set": {
        const frames = (r.where ?? "").split(",").join(", ");
        const n = (r.where ?? "").split(",").filter((s) => s.trim().length > 0).length;
        this.pushSeatChatLine(
          lines,
          ctx.defaultSeat,
          n === 1 ? "apresults:morelli.SET.default_one" : "apresults:morelli.SET.default_other",
          { frames, count: n },
        );
        return true;
      }
      case "claim":
        this.pushSeatChatLine(lines, ctx.defaultSeat, "apresults:morelli.CLAIM.default", {});
        return true;
      case "eog":
        if (r.reason === "draw") {
          this.pushNeutralChatLine(lines, "apresults:morelli.EOG.draw", {});
        } else {
          this.pushNeutralChatLine(lines, "apresults:morelli.EOG.no_moves", {});
        }
        return true;
      default:
        return super.collectChatLogLine(lines, r, ctx);
    }
  }

  protected eogChatLineOverride(
    r: Extract<APMoveResult, { type: "eog" }>,
    _ctx: ChatLogCollectContext, // eslint-disable-line @typescript-eslint/no-unused-vars -- GameBase signature
  ): ChatLogLine | undefined {
    return {
      actor: { kind: "none" },
      textKey: r.reason === "draw" ? "apresults:morelli.EOG.draw" : "apresults:morelli.EOG.no_moves",
    };
  }

  public clone(): MorelliGame {
    return new MorelliGame(this.state());
  }
}
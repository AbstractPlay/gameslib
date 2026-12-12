import { PunctGame } from "../../../src/games/punct.js";
import type { PlacedPiece, StackDot } from "../../../src/games/punct/types.js";

/** Load a deterministic board + column snapshot into a basic-rules PÜNCT game. */
export function punctFromColumns(
    onBoard: PlacedPiece[],
    columns: Array<[string, StackDot[]]>,
    currplayer: 1 | 2 = 1,
): PunctGame {
    const game = new PunctGame(undefined, ["basic"]);
    const state = game.stack[game.stack.length - 1]!;
    state.onBoard = onBoard.map((p) => ({ ...p }));
    state.columns = columns.map(([cell, col]) => [cell, col.map((d) => ({ ...d }))]);
    state.currplayer = currplayer;
    state.firstPlaced = true;
    state.stashes = [[], []];
    game.load();
    return game;
}
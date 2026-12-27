import { PallanguliGame, type IPallanguliState, type playerid } from "../../src/games/pallanguli.js";

export function pallanguliFrom(
    board: number[][],
    opts: {
        currplayer?: playerid;
        scores?: [number, number];
        rubbish?: [number, number];
        pliesSinceCapture?: number;
        variants?: string[];
        gameover?: boolean;
        winner?: playerid[];
    } = {},
): PallanguliGame {
    const state: IPallanguliState = {
        game: "pallanguli",
        numplayers: 2,
        variants: opts.variants ?? [],
        gameover: opts.gameover ?? false,
        winner: opts.winner ?? [],
        stack: [
            {
                _version: PallanguliGame.gameinfo.version,
                _results: [],
                _timestamp: new Date(),
                currplayer: opts.currplayer ?? 1,
                board: board.map((r) => [...r]),
                scores: opts.scores ?? [0, 0],
                ...(opts.rubbish !== undefined ? { rubbish: opts.rubbish } : {}),
                ...(opts.pliesSinceCapture !== undefined ? { pliesSinceCapture: opts.pliesSinceCapture } : {}),
            },
        ],
    };
    return new PallanguliGame(state);
}
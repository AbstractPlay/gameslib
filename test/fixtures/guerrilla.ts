import { GuerrillaGame, type IGuerrillaState, type playerid } from "../../src/games/guerrilla.js";
import { midgameDenseSecurityTurn } from "./guerrilla-midgame-security.js";

export function guerrillaFromBoard(opts: {
    board: [string, playerid][];
    currplayer?: playerid;
    insurgents?: number;
    variants?: string[];
    rolesSwapped?: boolean;
    g1insurgentScore?: number;
}): GuerrillaGame {
    const state: IGuerrillaState = {
        game: "guerrilla",
        numplayers: 2,
        variants: opts.variants ?? ["match"],
        gameover: false,
        winner: [],
        stack: [{
            _version: GuerrillaGame.gameinfo.version,
            _results: [],
            _timestamp: new Date(),
            currplayer: opts.currplayer ?? 1,
            board: new Map(opts.board),
            insurgents: opts.insurgents ?? 66,
            rolesSwapped: opts.rolesSwapped,
            g1insurgentScore: opts.g1insurgentScore,
        }],
    };
    return new GuerrillaGame(state);
}

export function guerrillaMidgameDenseSecurity(): GuerrillaGame {
    return guerrillaFromBoard(midgameDenseSecurityTurn);
}
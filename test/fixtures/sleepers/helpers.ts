import {
    SleepersGame,
    freshMoveState,
    type ISleepersState,
    type IMoveState,
    type playerid,
} from "../../../src/games/sleepers.js";
import { buildTypesByUid } from "../../../src/games/sleepers/pool.js";

export function emptyOpeningStack(numplayers: 2 | 3, currplayer: playerid = 1): IMoveState {
    return freshMoveState(numplayers, currplayer);
}

export type PartialMoveState = Partial<Omit<IMoveState, "currplayer">> & { currplayer?: playerid };

/** Construct a game from a single stack entry (deterministic; no constructor shuffle). */
export function gameFrom(
    partial: PartialMoveState,
    numplayers: 2 | 3 = 2,
    variants: string[] = [],
): SleepersGame {
    const base = freshMoveState(numplayers, partial.currplayer ?? 1);
    const hands = partial.hands ?? base.hands;
    const bags = partial.bags ?? base.bags;
    const merged: IMoveState = {
        ...base,
        ...partial,
        board: partial.board ?? base.board,
        hands,
        bags,
        graveyard: partial.graveyard ?? base.graveyard,
        kills: partial.kills ?? base.kills,
        eliminated: partial.eliminated ?? base.eliminated,
        typesByUid:
            partial.typesByUid ?? buildTypesByUid(numplayers, bags, hands),
    };
    const state: ISleepersState = {
        game: "sleepers",
        numplayers,
        gameover: false,
        winner: [],
        variants: [...variants],
        stack: [merged],
    };
    return new SleepersGame(state);
}

/** Alias for tests that only patch stack index 0 fields. */
export function gameFromStack0(partial: PartialMoveState, numplayers: 2 | 3 = 2): SleepersGame {
    return gameFrom(partial, numplayers);
}
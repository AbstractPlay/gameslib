import { shuffle } from "../../common/index.js";
import type { playerid } from "./agents.js";
import {
    buildSeatBagUids,
    parseAgentUid,
    TILES_PER_PLAYER,
    type AgentTypeMeta,
} from "./agents.js";

export type TypesByUid = Map<string, AgentTypeMeta>;

export function emptyTypesByUid(): TypesByUid {
    return new Map();
}

/** Register every uid currently in a seat's bag or hand. */
export function registerSeatPool(types: TypesByUid, seat: playerid, bag: string[], hand: string[]): void {
    for (const uid of [...bag, ...hand]) {
        types.set(uid, parseAgentUid(uid));
    }
}

export function buildSeatBags(numplayers: number): string[][] {
    const bags: string[][] = [];
    for (let seat = 1; seat <= numplayers; seat++) {
        bags.push(buildSeatBagUids(seat as playerid));
    }
    return bags;
}

export function buildTypesByUid(numplayers: number, bags: string[][], hands: string[][]): TypesByUid {
    const types = emptyTypesByUid();
    for (let i = 0; i < numplayers; i++) {
        registerSeatPool(types, (i + 1) as playerid, bags[i]!, hands[i]!);
    }
    return types;
}

/**
 * Shuffle this seat's bag, draw one tile to the hand.
 * @returns drawn uid, or undefined if bag empty
 */
export function drawFromBag(bags: string[][], hands: string[][], seatIndex: number): string | undefined {
    const bag = bags[seatIndex];
    const hand = hands[seatIndex];
    if (bag === undefined || hand === undefined) {
        return undefined;
    }
    if (bag.length === 0) {
        return undefined;
    }
    const shuffled = shuffle(bag);
    const uid = shuffled.pop()!;
    bags[seatIndex] = shuffled;
    hand.push(uid);
    return uid;
}

/** Opening deal: four shuffle-then-draw steps per seat (live setup only). */
export function dealOpeningHands(bags: string[][], hands: string[][]): void {
    const seats = bags.length;
    for (let seat = 0; seat < seats; seat++) {
        hands[seat] = [];
        for (let draw = 0; draw < 4; draw++) {
            drawFromBag(bags, hands, seat);
        }
    }
}

export function assertPoolSizes(bags: string[][], hands: string[][]): void {
    for (let seat = 0; seat < bags.length; seat++) {
        const total = (bags[seat]?.length ?? 0) + (hands[seat]?.length ?? 0);
        if (total !== TILES_PER_PLAYER) {
            throw new Error(`Seat ${seat + 1} pool size ${total} !== ${TILES_PER_PLAYER}`);
        }
    }
}
import { HingeGame } from "../../../src/games/hinge.js";
import type { Board } from "../../../src/games/hinge/groups.js";

/** Deterministic LCG for seeded playout. */
export function seededRand(seed: number): () => number {
    let s = seed >>> 0;
    return () => {
        s = (Math.imul(1664525, s) + 1013904223) >>> 0;
        return s / 0x100000000;
    };
}

export function playoutToPly(seed: number, variants: string[], maxPlies: number): HingeGame {
    const rand = seededRand(seed);
    const g = new HingeGame(undefined, variants);
    for (let i = 0; i < maxPlies && !g.gameover; i++) {
        const list = g.moves();
        if (list.length === 0) {
            break;
        }
        const m = list[Math.floor(rand() * list.length)]!;
        g.move(m);
    }
    return g;
}

export function countStones(board: Board): [number, number] {
    let p1 = 0;
    let p2 = 0;
    for (const o of board.values()) {
        if (o === 1) {
            p1++;
        } else {
            p2++;
        }
    }
    return [p1, p2];
}
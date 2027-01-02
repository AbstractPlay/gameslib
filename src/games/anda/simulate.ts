import type { HexTriGraph } from "../../common/graphs/hextri.js";
import {
    countGroupsHex,
    countGroupsSquare,
    groupRepFromCells,
    placedHexGroupContains,
    placedSquareGroupContains,
    smotheredHexCells,
    smotheredSquareCells,
} from "./smother.js";
import type { playerid } from "./layout.js";

export type SimulateResult = {
    board: Map<string, playerid>;
    prison: [number, number];
    captured: string[];
    illegal?: string;
    placedCell?: string;
    lastSmotheredAllVictim?: playerid;
    enemyRepsCaptured?: string[];
};

export type SquareSimKind = "anatla" | "territorial";

function reducePrison(prison: [number, number]): void {
    const min = Math.min(prison[0], prison[1]);
    prison[0] -= min;
    prison[1] -= min;
}

/** Illegal when every friendly smothered stone was placed this turn (all modes). */
function suicideIfOnlyPlacementsSmothered(
    smotheredSelf: string[],
    placements: string[],
    board: Map<string, playerid>,
    prison: [number, number],
): SimulateResult | undefined {
    if (smotheredSelf.length === 0) {
        return undefined;
    }
    const placed = new Set(placements);
    if (smotheredSelf.every(c => placed.has(c))) {
        return { board, prison, captured: [], illegal: "suicide" };
    }
    return undefined;
}

function removeCells(board: Map<string, playerid>, cells: string[]): void {
    for (const c of cells) {
        board.delete(c);
    }
}

function captureSmotheredHex(
    board: Map<string, playerid>,
    graph: HexTriGraph,
    prison: [number, number],
    victims: readonly playerid[],
): string[] {
    const captured: string[] = [];
    for (const victim of victims) {
        const dead = smotheredHexCells(board, graph, victim);
        if (dead.length > 0) {
            captured.push(...dead);
            removeCells(board, dead);
            prison[victim - 1] += dead.length;
        }
    }
    return captured;
}

/** Enemy smothers, then friendly; repeat until a full pass captures nothing. Prison is not reduced here. */
function cascadeSmothersHex(
    board: Map<string, playerid>,
    graph: HexTriGraph,
    prison: [number, number],
    player: playerid,
): string[] {
    const enemy: playerid = player === 1 ? 2 : 1;
    const captured: string[] = [];
    for (;;) {
        const enemyCap = captureSmotheredHex(board, graph, prison, [enemy]);
        const selfCap = captureSmotheredHex(board, graph, prison, [player]);
        if (enemyCap.length === 0 && selfCap.length === 0) {
            break;
        }
        captured.push(...enemyCap, ...selfCap);
    }
    return captured;
}

export function applySmothersAnda(
    board: Map<string, playerid>,
    graph: HexTriGraph,
    prison: [number, number],
): string[] {
    const captured: string[] = [];
    for (;;) {
        const p2 = captureSmotheredHex(board, graph, prison, [2]);
        const p1 = captureSmotheredHex(board, graph, prison, [1]);
        if (p2.length === 0 && p1.length === 0) {
            break;
        }
        captured.push(...p2, ...p1);
    }
    return captured;
}

function captureSmotheredSquare(
    board: Map<string, playerid>,
    size: number,
    orthBreathOnly: boolean,
    prison: [number, number],
    victims: readonly playerid[],
): string[] {
    const captured: string[] = [];
    for (const victim of victims) {
        const dead = smotheredSquareCells(board, size, victim, orthBreathOnly);
        if (dead.length > 0) {
            captured.push(...dead);
            removeCells(board, dead);
            prison[victim - 1] += dead.length;
        }
    }
    return captured;
}

function cascadeSmothersSquare(
    board: Map<string, playerid>,
    size: number,
    orthBreathOnly: boolean,
    prison: [number, number],
    player: playerid,
): string[] {
    const enemy: playerid = player === 1 ? 2 : 1;
    const captured: string[] = [];
    for (;;) {
        const enemyCap = captureSmotheredSquare(board, size, orthBreathOnly, prison, [enemy]);
        const selfCap = captureSmotheredSquare(board, size, orthBreathOnly, prison, [player]);
        if (enemyCap.length === 0 && selfCap.length === 0) {
            break;
        }
        captured.push(...enemyCap, ...selfCap);
    }
    return captured;
}

export function applySmothersSquare(
    board: Map<string, playerid>,
    size: number,
    orthBreathOnly: boolean,
    prison: [number, number],
): string[] {
    const captured: string[] = [];
    for (;;) {
        const p2 = captureSmotheredSquare(board, size, orthBreathOnly, prison, [2]);
        const p1 = captureSmotheredSquare(board, size, orthBreathOnly, prison, [1]);
        if (p2.length === 0 && p1.length === 0) {
            break;
        }
        captured.push(...p2, ...p1);
    }
    return captured;
}

export type SimulateOpts = {
    boardKind: "hex" | "square";
    squareKind?: SquareSimKind;
    /** Orthogonal-only liberty regions on square boards (Anatla + Eneda; false for Anadil). */
    orthBreathOnly: boolean;
    graph?: HexTriGraph;
    squareSize?: number;
    player: playerid;
    placements: string[];
    prison: [number, number];
    board: Map<string, playerid>;
    blockedEnemyReps: string[];
};

export function simulatePlacementTurn(opts: SimulateOpts): SimulateResult {
    const board = new Map(opts.board);
    const prison: [number, number] = [...opts.prison];
    const enemy: playerid = opts.player === 1 ? 2 : 1;
    const territorial = opts.boardKind === "square" && opts.squareKind === "territorial";
    const groupsBeforeSelf =
        opts.boardKind === "hex"
            ? countGroupsHex(opts.board, opts.graph!, opts.player)
            : countGroupsSquare(opts.board, opts.squareSize!, opts.player);

    for (const cell of opts.placements) {
        if (board.has(cell)) {
            return { board: opts.board, prison: opts.prison, captured: [], illegal: "occupied" };
        }
    }

    for (const cell of opts.placements) {
        board.set(cell, opts.player);
    }
    const placedCell = opts.placements[opts.placements.length - 1]!;

    let captured: string[] = [];
    if (opts.boardKind === "hex") {
        captured = cascadeSmothersHex(board, opts.graph!, prison, opts.player);

        const suicide = suicideIfOnlyPlacementsSmothered(
            smotheredHexCells(board, opts.graph!, opts.player),
            opts.placements,
            opts.board,
            opts.prison,
        );
        if (suicide !== undefined) {
            return suicide;
        }

        reducePrison(prison);
    } else {
        const breathOrthOnly = opts.orthBreathOnly;
        captured = cascadeSmothersSquare(board, opts.squareSize!, breathOrthOnly, prison, opts.player);

        const suicide = suicideIfOnlyPlacementsSmothered(
            smotheredSquareCells(board, opts.squareSize!, opts.player, breathOrthOnly),
            opts.placements,
            opts.board,
            opts.prison,
        );
        if (suicide !== undefined) {
            return suicide;
        }

        reducePrison(prison);

        if (territorial) {
            const groupsAfterSelf = countGroupsSquare(board, opts.squareSize!, opts.player);
            const boardChanged =
                captured.length > 0 ||
                board.size !== opts.board.size ||
                [...board.entries()].some(([c, o]) => opts.board.get(c) !== o);
            if (groupsAfterSelf > groupsBeforeSelf && !boardChanged) {
                return { board: opts.board, prison: opts.prison, captured: [], illegal: "newgroup" };
            }

            if (opts.blockedEnemyReps.length > 0) {
                const placedGrp = placedSquareGroupContains(board, opts.squareSize!, opts.player, placedCell);
                if (placedGrp) {
                    for (const c of captured) {
                        if (opts.board.get(c) !== enemy) {
                            continue;
                        }
                        const eg = placedSquareGroupContains(opts.board, opts.squareSize!, enemy, c);
                        const rep = eg ? groupRepFromCells(eg) : c;
                        if (opts.blockedEnemyReps.includes(rep)) {
                            return { board: opts.board, prison: opts.prison, captured: [], illegal: "blockedsmother" };
                        }
                    }
                }
            }
        }
    }

    const enemyGroupsBefore =
        opts.boardKind === "hex"
            ? countGroupsHex(opts.board, opts.graph!, enemy)
            : countGroupsSquare(opts.board, opts.squareSize!, enemy);
    const enemyGroupsAfter =
        opts.boardKind === "hex"
            ? countGroupsHex(board, opts.graph!, enemy)
            : countGroupsSquare(board, opts.squareSize!, enemy);

    const enemyRepsCaptured: string[] = [];
    for (const c of captured) {
        if (opts.board.get(c) === enemy) {
            if (opts.boardKind === "hex") {
                const g = placedHexGroupContains(opts.board, opts.graph!, enemy, c);
                if (g) {
                    enemyRepsCaptured.push(groupRepFromCells(g));
                }
            } else {
                const g = placedSquareGroupContains(opts.board, opts.squareSize!, enemy, c);
                if (g) {
                    enemyRepsCaptured.push(groupRepFromCells(g));
                }
            }
        }
    }

    let lastSmotheredAllVictim: playerid | undefined;
    if (enemyGroupsBefore > 0 && enemyGroupsAfter === 0) {
        lastSmotheredAllVictim = enemy;
    }

    return {
        board,
        prison,
        captured,
        placedCell,
        lastSmotheredAllVictim,
        enemyRepsCaptured: [...new Set(enemyRepsCaptured)],
    };
}
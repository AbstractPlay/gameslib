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
import { isHexBoard, type playerid, type RulesMode } from "./layout.js";

export type SimulateResult = {
    board: Map<string, playerid>;
    prison: [number, number];
    captured: string[];
    illegal?: string;
    placedCell?: string;
    lastSmotheredAllVictim?: playerid;
    enemyRepsCaptured?: string[];
};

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

export function applySmothersAnda(
    board: Map<string, playerid>,
    graph: HexTriGraph,
    prison: [number, number],
): string[] {
    return captureSmotheredHex(board, graph, prison, [2, 1]);
}

function captureSmotheredSquare(
    board: Map<string, playerid>,
    size: number,
    eneda: boolean,
    prison: [number, number],
    victims: readonly playerid[],
): string[] {
    const captured: string[] = [];
    for (const victim of victims) {
        const dead = smotheredSquareCells(board, size, victim, eneda);
        if (dead.length > 0) {
            captured.push(...dead);
            removeCells(board, dead);
            prison[victim - 1] += dead.length;
        }
    }
    return captured;
}

export function applySmothersSquare(
    board: Map<string, playerid>,
    size: number,
    eneda: boolean,
    prison: [number, number],
): string[] {
    return captureSmotheredSquare(board, size, eneda, prison, [2, 1]);
}

export type SimulateOpts = {
    mode: RulesMode;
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
    const groupsBeforeSelf = isHexBoard(opts.mode)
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
    if (isHexBoard(opts.mode)) {
        captured = captureSmotheredHex(board, opts.graph!, prison, [enemy]);
        reducePrison(prison);

        const suicide = suicideIfOnlyPlacementsSmothered(
            smotheredHexCells(board, opts.graph!, opts.player),
            opts.placements,
            opts.board,
            opts.prison,
        );
        if (suicide !== undefined) {
            return suicide;
        }

        captured.push(...captureSmotheredHex(board, opts.graph!, prison, [opts.player]));
        reducePrison(prison);
    } else {
        const eneda = opts.mode === "eneda";
        captured = captureSmotheredSquare(board, opts.squareSize!, eneda, prison, [enemy]);
        reducePrison(prison);

        const suicide = suicideIfOnlyPlacementsSmothered(
            smotheredSquareCells(board, opts.squareSize!, opts.player, eneda),
            opts.placements,
            opts.board,
            opts.prison,
        );
        if (suicide !== undefined) {
            return suicide;
        }

        captured.push(...captureSmotheredSquare(board, opts.squareSize!, eneda, prison, [opts.player]));
        reducePrison(prison);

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

    const enemyGroupsBefore = isHexBoard(opts.mode)
        ? countGroupsHex(opts.board, opts.graph!, enemy)
        : countGroupsSquare(opts.board, opts.squareSize!, enemy);
    const enemyGroupsAfter = isHexBoard(opts.mode)
        ? countGroupsHex(board, opts.graph!, enemy)
        : countGroupsSquare(board, opts.squareSize!, enemy);

    const enemyRepsCaptured: string[] = [];
    for (const c of captured) {
        if (opts.board.get(c) === enemy) {
            if (isHexBoard(opts.mode)) {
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
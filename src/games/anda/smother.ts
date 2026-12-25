import { connectedComponents } from "graphology-components";
import type { HexTriGraph } from "../../common/graphs/hextri.js";
import type { playerid } from "./layout.js";
import { squareAlgebraic2coords, squareCoords2algebraic } from "./layout.js";

type Board = Map<string, playerid>;

function orthNeighboursSquare(cell: string, size: number): string[] {
    const [x, y] = squareAlgebraic2coords(cell, size);
    const out: string[] = [];
    if (x > 0) {
        out.push(squareCoords2algebraic(x - 1, y, size));
    }
    if (x + 1 < size) {
        out.push(squareCoords2algebraic(x + 1, y, size));
    }
    if (y > 0) {
        out.push(squareCoords2algebraic(x, y - 1, size));
    }
    if (y + 1 < size) {
        out.push(squareCoords2algebraic(x, y + 1, size));
    }
    return out;
}

function diagNeighboursSquare(cell: string, size: number): string[] {
    const [x, y] = squareAlgebraic2coords(cell, size);
    const out: string[] = [];
    for (const [dx, dy] of [
        [-1, -1],
        [-1, 1],
        [1, -1],
        [1, 1],
    ] as const) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && nx < size && ny >= 0 && ny < size) {
            out.push(squareCoords2algebraic(nx, ny, size));
        }
    }
    return out;
}

function stoneGroupsHex(board: Board, graph: HexTriGraph, player: playerid): string[][] {
    const owned = new Set([...board.entries()].filter(([, o]) => o === player).map(([c]) => c));
    const g = graph.graph.copy();
    for (const node of [...g.nodes()]) {
        if (!owned.has(node)) {
            g.dropNode(node);
        }
    }
    return connectedComponents(g);
}

function breathsOfHexGroup(board: Board, graph: HexTriGraph, group: string[]): Set<string>[] {
    const touched = new Set<string>();
    for (const stone of group) {
        for (const n of graph.neighbours(stone)) {
            if (!board.has(n)) {
                touched.add(n);
            }
        }
    }
    const seen = new Set<string>();
    const breaths: Set<string>[] = [];
    for (const start of touched) {
        if (seen.has(start) || board.has(start)) {
            continue;
        }
        const breath = new Set<string>();
        const q = [start];
        while (q.length > 0) {
            const c = q.pop()!;
            if (seen.has(c) || board.has(c)) {
                continue;
            }
            seen.add(c);
            breath.add(c);
            for (const n of graph.neighbours(c)) {
                if (!board.has(n) && !seen.has(n)) {
                    q.push(n);
                }
            }
        }
        if (breath.size > 0) {
            breaths.push(breath);
        }
    }
    return breaths;
}

function enemyGroupsAdjacentToBreathHex(
    board: Board,
    graph: HexTriGraph,
    breath: Set<string>,
    victim: playerid,
): Set<string> {
    const enemy = victim === 1 ? 2 : 1;
    const enemyStones = new Set([...board.entries()].filter(([, o]) => o === enemy).map(([c]) => c));
    const enemyComps = stoneGroupsHex(board, graph, enemy);
    const rep = new Map<string, string>();
    for (const comp of enemyComps) {
        const r = [...comp].sort()[0]!;
        for (const c of comp) {
            rep.set(c, r);
        }
    }
    const adjacentReps = new Set<string>();
    for (const empty of breath) {
        for (const n of graph.neighbours(empty)) {
            if (enemyStones.has(n)) {
                adjacentReps.add(rep.get(n)!);
            }
        }
    }
    return adjacentReps;
}

export function isHexGroupSmothered(board: Board, graph: HexTriGraph, group: string[], victim: playerid): boolean {
    const breaths = breathsOfHexGroup(board, graph, group);
    if (breaths.length === 0) {
        return true;
    }
    for (const breath of breaths) {
        const adj = enemyGroupsAdjacentToBreathHex(board, graph, breath, victim);
        if (adj.size !== 1) {
            return false;
        }
    }
    return true;
}

export function smotheredHexCells(board: Board, graph: HexTriGraph, victim: playerid): string[] {
    const dead: string[] = [];
    for (const group of stoneGroupsHex(board, graph, victim)) {
        if (isHexGroupSmothered(board, graph, group, victim)) {
            dead.push(...group);
        }
    }
    return dead;
}

export function smotheredHexGroups(board: Board, graph: HexTriGraph, victim: playerid): string[][] {
    return stoneGroupsHex(board, graph, victim).filter(g => isHexGroupSmothered(board, graph, g, victim));
}

function stoneGroupsSquare(board: Board, size: number, player: playerid): string[][] {
    const owned = new Set([...board.entries()].filter(([, o]) => o === player).map(([c]) => c));
    const seen = new Set<string>();
    const groups: string[][] = [];
    for (const start of owned) {
        if (seen.has(start)) {
            continue;
        }
        const comp: string[] = [];
        const q = [start];
        while (q.length > 0) {
            const c = q.pop()!;
            if (seen.has(c) || board.get(c) !== player) {
                continue;
            }
            seen.add(c);
            comp.push(c);
            for (const n of orthNeighboursSquare(c, size)) {
                if (!seen.has(n) && board.get(n) === player) {
                    q.push(n);
                }
            }
        }
        groups.push(comp);
    }
    return groups;
}

function groupRep(group: string[]): string {
    let min = group[0]!;
    for (let i = 1; i < group.length; i++) {
        const c = group[i]!;
        if (c < min) {
            min = c;
        }
    }
    return min;
}

export function groupRepFromCells(group: string[]): string {
    return groupRep(group);
}

function squareSupergroups(
    board: Board,
    size: number,
    _player: playerid,
    precomputedGroups: string[][] | undefined = undefined,
): string[][] {
    const groups = precomputedGroups ?? stoneGroupsSquare(board, size, _player);
    const repOf = new Map<string, string>();
    for (const g of groups) {
        const r = groupRep(g);
        repOf.set(r, r);
    }
    const cellToRep = new Map<string, string>();
    for (const g of groups) {
        const r = groupRep(g);
        for (const c of g) {
            cellToRep.set(c, r);
        }
    }
    const adj = new Map<string, Set<string>>();
    for (const g of groups) {
        const r = groupRep(g);
        if (!adj.has(r)) {
            adj.set(r, new Set());
        }
        for (const stone of g) {
            for (const n of diagNeighboursSquare(stone, size)) {
                const or = cellToRep.get(n);
                if (or !== undefined && or !== r) {
                    adj.get(r)!.add(or);
                    if (!adj.has(or)) {
                        adj.set(or, new Set());
                    }
                    adj.get(or)!.add(r);
                }
            }
        }
    }
    const seen = new Set<string>();
    const supers: string[][] = [];
    for (const g of groups) {
        const r = groupRep(g);
        if (seen.has(r)) {
            continue;
        }
        const comp: string[] = [];
        const q = [r];
        while (q.length > 0) {
            const id = q.pop()!;
            if (seen.has(id)) {
                continue;
            }
            seen.add(id);
            comp.push(id);
            for (const n of adj.get(id) ?? []) {
                if (!seen.has(n)) {
                    q.push(n);
                }
            }
        }
        supers.push(comp);
    }
    return supers;
}

function cellsInSupergroup(board: Board, size: number, player: playerid, supergroupIds: string[]): Set<string> {
    const idSet = new Set(supergroupIds);
    const out = new Set<string>();
    for (const g of stoneGroupsSquare(board, size, player)) {
        const r = groupRep(g);
        if (idSet.has(r)) {
            for (const c of g) {
                out.add(c);
            }
        }
    }
    return out;
}

function emptyNeighboursSquare(
    cell: string,
    size: number,
    allowDiag: boolean,
): string[] {
    const orth = orthNeighboursSquare(cell, size);
    if (!allowDiag) {
        return orth;
    }
    const diag = diagNeighboursSquare(cell, size);
    return [...new Set([...orth, ...diag])];
}

function breathsOfSquareSupergroup(
    board: Board,
    size: number,
    superStoneCells: Set<string>,
    allowDiagBreath: boolean,
): Set<string>[] {
    const touched = new Set<string>();
    for (const stone of superStoneCells) {
        for (const n of emptyNeighboursSquare(stone, size, allowDiagBreath)) {
            if (!board.has(n)) {
                touched.add(n);
            }
        }
    }
    const seen = new Set<string>();
    const breaths: Set<string>[] = [];
    for (const start of touched) {
        if (seen.has(start) || board.has(start)) {
            continue;
        }
        const breath = new Set<string>();
        const q = [start];
        while (q.length > 0) {
            const c = q.pop()!;
            if (seen.has(c) || board.has(c)) {
                continue;
            }
            seen.add(c);
            breath.add(c);
            for (const n of emptyNeighboursSquare(c, size, allowDiagBreath)) {
                if (!board.has(n) && !seen.has(n)) {
                    q.push(n);
                }
            }
        }
        if (breath.size > 0) {
            breaths.push(breath);
        }
    }
    return breaths;
}

function enemySuperIdOfStoneMap(
    enemyGroups: string[][],
    enemySupers: string[][],
): Map<string, string> {
    const repToSuperId = new Map<string, string>();
    for (const sg of enemySupers) {
        const superId = [...sg].sort().join("|");
        for (const rep of sg) {
            repToSuperId.set(rep, superId);
        }
    }
    const superIdOfStone = new Map<string, string>();
    for (const g of enemyGroups) {
        const superId = repToSuperId.get(groupRep(g));
        if (superId === undefined) {
            continue;
        }
        for (const c of g) {
            superIdOfStone.set(c, superId);
        }
    }
    return superIdOfStone;
}

function enemySupergroupsReachableFromBreath(
    board: Board,
    size: number,
    breath: Set<string>,
    victim: playerid,
    pathOrthOnly: boolean,
    allowDiagBreath: boolean,
    enemySuperIdOfStone: Map<string, string>,
): Set<string> {
    const enemy = victim === 1 ? 2 : 1;
    const reachable = new Set<string>();
    const seen = new Set<string>(breath);
    const q = [...breath];
    for (let qi = 0; qi < q.length; qi++) {
        const c = q[qi]!;
        const checkAdj = (neigh: string[]) => {
            for (const n of neigh) {
                if (board.get(n) === enemy) {
                    const sid = enemySuperIdOfStone.get(n);
                    if (sid !== undefined) {
                        reachable.add(sid);
                    }
                }
            }
        };
        checkAdj(orthNeighboursSquare(c, size));
        if (!pathOrthOnly) {
            checkAdj(diagNeighboursSquare(c, size));
        }
        const walk = pathOrthOnly
            ? orthNeighboursSquare(c, size)
            : emptyNeighboursSquare(c, size, allowDiagBreath);
        for (const n of walk) {
            if (!board.has(n) && !seen.has(n)) {
                seen.add(n);
                q.push(n);
            }
        }
    }
    return reachable;
}

function isSquareGroupSmothered(
    board: Board,
    size: number,
    group: string[],
    victim: playerid,
    eneda: boolean,
    victimSupers: string[][],
    enemySuperIdOfStone: Map<string, string>,
): boolean {
    const r = groupRep(group);
    let superIds: string[] | undefined;
    for (const sg of victimSupers) {
        if (sg.includes(r)) {
            superIds = sg;
            break;
        }
    }
    if (superIds === undefined) {
        return false;
    }
    const superCells = cellsInSupergroup(board, size, victim, superIds);
    const allowDiagBreath = !eneda;
    const breaths = breathsOfSquareSupergroup(board, size, superCells, allowDiagBreath);
    if (breaths.length === 0) {
        return true;
    }
    let requiredEnemy: string | undefined;
    for (const breath of breaths) {
        const reach = enemySupergroupsReachableFromBreath(
            board,
            size,
            breath,
            victim,
            eneda,
            allowDiagBreath,
            enemySuperIdOfStone,
        );
        if (reach.size !== 1) {
            return false;
        }
        const only = [...reach][0]!;
        if (requiredEnemy === undefined) {
            requiredEnemy = only;
        } else if (requiredEnemy !== only) {
            return false;
        }
    }
    return true;
}

export function smotheredSquareCells(board: Board, size: number, victim: playerid, eneda: boolean): string[] {
    const groups = stoneGroupsSquare(board, size, victim);
    if (groups.length === 0) {
        return [];
    }
    const enemy: playerid = victim === 1 ? 2 : 1;
    const victimSupers = squareSupergroups(board, size, victim, groups);
    const enemyGroups = stoneGroupsSquare(board, size, enemy);
    const enemySupers = squareSupergroups(board, size, enemy, enemyGroups);
    const enemySuperIdOfStone = enemySuperIdOfStoneMap(enemyGroups, enemySupers);
    const dead: string[] = [];
    for (const group of groups) {
        if (isSquareGroupSmothered(board, size, group, victim, eneda, victimSupers, enemySuperIdOfStone)) {
            dead.push(...group);
        }
    }
    return dead;
}

export function countGroupsHex(board: Board, graph: HexTriGraph, player: playerid): number {
    return stoneGroupsHex(board, graph, player).length;
}

export function countGroupsSquare(board: Board, size: number, player: playerid): number {
    return stoneGroupsSquare(board, size, player).length;
}

export function hexGraphDistance(graph: HexTriGraph, a: string, b: string): number {
    const path = graph.path(a, b);
    if (path === null) {
        return Infinity;
    }
    return path.length - 1;
}

export function placedHexGroupContains(board: Board, graph: HexTriGraph, player: playerid, cell: string): string[] | undefined {
    for (const g of stoneGroupsHex(board, graph, player)) {
        if (g.includes(cell)) {
            return g;
        }
    }
    return undefined;
}

export function placedSquareGroupContains(board: Board, size: number, player: playerid, cell: string): string[] | undefined {
    for (const g of stoneGroupsSquare(board, size, player)) {
        if (g.includes(cell)) {
            return g;
        }
    }
    return undefined;
}
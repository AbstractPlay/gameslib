import { columnDisplayHeight } from "./cellHeight.js";
import type { PunctGraph } from "./graph.js";
import { pieceDots } from "./pieces.js";
import type { PlacedPiece, StackDot, playerid } from "./types.js";
import type { StackPlacementPlan } from "./moveLegality.js";

export type CellColumn = StackDot[];

export class StackModel {
    public readonly columns: Map<string, CellColumn> = new Map();
    public readonly pieces: Map<string, PlacedPiece> = new Map();

    public clear(): void {
        this.columns.clear();
        this.pieces.clear();
    }

    /** Deep copy with one piece removed (preserves stack heights for move validation). */
    public cloneWithoutPiece(pieceId: string): StackModel {
        const m = new StackModel();
        for (const p of this.pieces.values()) {
            if (p.id !== pieceId) {
                m.pieces.set(p.id, { ...p });
            }
        }
        for (const [cell, col] of this.columns) {
            const next = col.filter((d) => d.pieceId !== pieceId).map((d) => ({ ...d }));
            if (next.length > 0) {
                m.columns.set(cell, next);
            }
        }
        return m;
    }

    public loadPieces(graph: PunctGraph, list: PlacedPiece[]): void {
        this.clear();
        for (const p of list) {
            this.pieces.set(p.id, p);
            this.addPieceDots(graph, p, undefined);
        }
    }

    private addPieceDots(
        graph: PunctGraph,
        p: PlacedPiece,
        plan: StackPlacementPlan | undefined,
    ): void {
        const dots = pieceDots(graph, p.code, p.orient, p.punct);
        const level = plan?.level ?? 0;
        const gap = plan?.bridgeGapCell;
        for (const d of dots) {
            const entry: StackDot = { pieceId: p.id, owner: p.owner, level };
            if (d.role === "punct") {
                entry.punct = true;
            }
            if (gap === d.cell) {
                entry.bridgeGap = true;
            }
            this.pushDot(d.cell, entry);
        }
    }

    private pushDot(cell: string, dot: StackDot): void {
        const col = this.columns.get(cell) ?? [];
        col.push(dot);
        this.columns.set(cell, col);
    }

    public topDot(cell: string): StackDot | undefined {
        const col = this.columns.get(cell);
        if (col === undefined || col.length === 0) {
            return undefined;
        }
        return col[col.length - 1];
    }

    /** Dots stored on this hex (not isometric height — use {@link displayHeight}). */
    public columnDotCount(cell: string): number {
        return this.columns.get(cell)?.length ?? 0;
    }

    /** Isometric stack depth on this hex (spacers + lintels), matching render JSON. */
    public displayHeight(cell: string): number {
        return columnDisplayHeight(this.columns.get(cell) ?? []);
    }

    /** Tallest column on the board (isometric stack depth); drives scroll bar range. */
    public maxDisplayHeight(): number {
        let max = 0;
        for (const col of this.columns.values()) {
            max = Math.max(max, columnDisplayHeight(col));
        }
        return max;
    }

    /** Pinned when any hex of the piece has another dot above it in that column. */
    public isPinned(pieceId: string): boolean {
        for (const col of this.columns.values()) {
            for (let i = 0; i < col.length - 1; i++) {
                if (col[i]!.pieceId === pieceId) {
                    return true;
                }
            }
        }
        return false;
    }

    public surfaceFree(cells: string[]): boolean {
        for (const c of cells) {
            if (this.columnDotCount(c) > 0) {
                return false;
            }
        }
        return true;
    }

    public removePiece(pieceId: string): void {
        for (const [cell, col] of this.columns) {
            const next = col.filter((d) => d.pieceId !== pieceId);
            if (next.length === 0) {
                this.columns.delete(cell);
            } else {
                this.columns.set(cell, next);
            }
        }
        this.pieces.delete(pieceId);
    }

    public placeOnSurface(graph: PunctGraph, p: PlacedPiece): void {
        this.pieces.set(p.id, p);
        const plan: StackPlacementPlan = { level: 0, stacked: false };
        this.commitDots(graph, p, plan);
    }

    public applyStackedPiece(graph: PunctGraph, p: PlacedPiece, plan: StackPlacementPlan): void {
        this.pieces.set(p.id, p);
        this.commitDots(graph, p, plan);
    }

    private commitDots(graph: PunctGraph, p: PlacedPiece, plan: StackPlacementPlan): void {
        const dots = pieceDots(graph, p.code, p.orient, p.punct);
        for (const d of dots) {
            const entry: StackDot = { pieceId: p.id, owner: p.owner, level: plan.level };
            if (d.role === "punct") {
                entry.punct = true;
            }
            if (plan.bridgeGapCell === d.cell) {
                entry.bridgeGap = true;
            }
            this.pushDot(d.cell, entry);
        }
    }

    public visibleDots(maxLevel?: number): Map<string, StackDot> {
        const out = new Map<string, StackDot>();
        for (const [cell, col] of this.columns) {
            let idx = col.length - 1;
            if (maxLevel !== undefined) {
                while (idx >= 0 && col[idx]!.level > maxLevel) {
                    idx--;
                }
            }
            if (idx >= 0) {
                out.set(cell, col[idx]!);
            }
        }
        return out;
    }

    public countVisibleInZone(zone: Set<string>, owner: playerid): number {
        let n = 0;
        for (const cell of zone) {
            const top = this.topDot(cell);
            if (top !== undefined && top.owner === owner) {
                n++;
            }
        }
        return n;
    }

    /** Dots of a piece in column order (for tests). */
    public dotsOfPiece(pieceId: string): StackDot[] {
        const out: StackDot[] = [];
        for (const col of this.columns.values()) {
            for (const d of col) {
                if (d.pieceId === pieceId) {
                    out.push(d);
                }
            }
        }
        return out;
    }
}
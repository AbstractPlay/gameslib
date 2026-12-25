/**
 * Hinge move-enumeration benchmark (not CI).
 *
 *   npx tsx scripts/bench-hinge.ts
 *   npx tsx scripts/bench-hinge.ts --iterations=30
 */
/* eslint-disable no-console */
import { performance } from "node:perf_hooks";
import { HingeGame } from "../src/games/hinge.js";
import { countStones, playoutToPly } from "../test/fixtures/hinge/bench.js";

function parseIterations(): number {
    const arg = process.argv.find((a) => a.startsWith("--iterations="));
    if (arg === undefined) {
        return 20;
    }
    const n = parseInt(arg.split("=")[1]!, 10);
    if (!Number.isFinite(n) || n < 1) {
        throw new Error(`Invalid --iterations value in ${arg}`);
    }
    return n;
}

function bench(label: string, iterations: number, fn: () => void): void {
    for (let i = 0; i < Math.min(3, iterations); i++) {
        fn();
    }
    const start = performance.now();
    for (let i = 0; i < iterations; i++) {
        fn();
    }
    const elapsed = performance.now() - start;
    const perOp = elapsed / iterations;
    console.log(`${label.padEnd(48)} ${perOp.toFixed(3)} ms/op  (${iterations} iter)`);
}

function sampleLine(g: HingeGame, label: string): void {
    const list = g.moves();
    const [s1, s2] = countStones(g.board);
    console.log(`  ${label}: moves=${list.length} stones P1=${s1} P2=${s2}`);
}

function main(): void {
    const iterations = parseIterations();
    const variants = ["hex-10"];
    console.log(`Hinge moves() benchmark (hex-10, iterations=${iterations})\n`);

    const opening = new HingeGame(undefined, variants);
    const mid = playoutToPly(42, variants, 24);
    const dense = playoutToPly(7, variants, 55);

    sampleLine(opening, "opening");
    sampleLine(mid, "mid (seed 42, 24 plies)");
    sampleLine(dense, "dense (seed 7, 55 plies)");
    console.log("");

    bench("moves() opening", iterations, () => {
        new HingeGame(undefined, variants).moves();
    });

    const midBench = playoutToPly(42, variants, 40);
    bench("moves() midgame fixture", iterations, () => {
        midBench.moves();
    });

    const denseBench = playoutToPly(99, variants, 120);
    bench("moves() dense fixture", iterations, () => {
        denseBench.moves();
    });
}

main();
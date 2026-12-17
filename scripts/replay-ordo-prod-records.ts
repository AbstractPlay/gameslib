/**
 * Replay published Classic Ordo records from records.abstractplay.com and verify each
 * stored move with validateMove (post validation-first legality).
 *
 *   npx tsx scripts/replay-ordo-prod-records.ts
 *   npx tsx scripts/replay-ordo-prod-records.ts --min-moves 25
 *   npx tsx scripts/replay-ordo-prod-records.ts --all
 */
/* eslint-disable no-console */
import type { APGameRecord } from "@abstractplay/recranks";
import { OrdoGame } from "../src/games/ordo.js";
import { parseSiteGameId } from "../test/fixtures/turnModel/siteGameId.js";

const RECORDS_BASE = "https://records.abstractplay.com";
const META_UID = "ordo";

function slotMoveText(slot: APGameRecord["moves"][number][number]): string | undefined {
    if (slot === null) {
        return undefined;
    }
    if (typeof slot === "string") {
        return slot;
    }
    return slot.move;
}

function classifyRecord(rec: APGameRecord): "normal" | "other" {
    for (const round of rec.moves) {
        for (const slot of round) {
            const move = slotMoveText(slot);
            if (move === "timeout" || move === "resign" || move === "abandoned") {
                return "other";
            }
        }
    }
    return rec.moves.length > 0 ? "normal" : "other";
}

function isClassicOrdo(variants: string[]): boolean {
    return !variants.includes("ordox");
}

function extractMoves(rec: APGameRecord): string[] {
    const out: string[] = [];
    for (const round of rec.moves) {
        for (const slot of round) {
            const raw = slotMoveText(slot);
            if (raw === undefined || raw === "") {
                continue;
            }
            if (raw === "timeout" || raw === "resign" || raw === "abandoned") {
                continue;
            }
            out.push(raw.toLowerCase().replace(/\s+/g, ""));
        }
    }
    return out;
}

function replayRecord(moves: string[], variants: string[]): { ok: true } | { ok: false; ply: number; move: string; message: string } {
    let g = new OrdoGame(undefined, variants.length > 0 ? variants : undefined);
    for (let i = 0; i < moves.length; i++) {
        const raw = moves[i]!;
        const vr = g.validateMove(raw);
        if (!vr.valid || vr.complete !== 1) {
            return { ok: false, ply: i + 1, move: raw, message: vr.message };
        }
        g = g.move(raw, { trusted: true }) as OrdoGame;
    }
    return { ok: true };
}

async function main(): Promise<void> {
    const replayAll = process.argv.includes("--all");
    const minMoves = process.argv.includes("--min-moves")
        ? parseInt(process.argv[process.argv.indexOf("--min-moves") + 1]!, 10)
        : 25;

    const res = await fetch(`${RECORDS_BASE}/meta/${META_UID}.json`);
    if (!res.ok) {
        throw new Error(`Failed to fetch meta/${META_UID}.json: ${res.status}`);
    }
    const records = await res.json() as APGameRecord[];
    console.log(`Fetched ${records.length} published ${META_UID} records`);

    const classics: APGameRecord[] = [];
    for (const rec of records) {
        if (classifyRecord(rec) !== "normal") {
            continue;
        }
        const siteId = rec.header.site.gameid as string;
        let variants: string[] = [];
        try {
            variants = parseSiteGameId(siteId, META_UID).variants;
        } catch {
            continue;
        }
        if (!isClassicOrdo(variants)) {
            continue;
        }
        classics.push(rec);
    }
    classics.sort((a, b) => b.moves.length - a.moves.length);

    let failures = 0;
    let replayed = 0;

    const runOne = (rec: APGameRecord): void => {
        const moves = extractMoves(rec);
        const siteId = rec.header.site.gameid as string;
        const { id: gameid, variants } = parseSiteGameId(siteId, META_UID);
        const result = replayRecord(moves, variants);
        if (!result.ok) {
            failures++;
            console.error(`FAIL ${gameid} ply ${result.ply}: ${result.move} — ${result.message}`);
        } else {
            replayed++;
            console.log(`OK ${gameid} (${moves.length} plies)`);
        }
    };

    if (replayAll) {
        console.log(`\n--all: replaying ${classics.length} Classic records…`);
        for (const rec of classics) {
            if (extractMoves(rec).length === 0) {
                continue;
            }
            runOne(rec);
        }
    } else {
        const rec = classics.find((r) => extractMoves(r).length >= minMoves) ?? classics[0];
        if (rec === undefined) {
            console.log("No Classic Ordo records to replay.");
            return;
        }
        const moves = extractMoves(rec);
        const { id: gameid, variants } = parseSiteGameId(rec.header.site.gameid as string, META_UID);
        console.log(`\n[classic] game ${gameid} variants=[${variants.join("|")}] moves=${moves.length}`);
        runOne(rec);

        const rec2 = classics.find((r) => r !== rec && extractMoves(r).length >= minMoves);
        if (rec2 !== undefined) {
            const moves2 = extractMoves(rec2);
            const { id: gameid2 } = parseSiteGameId(rec2.header.site.gameid as string, META_UID);
            console.log(`[classic] #2 game ${gameid2} moves=${moves2.length}`);
            runOne(rec2);
        }
    }

    console.log(`\nDone: ${replayed} replays OK, ${failures} failed`);
    if (failures > 0) {
        process.exit(1);
    }
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
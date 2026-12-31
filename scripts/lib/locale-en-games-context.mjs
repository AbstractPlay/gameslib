import fs from "node:fs";
import path from "node:path";
import { SyntaxKind } from "ts-morph";
import { collectGameFiles, DEFAULT_SKIP_FILES, getLiteralProperty } from "../registry-discovery.mjs";
import { resetSharedGamesProject, sharedGamesProject } from "./apgames-extract-ts.mjs";
import { REPO_ROOT } from "./apgames-en-paths.mjs";

const GAMES_DIR = path.join(REPO_ROOT, "src", "games");

/** @type {{ project: import("ts-morph").Project, uidToPaths: Map<string, string[]> } | null} */
let cachedGamesContext = null;

/**
 * @param {import("ts-morph").SourceFile} sourceFile
 */
export function findUidForSourceFile(sourceFile) {
    for (const cls of sourceFile.getClasses()) {
        if (!cls.isExported() || !cls.getName()?.endsWith("Game")) {
            continue;
        }
        const gameinfoProp = cls.getStaticProperty("gameinfo");
        if (!gameinfoProp?.isKind(SyntaxKind.PropertyDeclaration)) {
            continue;
        }
        const init = gameinfoProp.getInitializer();
        if (!init?.isKind(SyntaxKind.ObjectLiteralExpression)) {
            continue;
        }
        return getLiteralProperty(init, "uid");
    }
    return undefined;
}

/**
 * @param {string} uid
 * @param {string[]} primaryPaths
 */
export function expandSourcePathsForUid(uid, primaryPaths) {
    const out = [...primaryPaths];
    const subDir = path.join(GAMES_DIR, uid);
    if (fs.existsSync(subDir)) {
        for (const filePath of collectGameFiles(subDir, DEFAULT_SKIP_FILES)) {
            if (!out.includes(filePath)) {
                out.push(filePath);
            }
        }
    }
    return out;
}

export function getLocaleEnGamesContext() {
    if (!cachedGamesContext) {
        const project = sharedGamesProject();
        const uidToPaths = new Map();
        for (const filePath of collectGameFiles(GAMES_DIR, DEFAULT_SKIP_FILES)) {
            const sourceFile = project.getSourceFile(filePath);
            if (!sourceFile) {
                continue;
            }
            const uid = findUidForSourceFile(sourceFile);
            if (!uid) {
                continue;
            }
            const list = uidToPaths.get(uid) ?? [];
            list.push(filePath);
            uidToPaths.set(uid, list);
        }
        cachedGamesContext = { project, uidToPaths };
    }
    return cachedGamesContext;
}

export function resetLocaleEnGamesContext() {
    cachedGamesContext = null;
    resetSharedGamesProject();
}

/** @returns {Map<string, string[]>} uid → source file paths */
export function buildUidToGameSourcePaths() {
    const { uidToPaths } = getLocaleEnGamesContext();
    const expanded = new Map();
    for (const [uid, paths] of uidToPaths) {
        expanded.set(uid, expandSourcePathsForUid(uid, paths));
    }
    return expanded;
}
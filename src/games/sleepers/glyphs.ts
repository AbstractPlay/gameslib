import type { Colourfuncs, Glyph } from "@abstractplay/renderer/build/schemas/schema";
import type { AgentType, playerid } from "./agents.js";
import { AGENT_TYPE_CODE } from "./agents.js";

export const SLEEPER_SYMBOL_OPACITY = 0.25;
export const AGENT_SYMBOL_SCALE = 1.15;
export const DISC_SCALE = 1;

const AGENT_SYMBOL_SHEET: Record<AgentType, string> = {
    scientist: "scientist",
    militia: "militia",
    saboteur: "saboteur",
    police: "police",
    ringleader: "ringleader",
    recruiter: "recruiter",
    informant: "informant",
    immigration: "immigration",
    double: "double-agent",
    diversion: "diversion",
    disguise: "master-of-disguise",
};

export type AgentGlyphMode = "active" | "sleeper" | "unknown";

export function bestContrastOnPlayer(bg: number | string | Colourfuncs): Colourfuncs {
    return { func: "bestContrast", bg, fg: ["#000000", "#ffffff"] };
}

function discGlyph(colour: number | string | Colourfuncs): Glyph {
    return { name: "piece", colour, scale: DISC_SCALE };
}

function symbolGlyph(
    type: AgentType,
    colour: number | string | Colourfuncs,
    opacity: number,
): Glyph {
    return {
        name: AGENT_SYMBOL_SHEET[type],
        colour: bestContrastOnPlayer(colour),
        scale: AGENT_SYMBOL_SCALE,
        opacity,
    };
}

/** Stable legend / pieces key for an agent tile in a given visibility mode. */
export function agentPieceKey(
    owner: playerid,
    type: AgentType | undefined,
    mode: AgentGlyphMode,
): string {
    if (mode === "unknown" || type === undefined) {
        return `u${owner}`;
    }
    const code = AGENT_TYPE_CODE[type];
    if (mode === "active") {
        return `a${owner}${code}`;
    }
    return `s${owner}${code}`;
}

export function agentGlyphMode(faceUp: boolean, typeKnown: boolean): AgentGlyphMode {
    if (!typeKnown) {
        return "unknown";
    }
    return faceUp ? "active" : "sleeper";
}

export function ensureAgentLegendEntry(
    legend: NonNullable<import("@abstractplay/renderer/build/schemas/schema").APRenderRep["legend"]>,
    owner: playerid,
    type: AgentType | undefined,
    mode: AgentGlyphMode,
    colour: number | string | Colourfuncs,
): string {
    const key = agentPieceKey(owner, type, mode);
    if (legend[key] !== undefined) {
        return key;
    }
    if (mode === "unknown" || type === undefined) {
        legend[key] = discGlyph(colour);
        return key;
    }
    const opacity = mode === "active" ? 1 : SLEEPER_SYMBOL_OPACITY;
    legend[key] = [discGlyph(colour), symbolGlyph(type, colour, opacity)];
    return key;
}

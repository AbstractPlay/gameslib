export type playerid = 1 | 2 | 3;

/** Agent types in the rulebook piece summary (30 tiles per seat). */
export type AgentType =
    | "scientist"
    | "militia"
    | "saboteur"
    | "police"
    | "ringleader"
    | "recruiter"
    | "informant"
    | "immigration"
    | "double"
    | "diversion"
    | "disguise";

/** Stable multiset counts from the nestorgames rulebook. */
export const AGENT_COUNTS: Record<AgentType, number> = {
    scientist: 8,
    militia: 5,
    saboteur: 1,
    police: 2,
    ringleader: 2,
    recruiter: 2,
    informant: 2,
    immigration: 2,
    double: 2,
    diversion: 2,
    disguise: 2,
};

export const AGENT_TYPES = Object.keys(AGENT_COUNTS) as AgentType[];

export const TILES_PER_PLAYER = AGENT_TYPES.reduce((n, t) => n + AGENT_COUNTS[t], 0);

export interface AgentTypeMeta {
    type: AgentType;
    owner: playerid;
}

/** Short codes for wire / logs (not shown to opponents on hidden placements). */
export const AGENT_TYPE_CODE: Record<AgentType, string> = {
    scientist: "sci",
    militia: "mil",
    saboteur: "sab",
    police: "pol",
    ringleader: "rin",
    recruiter: "rec",
    informant: "inf",
    immigration: "imm",
    double: "dbl",
    diversion: "div",
    disguise: "dis",
};

/** Reserve column sort order (alphabetical by display name). */
export const RESERVE_SORT_NAMES: Record<AgentType, string> = {
    scientist: "Scientist",
    militia: "Militia",
    saboteur: "Saboteur",
    police: "Police",
    ringleader: "Ringleader",
    recruiter: "Recruiter",
    informant: "Informant",
    immigration: "Immigration",
    double: "Double agent",
    diversion: "Diversion",
    disguise: "Master of Disguise",
};

export function compareAgentTypesForReserve(a: AgentType, b: AgentType): number {
    return RESERVE_SORT_NAMES[a].localeCompare(RESERVE_SORT_NAMES[b]);
}

/** Expand the per-seat multiset in deterministic type-major order (pre-shuffle). */
export function expandAgentMultiset(): AgentType[] {
    const out: AgentType[] = [];
    for (const type of AGENT_TYPES) {
        for (let i = 0; i < AGENT_COUNTS[type]; i++) {
            out.push(type);
        }
    }
    return out;
}

export function makeAgentUid(seat: playerid, type: AgentType, index: number): string {
    return `${seat}/${type}/${index}`;
}

export function parseAgentUid(uid: string): AgentTypeMeta {
    const parts = uid.split("/");
    if (parts.length !== 3) {
        throw new Error(`Invalid agent uid: ${uid}`);
    }
    const seat = Number(parts[0]);
    const type = parts[1] as AgentType;
    if (seat !== 1 && seat !== 2 && seat !== 3) {
        throw new Error(`Invalid agent uid seat: ${uid}`);
    }
    if (!AGENT_TYPES.includes(type)) {
        throw new Error(`Invalid agent uid type: ${uid}`);
    }
    return { type, owner: seat as playerid };
}

/** Build 30 uids for one seat (bag order is not trusted until shuffle-on-draw). */
export function buildSeatBagUids(seat: playerid): string[] {
    const multiset = expandAgentMultiset();
    const perTypeIndex = new Map<AgentType, number>();
    return multiset.map((type) => {
        const idx = perTypeIndex.get(type) ?? 0;
        perTypeIndex.set(type, idx + 1);
        return makeAgentUid(seat, type, idx);
    });
}
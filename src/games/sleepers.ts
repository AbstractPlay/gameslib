import {
    GameBaseSkipTurn,
    IAPGameState,
    IClickResult,
    IIndividualState,
    IValidationResult,
    chatPlayerToken,
    formatCommaSeparatedCells,
    resolveEogCatalogKey,
    type ChatLogCollectContext,
    type ChatLogLine,
    type IRenderOpts,
} from "./_base.js";
import type { APGamesInformation } from "../schemas/gameinfo.js";
import type { APRenderRep, Colourfuncs } from "@abstractplay/renderer/build/schemas/schema";
import type { APMoveResult } from "../schemas/moveresults.js";
import { cloneState, reviver, UserFacingError } from "../common/index.js";
import i18next from "i18next";
import { parseAgentUid, RESERVE_SORT_NAMES, type AgentType, type playerid } from "./sleepers/agents.js";
import { SLEEPERS_GRAPH } from "./sleepers/graph.js";
import {
    buildSeatBags,
    buildTypesByUid,
    dealOpeningHands,
    drawFromBag as poolDrawFromBag,
    type TypesByUid,
} from "./sleepers/pool.js";
import {
    applyActionSegments,
    canonicalLastmove,
    isRecruitHandSelection,
    isRecruiterHandSelection,
    normaliseMove,
    parseActions,
    plyPrefixActionCount,
    refillHandToFour,
    validateSleepersPly,
    WAKE_PREFIX,
} from "./sleepers/moves.js";
import { isOnBoard } from "./sleepers/graph.js";
import { copyPlyStateToGame, plyStateFromGame } from "./sleepers/apply.js";
import { buildSleepersRender } from "./sleepers/render.js";
import type { IScores } from "./_base.js";
import { checkGoals } from "./sleepers/goals.js";
import {
    extendSleepersClickMove,
    handIndexForPieceClick,
    preserveInProgressClickPreview,
} from "./sleepers/click.js";
import {
    captureIsHiddenInChat,
    immigrationRemoveIsHiddenInChat,
    redactMoveStateForExport,
} from "./sleepers/strip.js";
import type { PendingAbility } from "./sleepers/abilities.js";

export type { playerid } from "./sleepers/agents.js";
export { SLEEPERS_GRAPH } from "./sleepers/graph.js";

export const gameApgamesEn = {
    validation: {
        INITIAL_INSTRUCTIONS:
            "Recruit a sleeper from your hand to an empty cell, or wake up to two of your own sleepers and resolve their abilities.",
        GAMEOVER: "The game is already over.",
        NOT_IMPLEMENTED: "This move is not valid yet.",
        INACTIVE_SEAT: "That player is eliminated and cannot act.",
        RECRUIT_ONLY_PLY: "Complete recruit as a single action (wake and other steps come later).",
        INVALID_RECRUIT: "Use recruit@cell,handIndex (for example recruit@a3,0).",
        PARTIAL_RECRUIT: "Choose an empty cell to recruit your sleeper.",
        NOT_IN_HAND: "That tile is not in your hand.",
        BAD_HAND_INDEX: "Hand slot {{index}} is empty.",
        INVALID_WAKE: "Use wake@cell to activate one of your sleeper agents.",
        NOT_SLEEPER: "There is no friendly sleeper at {{where}}.",
        NOT_YOUR_SLEEPER: "{{where}} is not one of your sleepers.",
        ELIMINATED_OWNER: "That sleeper cannot be activated.",
        MIXED_RECRUIT_WAKE: "Recruit and wake cannot be combined in the same turn.",
        TOO_MANY_ACTIVATIONS: "You may activate at most two sleepers per turn.",
        DUPLICATE_WAKE: "You already activated {{where}} this turn.",
        FINISH_SECOND_WAKE: "Finish or correct the second activation before submitting.",
        OPTIONAL_SECOND_WAKE: "You may submit now or activate one more sleeper.",
        FINISH_DIVERSION:
            "Move any agent to an empty cell: use diversion@from,to (for example diversion@b2,e4).",
        INVALID_DIVERSION: "Use diversion@from,to (for example diversion@b2,e4).",
        INVALID_ACTION: "That action is not valid in this activation.",
        DIVERSION_NO_AGENT: "There is no agent at {{where}} to move.",
        DIVERSION_SAME_CELL: "Choose a different empty destination cell.",
        FINISH_INFORMANT: "Choose an agent to flip: use informant@cell to toggle face-up or face-down.",
        INVALID_INFORMANT: "Use informant@cell (for example informant@b2).",
        INFORMANT_NO_AGENT: "There is no agent at {{where}} to flip.",
        FINISH_POLICE:
            "Capture jumps are available: use police@start,land1,... along a full jump path until no more captures remain.",
        INVALID_POLICE: "Use police@start,land1,... (for example police@b2,d4).",
        POLICE_WRONG_START: "The police jump path must start at the activated cell ({{start}}).",
        POLICE_NO_PIECE: "There is no friendly police agent at {{where}} to jump.",
        FINISH_RECRUITER:
            "Recruit one sleeper from your hand to an empty cell: use recruiter@cell,handIndex.",
        INVALID_RECRUITER: "Use recruiter@cell,handIndex (for example recruiter@a3,0).",
        PARTIAL_RECRUITER: "Choose an empty cell to place the sleeper from your hand.",
        FINISH_IMMIGRATION:
            "Click up to two agents on the board to return them to their owners' hands. If you only want one return, click that agent, then click an empty cell.",
        INVALID_IMMIGRATION:
            "Click one or two agents to return, or click an agent and then an empty cell to finish with a single return.",
        IMMIGRATION_NO_AGENT: "There is no agent at {{where}} to return.",
        IMMIGRATION_DUPLICATE: "Each agent can only be returned once per immigration.",
        OPTIONAL_SECOND_IMMIGRATION:
            "Click another agent to return it, or click an empty cell to finish without a second return.",
        FINISH_DOUBLE: "Choose an agent to swap with: use double@cell to exchange position and identity.",
        INVALID_DOUBLE: "Use double@cell (for example double@b2).",
        DOUBLE_NO_AGENT: "There is no agent at {{where}} to swap with.",
        DOUBLE_SAME_CELL: "Choose a different agent to swap with.",
        FINISH_RINGLEADER:
            "Wake up to two friendly sleepers: use ringleader@cell for each sleeper you activate.",
        INVALID_RINGLEADER: "Use ringleader@cell (for example ringleader@b2).",
        OPTIONAL_SECOND_RINGLEADER:
            "You may wake one more friendly sleeper with ringleader@cell or submit now.",
        RINGLEADER_NO_SLEEPER: "There is no friendly sleeper at {{where}}.",
        RINGLEADER_DUPLICATE: "You already activated {{where}} via the ringleader.",
        RINGLEADER_SELF: "The ringleader cannot target itself.",
        RINGLEADER_TOO_MANY: "The ringleader may activate at most two friendly sleepers per turn.",
        FINISH_DISGUISE:
            "Choose an adjacent active agent with an activation ability: use disguise@cell (scientist and militia cannot be copied).",
        INVALID_DISGUISE: "Use disguise@cell (for example disguise@b2).",
        DISGUISE_NO_AGENT: "There is no agent at {{where}} to copy.",
        DISGUISE_NOT_ADJACENT: "The copied agent must be adjacent to the Master of Disguise.",
        DISGUISE_NOT_ACTIVE: "You may only copy an active agent's ability.",
        DISGUISE_PASSIVE:
            "Scientist and militia have no activation ability — choose an adjacent agent with an activatable power.",
        DISGUISE_SELF: "The Master of Disguise cannot copy itself.",
        LABEL_HAND: "{{player}} hand",
        LABEL_RESERVE: "{{player}} reserve",
        LABEL_GRAVEYARD: "Graveyard",
    },
    variants: {
        memory: {
            name: "Memory",
            description: "You do not see the types on your own face-down sleepers during play.",
        },
    },
    status: {
        SUPPLY: "Supply (hand + reserve)",
    },
    displays: {
        "hide-agent-key": {
            name: "Hide agent key",
            description: "Hide the agent icon reference beside the board.",
        },
    },
};

export const gameApresultsEn = {
    EOG: {
        morale: "{{player}} won because an opponent was eliminated by morale.",
        capture: "{{player}} won because an opponent was eliminated by capture.",
        attrition: "{{player}} won because an opponent was eliminated by attrition.",
        liberation: "{{player}} won by liberation.",
        success: "{{player}} won by success.",
        last_opponent: "{{player}} won as the last player in the game.",
    },
    RECRUIT: {
        default: "{{player}} recruited {{agent}} at {{where}}.",
    },
    RECRUIT_HIDDEN: {
        default: "{{player}} recruited a sleeper at {{where}}.",
    },
    FLIP_WAKE: {
        default: "{{player}} flips {{where}}, revealing {{agent}}.",
    },
    FLIP_DOWN: {
        default: "{{player}} flips {{where}} face down.",
    },
    MOVE_AGENT: {
        default: "{{player}} moved {{agent}} from {{from}} to {{to}}.",
    },
    CAPTURE_AGENT: {
        default: "{{agent}} was captured at {{where}}.",
    },
    CAPTURE_HIDDEN: {
        default: "A sleeper was captured at {{where}}.",
    },
    IMMIGRATION_RETURN: {
        default: "{{agent}} was returned from {{where}}.",
    },
    IMMIGRATION_RETURN_HIDDEN: {
        default: "A sleeper was returned from {{where}}.",
    },
    DESTROY_AGENTS: {
        default: "Agents were destroyed at {{where}}.",
    },
    USE: {
        default: "{{player}} used {{agent}}.",
    },
    SWAP: {
        default: "{{player}} swapped {{where}} with {{with}}.",
    },
};

export interface BoardAgent {
    uid: string;
    owner: playerid;
    /** Omitted in stripped export for hidden sleepers. */
    type?: AgentType;
    faceUp: boolean;
}

export interface IMoveState extends IIndividualState {
    currplayer: playerid;
    board: Map<string, BoardAgent>;
    hands: string[][];
    bags: string[][];
    graveyard: Array<{ uid: string; owner: playerid; wasActive: boolean }>;
    kills: number[];
    eliminated: boolean[];
    typesByUid: TypesByUid;
    lastmove?: string;
}

export interface ISleepersState extends IAPGameState {
    winner: playerid[];
    stack: Array<IMoveState>;
}

const SLEEPERS_P1 = "#ffffff";
const SLEEPERS_P2 = "#000000";
const SLEEPERS_P3 = "#888888";

export function freshMoveState(numplayers: number, currplayer: playerid = 1): IMoveState {
    const n = numplayers;
    return {
        _version: SleepersGame.gameinfo.version,
        _results: [],
        _timestamp: new Date(),
        currplayer,
        board: new Map(),
        hands: Array.from({ length: n }, () => [] as string[]),
        bags: Array.from({ length: n }, () => [] as string[]),
        graveyard: [],
        kills: Array.from({ length: n }, () => 0),
        eliminated: Array.from({ length: n }, () => false),
        typesByUid: new Map(),
    };
}

function newGameStack(numplayers: number): IMoveState {
    const hands = Array.from({ length: numplayers }, () => [] as string[]);
    const bags = buildSeatBags(numplayers);
    dealOpeningHands(bags, hands);
    const typesByUid = buildTypesByUid(numplayers, bags, hands);
    return {
        ...freshMoveState(numplayers),
        hands,
        bags,
        typesByUid,
    };
}

export class SleepersGame extends GameBaseSkipTurn {
    public static readonly gameinfo: APGamesInformation = {
        name: "Sleepers",
        uid: "sleepers",
        playercounts: [2, 3],
        version: "20261222",
        dateAdded: "2026-12-22",
        description:
            "Hidden-role hex game of recruitment, sleeper activation, and elimination — place agents face-down or wake them to unleash unique abilities.",
        notes:
            "Sleepers was designed by Stephen Tavener and published by nestorgames.\n\nEach turn, recruit one agent from your hand to the board as a sleeper, or wake up to two of your own sleepers and resolve their abilities. Win by morale, liberation, success across the board, attrition, capture, or being the last player in the game.",
        urls: [
            "https://boardgamegeek.com/boardgame/118688/sleepers",
            "https://www.nestorgames.com/rulebooks/SLEEPERS_EN.pdf",
        ],
        bggid: "118688",
        people: [
            {
                type: "designer",
                name: "Stephen Tavener",
                urls: ["http://www.mrraow.com"],
                apid: "151518d9-dcec-4900-8277-f86830befb64",
            },
            {
                type: "coder",
                name: "Aaron Dalton (Perlkönig)",
                urls: [],
                apid: "124dd3ce-b309-4d14-9c8e-856e56241dfe",
            },
        ],
        variants: [{ uid: "memory" }],
        categories: [
            "goal>annihilate",
            "goal>connect",
            "goal>arrange",
            "mechanic>place",
            "mechanic>capture",
            "mechanic>hidden",
            "mechanic>random>setup",
            "mechanic>random>play",
            "board>shape>hex",
            "board>connect>hex",
            "components>special",
            "other>2+players",
        ],
        flags: ["experimental", "custom-colours", "no-moves", "custom-randomization"],
        displays: [{ uid: "hide-agent-key" }],
        customizations: [
            { num: 1, default: SLEEPERS_P1, player: 1, explanation: "Player 1 agents (White)" },
            { num: 2, default: SLEEPERS_P2, player: 2, explanation: "Player 2 agents (Black)" },
            { num: 3, default: SLEEPERS_P3, player: 3, explanation: "Player 3 agents (Grey)" },
        ],
    };

    public numplayers = 2;
    public currplayer: playerid = 1;
    public board!: Map<string, BoardAgent>;
    public hands!: string[][];
    public bags!: string[][];
    public graveyard!: IMoveState["graveyard"];
    public kills!: number[];
    public eliminated!: boolean[];
    public typesByUid!: TypesByUid;
    public gameover = false;
    public winner: playerid[] = [];
    public variants: string[] = [];
    public stack!: Array<IMoveState>;
    public results: Array<APMoveResult> = [];
    /** Set during `move(..., { partial: true })` for render hints; not serialized on stack. */
    public pendingAbility?: PendingAbility;
    public partialMove?: string;

    constructor(state?: number | ISleepersState | string, variants?: string[]) {
        super();
        if (typeof state === "number") {
            this.numplayers = SleepersGame.gameinfo.playercounts.includes(state)
                ? state
                : SleepersGame.gameinfo.playercounts[0]!;
            if (variants !== undefined) {
                this.variants = [...variants];
            }
            this.stack = [newGameStack(this.numplayers)];
        } else if (state === undefined) {
            this.numplayers = SleepersGame.gameinfo.playercounts[0]!;
            if (variants !== undefined) {
                this.variants = [...variants];
            }
            this.stack = [newGameStack(this.numplayers)];
        } else {
            let parsed = state;
            if (typeof parsed === "string") {
                if (!parsed.startsWith("{") && !parsed.startsWith("[")) {
                    throw new Error("Compressed game state must be decompressed before constructing the engine.");
                }
                parsed = JSON.parse(parsed, reviver) as ISleepersState;
            }
            if (parsed.game !== SleepersGame.gameinfo.uid) {
                throw new Error(`The Sleepers engine cannot process a game of '${parsed.game}'.`);
            }
            this.numplayers = parsed.numplayers;
            this.gameover = parsed.gameover;
            this.winner = [...parsed.winner];
            this.variants = [...parsed.variants];
            this.stack = [...parsed.stack];
        }
        this.load();
    }

    public get graph() {
        return SLEEPERS_GRAPH;
    }

    protected drawFromBag(seatIndex: number): string | undefined {
        return poolDrawFromBag(this.bags, this.hands, seatIndex);
    }

    public load(idx = -1): SleepersGame {
        if (idx < 0) {
            idx += this.stack.length;
        }
        if (idx < 0 || idx >= this.stack.length) {
            throw new Error("Could not load the requested state from the stack.");
        }
        const state = this.stack[idx]!;
        this.currplayer = state.currplayer;
        this.board = new Map(state.board);
        this.hands = state.hands.map((h) => [...h]);
        this.bags = state.bags.map((b) => [...b]);
        this.graveyard = [...state.graveyard];
        this.kills = [...state.kills];
        this.eliminated = [...state.eliminated];
        this.typesByUid =
            state.typesByUid !== undefined
                ? new Map(state.typesByUid)
                : buildTypesByUid(this.numplayers, this.bags, this.hands);
        this.lastmove = state.lastmove;
        this.results = [...state._results];
        this.pendingAbility = undefined;
        this.partialMove = undefined;
        return this;
    }

    protected isSeatActive(seat: number, stackIndex: number): boolean {
        if (this.stack.length <= this.numplayers) {
            return true;
        }
        const snap = this.stack[stackIndex];
        if (snap === undefined) {
            return true;
        }
        return !snap.eliminated[seat - 1];
    }

    public moves(): string[] {
        if (this.gameover) {
            return [];
        }
        return [];
    }

    public validationCtx() {
        return {
            graph: this.graph,
            currplayer: this.currplayer,
            eliminated: this.eliminated,
            board: this.board,
            hands: this.hands,
            bags: this.bags,
            typesByUid: this.typesByUid,
            kills: this.kills,
            graveyard: this.graveyard,
        };
    }

    public inProgress(move: string): SleepersGame {
        const norm = normaliseMove(move);
        if (norm.length === 0) {
            return this.clone();
        }
        const v = this.validateMove(norm);
        const prefix = plyPrefixActionCount(this.validationCtx(), v, parseActions(norm).length, norm);
        if (prefix === 0) {
            return this.clone();
        }
        const scratch = this.clone();
        scratch.move(norm, { partial: true, trusted: true });
        return scratch;
    }

    public validateMove(m: string): IValidationResult {
        const result: IValidationResult = {
            valid: false,
            message: i18next.t("apgames:validation._general.DEFAULT_HANDLER"),
        };
        if (this.gameover) {
            result.message = i18next.t("apgames:validation.sleepers.GAMEOVER");
            return result;
        }
        const norm = normaliseMove(m);
        if (norm.length === 0) {
            result.valid = true;
            result.complete = -1;
            result.message = i18next.t("apgames:validation.sleepers.INITIAL_INSTRUCTIONS");
            return result;
        }
        const ply = validateSleepersPly(this.validationCtx(), norm);
        if (
            ply.valid &&
            ply.complete === 0 &&
            ply.message === i18next.t("apgames:validation._general.VALID_MOVE")
        ) {
            ply.message = i18next.t("apgames:validation.sleepers.OPTIONAL_SECOND_WAKE");
        }
        return ply;
    }

    public move(m: string, { partial = false, trusted = false } = {}): SleepersGame {
        if (this.gameover) {
            throw new UserFacingError("MOVES_GAMEOVER", i18next.t("apgames:validation._general.MOVES_GAMEOVER"));
        }
        const norm = normaliseMove(m);
        if (norm.length === 0) {
            return this;
        }
        const v: IValidationResult =
            trusted && !partial
                ? { valid: true, complete: 1, message: "" }
                : this.validateMove(norm);
        if (!trusted) {
            if (!v.valid) {
                throw new UserFacingError("VALIDATION_GENERAL", v.message);
            }
            if (!partial && v.complete === -1) {
                throw new UserFacingError("INCOMPLETE_MOVE", v.message);
            }
        }
        const actions = parseActions(norm);
        const applyCount = partial
            ? plyPrefixActionCount(this.validationCtx(), v, actions.length, norm)
            : actions.length;
        if (partial) {
            if (applyCount > 0) {
                const state = plyStateFromGame(this);
                state.results = [];
                applyActionSegments(this.validationCtx(), state, norm, applyCount);
                copyPlyStateToGame(state, this);
            }
            this.partialMove = norm;
            return this;
        }
        this.results = [];
        const state = plyStateFromGame(this);
        applyActionSegments(this.validationCtx(), state, norm, actions.length);
        if (v.complete === 0 && state.pendingAbility?.type === "ringleader") {
            state.pendingAbility = undefined;
        }
        copyPlyStateToGame(state, this);
        this.pendingAbility = undefined;
        this.partialMove = undefined;
        refillHandToFour(this.bags, this.hands, this.currplayer - 1);
        this.lastmove = canonicalLastmove(norm);
        this.applyGoalScan();
        if (!this.gameover) {
            this.advanceCurrplayer();
        }
        this.saveState();
        return this;
    }

    /** Morale / capture / attrition losses, then success / liberation / elimination wins. */
    protected applyGoalScan(): void {
        const outcome = checkGoals({
            numplayers: this.numplayers,
            currplayer: this.currplayer,
            board: this.board,
            hands: this.hands,
            bags: this.bags,
            kills: this.kills,
            eliminated: this.eliminated,
        });
        if (outcome.results.length > 0) {
            this.results.push(...outcome.results);
        }
        if (outcome.gameover) {
            this.gameover = true;
            this.winner = [...outcome.winner];
        }
    }

    protected advanceCurrplayer(): void {
        let p = this.currplayer as number;
        for (let steps = 0; steps < this.numplayers; steps++) {
            p++;
            if (p > this.numplayers) {
                p = 1;
            }
            if (!this.eliminated[p - 1]) {
                this.currplayer = p as playerid;
                return;
            }
        }
    }

    private agentLabelForChat(token: string): string {
        if (token === "sleeper") {
            return "sleeper";
        }
        const meta = this.typesByUid.get(token) ?? parseAgentUid(token);
        return RESERVE_SORT_NAMES[meta.type];
    }

    protected eogChatLineOverride(
        r: Extract<APMoveResult, { type: "eog" }>,
        ctx: ChatLogCollectContext,
    ): ChatLogLine | undefined {
        const winResult = ctx.results.find((x) => x.type === "winners");
        const winnerSeat =
            winResult?.type === "winners" && winResult.players.length > 0
                ? winResult.players[0]!
                : this.winner[0] ?? ctx.currplayer;
        const { textKey, textParams } = resolveEogCatalogKey(
            SleepersGame.gameinfo.uid,
            r.reason,
            this.eogReasonAliases(),
            (key) => i18next.exists(key),
        );
        return {
            actor: this.getChatActorRef(winnerSeat),
            textKey,
            textParams: { ...textParams, player: chatPlayerToken(winnerSeat) },
        };
    }

    public collectChatLogLine(lines: ChatLogLine[], r: APMoveResult, ctx: ChatLogCollectContext): boolean {
        if (r.type === "eog") {
            return this.collectEogChatLogLine(lines, r, ctx);
        }
        if (r.type === "place" && r.how === "recruit") {
            if (r.what === undefined) {
                this.pushSeatChatLine(lines, ctx.defaultSeat, "apresults:sleepers.RECRUIT_HIDDEN.default", {
                    where: r.where,
                });
            } else {
                const meta = this.typesByUid.get(r.what) ?? parseAgentUid(r.what);
                this.pushSeatChatLine(lines, ctx.defaultSeat, "apresults:sleepers.RECRUIT.default", {
                    where: r.where,
                    agent: RESERVE_SORT_NAMES[meta.type],
                });
            }
            return true;
        }
        if (r.type === "flip" && r.revealed !== undefined) {
            if (r.revealed === "sleeper") {
                this.pushSeatChatLine(lines, ctx.defaultSeat, "apresults:sleepers.FLIP_DOWN.default", {
                    where: r.where,
                });
            } else {
                this.pushSeatChatLine(lines, ctx.defaultSeat, "apresults:sleepers.FLIP_WAKE.default", {
                    where: r.where,
                    agent: this.agentLabelForChat(r.revealed),
                });
            }
            return true;
        }
        if (r.type === "move" && r.what !== undefined && r.from !== undefined && r.to !== undefined) {
            this.pushSeatChatLine(lines, ctx.defaultSeat, "apresults:sleepers.MOVE_AGENT.default", {
                agent: this.agentLabelForChat(r.what),
                from: r.from,
                to: r.to,
            });
            return true;
        }
        if (r.type === "capture" && r.where !== undefined) {
            if (captureIsHiddenInChat(r, this.gameover)) {
                this.pushNeutralChatLine(lines, "apresults:sleepers.CAPTURE_HIDDEN.default", {
                    where: r.where,
                });
            } else if (r.what !== undefined) {
                this.pushNeutralChatLine(lines, "apresults:sleepers.CAPTURE_AGENT.default", {
                    agent: this.agentLabelForChat(r.what),
                    where: r.where,
                });
            }
            return true;
        }
        if (r.type === "use" && r.what !== undefined) {
            const agent =
                r.what in RESERVE_SORT_NAMES
                    ? RESERVE_SORT_NAMES[r.what as AgentType]
                    : r.what;
            this.pushSeatChatLine(lines, ctx.defaultSeat, "apresults:sleepers.USE.default", {
                agent,
            });
            return true;
        }
        if (r.type === "swap" && r.where !== undefined && r.with !== undefined) {
            this.pushSeatChatLine(lines, ctx.defaultSeat, "apresults:sleepers.SWAP.default", {
                where: r.where,
                with: r.with,
            });
            return true;
        }
        if (
            r.type === "remove" &&
            r.where !== undefined &&
            (r.how === "immigration" || r.how === "hidden")
        ) {
            if (immigrationRemoveIsHiddenInChat(r, this.gameover)) {
                this.pushNeutralChatLine(lines, "apresults:sleepers.IMMIGRATION_RETURN_HIDDEN.default", {
                    where: r.where,
                });
            } else if (r.what !== undefined) {
                this.pushNeutralChatLine(lines, "apresults:sleepers.IMMIGRATION_RETURN.default", {
                    agent: this.agentLabelForChat(r.what),
                    where: r.where,
                });
            }
            return true;
        }
        if (r.type === "destroy" && r.where !== undefined) {
            return this.collectDestroyExplosionChatLine(lines, r, ctx);
        }
        if (r.type === "eliminated") {
            const seat = parseInt(r.who, 10);
            if (!Number.isNaN(seat)) {
                this.pushNeutralChatLine(lines, "apresults:_general.ELIMINATED.default", {
                    player: this.resolveChatPlayerName(seat, ctx.players),
                });
            }
            return true;
        }
        return super.collectChatLogLine(lines, r, ctx);
    }

    /** One chat line per consecutive run of `destroy` results (saboteur blast). */
    private collectDestroyExplosionChatLine(
        lines: ChatLogLine[],
        r: Extract<APMoveResult, { type: "destroy" }>,
        ctx: ChatLogCollectContext,
    ): boolean {
        const idx = ctx.results.indexOf(r);
        if (idx > 0 && ctx.results[idx - 1]?.type === "destroy") {
            return true;
        }
        const cells: string[] = [];
        for (let i = idx; i < ctx.results.length; i++) {
            const entry = ctx.results[i];
            if (entry?.type !== "destroy" || entry.where === undefined) {
                break;
            }
            cells.push(entry.where);
        }
        if (cells.length === 0) {
            return false;
        }
        this.pushNeutralChatLine(lines, "apresults:sleepers.DESTROY_AGENTS.default", {
            where: formatCommaSeparatedCells(cells.join(",")),
        });
        return true;
    }

    public randomMove(): string {
        if (this.gameover) {
            return "";
        }
        const cells = this.graph.listCells() as string[];
        const seatIndex = this.currplayer - 1;
        const hand = this.hands[seatIndex] ?? [];
        const empties = cells.filter((c) => !this.board.has(c));
        for (let hi = 0; hi < hand.length; hi++) {
            for (const cell of empties) {
                const wire = `recruit@${cell},${hi}`;
                const v = this.validateMove(wire);
                if (v.valid && v.complete === 1) {
                    return wire;
                }
            }
        }
        for (const cell of cells) {
            const w1 = `${WAKE_PREFIX}${cell}`;
            const v1 = this.validateMove(w1);
            if (v1.valid && v1.complete === 0) {
                return w1;
            }
            for (const cell2 of cells) {
                if (cell2 === cell) {
                    continue;
                }
                const wire = `${WAKE_PREFIX}${cell}; ${WAKE_PREFIX}${cell2}`;
                const v = this.validateMove(wire);
                if (v.valid && v.complete === 1) {
                    return wire;
                }
            }
        }
        return "";
    }

    private cellAt(row: number, col: number): string | undefined {
        try {
            return this.graph.coords2algebraic(col, row).toLowerCase();
        } catch {
            return undefined;
        }
    }

    public handleClick(move: string, row: number, col: number, piece?: string): IClickResult {
        const result: IClickResult = { move, valid: false, message: "" };
        const cell = this.cellAt(row, col) ?? "";
        const onBoard = cell.length > 0 && isOnBoard(cell, this.graph);
        const scratch = this.inProgress(move);
        const seatIndex = scratch.currplayer - 1;
        const hand = scratch.hands[seatIndex] ?? [];
        const ctx = this.validationCtx();
        const extended = extendSleepersClickMove(ctx, move, cell, {
            handUids: hand,
            piece,
            graph: this.graph,
            onBoard,
        });
        const newmove = extended ?? move;
        if (extended === undefined) {
            result.move = move;
            if (isRecruitHandSelection(move) && onBoard) {
                if (scratch.board.has(cell)) {
                    result.message = i18next.t("apgames:validation._general.OCCUPIED", { where: cell });
                } else {
                    const v = this.validateMove(move);
                    result.message =
                        v.message.length > 0
                            ? v.message
                            : i18next.t("apgames:validation.sleepers.INVALID_RECRUIT");
                }
            } else if (piece !== undefined && !onBoard) {
                const hi = handIndexForPieceClick(piece, hand, ctx.typesByUid, scratch.currplayer);
                if (hi < 0) {
                    result.message = i18next.t("apgames:validation.sleepers.NOT_IN_HAND");
                } else if (scratch.pendingAbility?.type === "recruiter") {
                    result.message = i18next.t("apgames:validation.sleepers.INVALID_RECRUITER");
                } else {
                    result.message = i18next.t("apgames:validation.sleepers.INVALID_RECRUIT");
                }
            } else if (isRecruiterHandSelection(move) && onBoard) {
                if (scratch.board.has(cell)) {
                    result.message = i18next.t("apgames:validation._general.OCCUPIED", { where: cell });
                } else {
                    const v = this.validateMove(move);
                    result.message =
                        v.message.length > 0
                            ? v.message
                            : i18next.t("apgames:validation.sleepers.INVALID_RECRUITER");
                }
            } else if (isRecruitHandSelection(move)) {
                const v = this.validateMove(move);
                result.message = v.message.length > 0 ? v.message : i18next.t("apgames:validation.sleepers.INVALID_RECRUIT");
            } else {
                result.message = i18next.t("apgames:validation.sleepers.INVALID_WAKE");
            }
            preserveInProgressClickPreview(result, move, (m) => this.validateMove(m));
            return result;
        }

        const v = this.validateMove(newmove);
        result.move = newmove;
        result.message = v.message;
        if (v.valid) {
            result.valid = true;
            result.complete = v.complete;
            result.canrender =
                v.complete === 1 || v.complete === 0 || (v.complete === -1 && newmove.length > 0);
        } else {
            result.move = move;
            preserveInProgressClickPreview(result, move, (m) => this.validateMove(m));
        }
        return result;
    }

    public getPlayerColour(p: playerid): number | Colourfuncs {
        if (p === 1) {
            return { func: "custom", default: SLEEPERS_P1, palette: 1 };
        }
        if (p === 2) {
            return { func: "custom", default: SLEEPERS_P2, palette: 2 };
        }
        if (p === 3) {
            return { func: "custom", default: SLEEPERS_P3, palette: 3 };
        }
        return p;
    }

    public sidebarScores(): IScores[] {
        const scores: (number | string)[] = [];
        for (let seat = 1; seat <= this.numplayers; seat++) {
            const idx = seat - 1;
            if (this.eliminated[idx]) {
                scores.push(0);
            } else {
                const hand = this.hands[idx]?.length ?? 0;
                const bag = this.bags[idx]?.length ?? 0;
                scores.push(hand + bag);
            }
        }
        return [
            {
                name: this.neutralAreaLabel("apgames:status.sleepers.SUPPLY"),
                scores,
            },
        ];
    }

    public render(opts?: IRenderOpts): APRenderRep {
        return buildSleepersRender({
            numplayers: this.numplayers,
            currplayer: this.currplayer,
            board: this.board,
            hands: this.hands,
            bags: this.bags,
            graveyard: this.graveyard,
            eliminated: this.eliminated,
            typesByUid: this.typesByUid,
            results: this.results,
            pendingAbility: this.pendingAbility,
            partialMove: this.partialMove,
            showAgentKey: !this.hasDisplay(opts, "hide-agent-key"),
            getPlayerColour: (p) => this.getPlayerColour(p),
            seatAreaLabel: (seat, key) => this.seatAreaLabel(seat, key),
            neutralAreaLabel: (key) => this.neutralAreaLabel(key),
        });
    }

    public state(opts?: { strip?: boolean; player?: number }): ISleepersState {
        const strip = opts?.strip === true && !this.gameover;
        const viewer = (opts?.player ?? this.currplayer) as playerid;
        const memory = this.variants.includes("memory");
        return {
            game: SleepersGame.gameinfo.uid,
            numplayers: this.numplayers,
            gameover: this.gameover,
            winner: [...this.winner],
            variants: [...this.variants],
            stack: this.stack.map((s) => {
                const entry = this.moveStateFromEntry(s);
                if (!strip) {
                    return entry;
                }
                return redactMoveStateForExport(entry, {
                    viewer,
                    memory,
                    gameover: this.gameover,
                });
            }),
        };
    }

    protected moveState(): IMoveState {
        return {
            _version: SleepersGame.gameinfo.version,
            _results: [...this.results],
            _timestamp: new Date(),
            currplayer: this.currplayer,
            board: cloneState(this.board) as Map<string, BoardAgent>,
            hands: this.hands.map((h) => [...h]),
            bags: this.bags.map((b) => [...b]),
            graveyard: [...this.graveyard],
            kills: [...this.kills],
            eliminated: [...this.eliminated],
            typesByUid: new Map(this.typesByUid),
            lastmove: this.lastmove,
        };
    }

    private moveStateFromEntry(s: IMoveState): IMoveState {
        return {
            ...s,
            board: cloneState(s.board) as Map<string, BoardAgent>,
            hands: s.hands.map((h) => [...h]),
            bags: s.bags.map((b) => [...b]),
            graveyard: [...s.graveyard],
            kills: [...s.kills],
            eliminated: [...s.eliminated],
            typesByUid: new Map(s.typesByUid),
            _results: [...s._results],
        };
    }

    public clone(): SleepersGame {
        const c = Object.assign(
            new SleepersGame(
                {
                    game: SleepersGame.gameinfo.uid,
                    numplayers: this.numplayers,
                    gameover: this.gameover,
                    winner: [...this.winner],
                    variants: [...this.variants],
                    stack: this.stack.map((s) => this.moveStateFromEntry(s)),
                },
            ),
        );
        c.load(this.stack.length - 1);
        c.pendingAbility = this.pendingAbility;
        c.partialMove = this.partialMove;
        return c;
    }
}
/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable no-prototype-builtins */

import { APGamesInformation, AlternativeDisplay, InputMode, Variant } from '../schemas/gameinfo.js';
import { APRenderRep, Glyph, Colourfuncs } from "@abstractplay/renderer/build/schemas/schema";
import type { APRenderGameOutput } from "../common/renderOutput.js";
export type { APRenderGameOutput } from "../common/renderOutput.js";

/** Player index, hex/pattern token, or colour function — same as a glyph `colour` field. */
export type ColourResolvable = number | string | Colourfuncs;

/** A single value from `APRenderRep.legend` (sheet glyph, composite, polymatrix, iso piece, …). */
export type LegendEntry = NonNullable<APRenderRep["legend"]>[string];
import type { APMoveResult } from '../schemas/moveresults.js';
import { APGameRecord } from "@abstractplay/recranks";
import { algebraic2coords, coords2algebraic, replacer, sortingReplacer, UserFacingError } from '../common/index.js';
import { resolveIncomingVariants, type ResolveIncomingVariantsMode } from '../common/variant-constraints.js';
import {
    resolveDisplaySelection,
    resolveIncomingDisplays,
    type ResolveIncomingDisplaysMode,
} from '../common/display-constraints.js';
import {
    resolveIncomingInputModes,
    sanitizeInputModeForGame,
} from "../common/input-mode-constraints.js";
import _ from "lodash";
import i18next from "i18next";
import JSDstringify from 'json-stringify-deterministic';
import type { IGamePly, IGameRound, IGameRoundSlot, TurnModel } from "./_turn-model.js";
import {
    defaultPlyActor,
    defaultShouldCloseRound,
    walkStackPlies,
} from "./_turn-plies.js";
import {
    buildSimultaneousPlies,
    buildSimultaneousRounds,
} from "./_turn-simultaneous.js";
import { skipTurnShouldCloseRound } from "./_turn-skip.js";
import type { IGetMoveTableRoundsOptions, IPathIndexForMoveTableCellOptions } from "./_turn-move-table.js";
import {
    getMoveTableRoundsForEngine,
    pathIndexForMoveTableCell as pathIndexForMoveTableCellImpl,
} from "./_turn-move-table.js";
import { APGAMES_PRODUCTION } from "./_build-flags.generated.js";
import { allowedChallengeVariantUids } from "./_gameinfo-filter.js";
import { GameRng } from "../common/rng.js";
import type { ChatActorRef, ChatLogCollectContext, ChatLogEntry, ChatLogLine, ChatLogTextParamsInput } from "../common/chat-log.js";
export type { ChatActorRef, ChatLogLine, ChatLogEntry, ChatLogTranslate, ChatLogCollectContext, ChatLogTextParamsInput } from "../common/chat-log.js";
export { formatChatLogEntries, formatChatLogEntryNodes, chatPlayerToken, applyChatPlayerNames, formatChatLogLine, formatCommaSeparatedCells, normalizeEogReasonLeaf, resolveEogCatalogKey, findEogResult } from "../common/chat-log.js";
import { chatPlayerToken, formatChatLogEntryNodes, formatChatLogLine, resolveEogCatalogKey } from "../common/chat-log.js";
import type { RenderLabel, StructuredRenderLabel } from "../common/render-label.js";
export type { RenderLabel, StructuredRenderLabel } from "../common/render-label.js";
export { resolveRenderLabel, isStructuredRenderLabel } from "../common/render-label.js";
import {
    computeElapsedMs,
    evaluateGrade,
    type IGradeTier,
    type ISoloOutcomeMeta,
    soloScoreDirection,
} from "./_solo-outcome.js";
import type { FlagContext, GameFlag } from "../common/flags.js";
export type { FlagContext, GameFlag } from "../common/flags.js";

/**
 * The minimum requirements of the individual game states.
 * - Must include the version ID of the code that generated the state
 * - A structured description of what changed in the game state
 * - A timestamp of when the move was made (server time)
 *
 * @export
 * @interface IIndividualState
 */
export interface IIndividualState {
    _version: string;
    _results: APMoveResult[];
    _timestamp: Date;
    [key: string]: any;
}

/**
 * Key value pair for the UI to display arbitrary status information
 *
 * @export
 * @interface IStatus
 */
export interface IStatus {
    key: RenderLabel;
    value: StatusValue[];
}

/** Sheet glyph for sidebar status/score cells (`renderSheetGlyph` on the front). */
export type SidebarSheetGlyph = {
    kind: "sheet";
    name: string;
    colour: ColourResolvable;
};

/** Full legend entry for sidebar cells (`renderLegendGlyph` on the front). */
export type SidebarLegendGlyph = {
    kind: "legend";
    entry: LegendEntry;
};

export type SidebarGlyph = SidebarSheetGlyph | SidebarLegendGlyph;

/**
 * Legacy sidebar shorthand (`glyph` + `colour`). Prefer {@link SidebarSheetGlyph} via
 * {@link GameBase.statusSheetGlyph}.
 */
export type LegacyStatusGlyphShorthand = {
    glyph: string;
    colour: ColourResolvable;
};

/**
 * Sidebar status/score cell value: plain text, structured label, tagged glyphs, or raw
 * {@link LegendEntry} shapes (single glyph, decktet composite, polymatrix, iso piece).
 */
export type StatusValue =
    | string
    | RenderLabel
    | Glyph
    | SidebarGlyph
    | LegacyStatusGlyphShorthand
    | LegendEntry;

/** Visual on a stash row: same render shapes as sidebar glyphs (no text / RenderLabel). */
export type StashGlyph = SidebarGlyph | LegendEntry;

/**
 * Represents an entry in a player (or shared) stash of player pieces.
 *
 * @export
 * @interface IStashEntry
 */
export interface IStashEntry {
    count: number,
    glyph: StashGlyph,
    movePart: string
}

/**
 * Represents a set of scores for the players.
 * A player's entry may also be a list of status values (text or glyphs, as in `IStatus`),
 * which the front shows in a row, such as a row of coloured pieces.
 *
 * @export
 * @interface IScores
 */
 export interface IScores {
    // `name`, the section's title, is text only. To allow glyphs in `name` (say, a token icon
    // above plain counts), widen its type to `RenderLabel | StatusValue[]` as `scores` is, and
    // have the front resolve it in `resolveSidebarScores` and draw it in `GameStatus` (game
    // and Lab) as it does a list entry. The front must ship that before any game sends one,
    // or the panel breaks.
    name: RenderLabel;
    scores: (number | string | RenderLabel | StatusValue[])[];
    spoiler?: boolean;
}

/**
 * For use with games flagged as `custom-buttons`.
 * The `getButtons()` function returns a list of this type.
 *
 * @export
 * @interface ICustomButton
 */
export interface ICustomButton {
    /** i18n key in the `apgames` namespace, e.g. `apgames:buttons.pass`. */
    label: string;
    // the string to pass to the game engine as a move
    move: string;
}

/**
 * All game states must have the same basic shape:
 * - The name of the game the state represents (the UID from APGamesInformation)
 * - The number of players
 * - Any variants
 * - And an indication of whether the game is over and who won
 * - A stack of individual states after each turn (free form, but must include the version identifier of when it was generated)
 *
 * @export
 * @interface IBaseGameState
 */
export interface IAPGameState {
    game: string;
    numplayers: number;
    variants: string[];
    gameover: boolean;
    winner: number[];
    stack: Array<IIndividualState>;
    /** Seeded solo: challenge id assigned before first random event. */
    challengeSeed?: string;
    /** Seeded solo: RNG stream position at top of stack (mirrors stack entry when present). */
    rngCounter?: number;
}

/**
 * Describes the options that can be passed to the `render()` function.
 * Sometimes, you need to explicitly pass options to this function because
 * you can't pass an object affected by a partial move (e.g., scrollBar feature).
 *
 * @export
 * @interface IAPRenderOpts
 */
export interface IRenderOpts {
    perspective?: number;
    /**
     * Show hidden information on the board (fog, unrevealed objectives, …) as if the game were over
     * or had no hidden-information rules. Used for omniscient / debugger views; does not change state.
     */
    omniscient?: boolean;
    /** @deprecated Prefer {@link IRenderOpts.altDisplays} when multiple toggles are active. */
    altDisplay?: string;
    altDisplays?: string[];
    hideLayer?: number;
}

/**
 * Board grid that produced a `boardClick` — copy from `APRenderRep.board` after display merge.
 * Clients pass the rep that was drawn; games use it only to interpret `(row, col)`, not to render.
 */
export interface IClickBoardContext {
    /** `rep.board.style`, e.g. `vertex` or `squares-diamonds`. */
    boardStyle: string;
    width: number;
    height: number;
}

/** Optional client metadata for `handleClick` (composite panels, drawn board grid). */
export interface IHandleClickUi {
    /** Composite panel that received the click. */
    panelId?: string;
    /** Drawn board slice used to interpret `(row, col)`. */
    board?: IClickBoardContext;
    /**
     * Player-selected input mode uid from gameinfo.inputModes (when declared).
     * Games with no input modes omit this; engines may ignore it until they opt in.
     */
    inputMode?: string;
}

/**
 * valid: A simple boolean that tells you whether the move to this point is valid, even if only partially so.
 * See `message` for details.
 * message: A localized message that explains the state of the move at this point.
 * complete?: Only present when `valid` is true. Tells the UI whether the move string is a finished
 * turn and whether more human input is expected. See contributor docs:
 * `/gameslib/game-object/#validatemove-and-complete`.
 *
 * - **1** — The turn is complete. No further human input is possible or required. The front end
 *   typically auto-commits. Implies `canrender`.
 * - **0** — The move string is already a **legal finished move** (`move(m)` succeeds without
 *   `partial`), but the game **optionally** allows extra human input before commit (player may stop
 *   or extend). Use only when extension is truly optional, not mandatory. Examples: optional influence
 *   after placement (Jacynth), defer auto-commit during setup rearrangement (Canoe). Implies `canrender`.
 * - **-1** — The string is **not** acceptable as a finished move in any sense: `move(m)` without
 *   `partial` must fail. More **required** input is needed before submit (partial selections, mandatory
 *   second leg of a compound turn, mandatory choice encoded in the move string, etc.). Do **not** use
 *   `-1` for “finished but waiting” optional steps — that is **`0`**. Do **not** use **`0`** when the
 *   player must continue before the turn can end — that is **`-1`**.
 *
 * canrender?: A simple boolean that will only ever be present if `valid` is true. It asserts that
 * the move to this point would be accepted by the game engine as partial and would result in an
 * updated `APRenderRep` that may be helpful to the user. Game logic must not rely on this flag.
 *
 * @export
 * @interface IValidationResult
 */
 export interface IValidationResult {
    valid: boolean;
    message: string;
    complete?: -1|0|1;   // -1 = not submittable; 0|1 = legal finished move for move() without partial
    canrender?: boolean; // implies valid
    // in some cases it's the validator that can autocomplete a move
    // if present, the caller can safely replace the validated move
    // with the value of this property
    autocomplete?: string;
}

/**
 * Superset of IValidationResult. Used to pass information when you can't trust that the
 * receiver will pass the resulting object itself. Used by the scrollBar feature and likely
 * other future needs.
 *
 * move: The new result that should be placed in the move entry area
 * opts: Container object that can be passed directly to the `render()` function.
 *
 * @export
 * @interface IClickResult
 */
export interface IClickResult extends IValidationResult {
    move: string;
    opts?: IRenderOpts;
}

interface IPlayerDetails {
    name: string;
    uid: string;
    isai?: boolean;
}

/**
 * To generate a game record, the game needs certain details from the API server.
 * This interface defines what that data is.
 *
 * @export
 * @interface IRecordDetails
 */
export interface IRecordDetails {
    uid: string;                // The game's unique ID
    players: IPlayerDetails[];  // Information about each player, in play order
    dateStart?: Date;           // Date the game started
    dateEnd?: Date;             // Date the game ended
    unrated?: boolean;          // Whether or not the game is explicitly flagged as unrated
    event?: string;             // Optional event name this game is part of
    round?: string;             // Optional round identifier within the event
    pied?: boolean;             // Optional indicator of whether the pie rule was invoked
}

export interface IMoveOptions {partial?: boolean; trusted?: boolean, emulation?: boolean};

export abstract class GameBase  {
    public static readonly gameinfo: APGamesInformation;

    /** Seeded solo (`numplayers === 1`): challenge id and PRNG stream. */
    protected challengeSeed?: string;
    protected rng?: GameRng;

    public static create(...args: unknown[]): GameBase {
        return new (this as any)(...args);
    }

    /**
     * Effective flags for a session matching `context`. Defaults to static `gameinfo.flags`.
     * Override when flags depend on variants, player count, or other context.
     */
    public static resolveFlags(context: FlagContext = {}): readonly GameFlag[] {
        void context;
        return this.gameinfo.flags ?? [];
    }

    /**
     * Effective flags for this game instance. Prefer over raw `gameinfo.flags` for UI and optional APIs.
     */
    public getFlags(): readonly GameFlag[] {
        const ctor = this.constructor as typeof GameBase;
        return ctor.resolveFlags({
            variants: this.variants,
            numplayers: this.numplayers,
        });
    }

    public description(): string {
        const ctor = this.constructor as typeof GameBase;
        const raw = ctor.gameinfo.description!;
        if (raw.startsWith("apgames:")) {
            return i18next.t(raw);
        }
        const uid = ctor.gameinfo.uid;
        return i18next.t(`apgames:descriptions.${uid}`, { defaultValue: raw });
    }
    public get metaGame(): string {
        const ctor = this.constructor as typeof GameBase;
        return ctor.gameinfo.uid;
    }
    public notes(): string|undefined {
        const ctor = this.constructor as typeof GameBase;
        const raw = ctor.gameinfo.notes;
        if (raw === undefined) {
            return undefined;
        }
        if (raw.startsWith("apgames:")) {
            return i18next.t(raw);
        }
        const uid = ctor.gameinfo.uid;
        return i18next.t(`apgames:notes.${uid}`, { defaultValue: raw });
    }

    /**
     * Apply declarative variant constraints from gameinfo on fresh game init.
     * Do not call when deserializing saved state.
     */
    protected applyVariantConstraints(
        incoming?: string[],
        options?: { mode?: ResolveIncomingVariantsMode },
    ): string[] {
        const ctor = this.constructor as typeof GameBase;
        return resolveIncomingVariants(ctor.gameinfo.variants, incoming, options);
    }

    public allvariants(): Variant[] | undefined {
        const ctor = this.constructor as typeof GameBase;
        const variants: Variant[]|undefined = ctor.gameinfo.variants?.map(v => {return {
            "uid": v.uid,
            "name": i18next.t(`apgames:variants.${ctor.gameinfo.uid}.${v.uid}.name`),
            "description": i18next.exists(`apgames:variants.${ctor.gameinfo.uid}.${v.uid}.description`) ? i18next.t(`apgames:variants.${ctor.gameinfo.uid}.${v.uid}.description`) : undefined,
            "group": v.group,
            "experimental": v.experimental,
            "fans": v.fans,
            "default": v.default,
            "unrated": v.unrated,
            "enabledWhen": v.enabledWhen,
            "conflictsWith": v.conflictsWith,
            "requires": v.requires,
            "implies": v.implies,
            "impliesLock": v.impliesLock,
        }});
        // add a `#` entry for each group, if not already present
        if (variants !== undefined) {
            const groups = new Set<string>();
            variants.forEach(v => {
                if (v.group !== undefined) {
                    groups.add(v.group);
                }
            });
            [...groups].forEach(g => {
                if (variants.find(v => v.uid === `#${g}`) === undefined) {
                    variants.unshift({
                        "uid": `#${g}`,
                        "name": i18next.exists(`apgames:variants.${ctor.gameinfo.uid}.${`#${g}`}.name`) ? i18next.t(`apgames:variants.${ctor.gameinfo.uid}.${`#${g}`}.name`) : undefined,
                        "description": i18next.exists(`apgames:variants.${ctor.gameinfo.uid}.${`#${g}`}.description`) ? i18next.t(`apgames:variants.${ctor.gameinfo.uid}.${`#${g}`}.description`) : undefined,
                        "group": g,
                    });
                }
                // but if it is present, make sure it's populated correctly
                else {
                    const idx = variants.findIndex(v => v.uid === `#${g}`);
                    variants[idx].name = i18next.exists(`apgames:variants.${ctor.gameinfo.uid}.${`#${g}`}.name`) ? i18next.t(`apgames:variants.${ctor.gameinfo.uid}.${`#${g}`}.name`) : undefined;
                    variants[idx].description = i18next.exists(`apgames:variants.${ctor.gameinfo.uid}.${`#${g}`}.description`) ? i18next.t(`apgames:variants.${ctor.gameinfo.uid}.${`#${g}`}.description`) : undefined;
                    variants[idx].group = g;
                }
            });
        }
        return variants;
    }

    /**
     * Variants available for new challenges and tournaments (production-filtered).
     * Use allvariants() for historical games and in-game display.
     */
    public challengeVariants(): Variant[] | undefined {
        const all = this.allvariants();
        if (!all || !APGAMES_PRODUCTION) {
            return all;
        }
        const ctor = this.constructor as typeof GameBase;
        const allowed = allowedChallengeVariantUids(ctor.gameinfo);
        return all.filter((v) => allowed.has(v.uid));
    }

    public alternativeDisplays(): AlternativeDisplay[] | undefined {
        const ctor = this.constructor as typeof GameBase;
        const displays: AlternativeDisplay[]|undefined = ctor.gameinfo.displays?.map(v => {return {
            "uid": v.uid,
            "name": i18next.t(`apgames:displays.${ctor.gameinfo.uid}.${v.uid}.name`),
            "description": i18next.t(`apgames:displays.${ctor.gameinfo.uid}.${v.uid}.description`),
            "group": v.group,
            "experimental": v.experimental,
            "enabledWhen": v.enabledWhen,
            "conflictsWith": v.conflictsWith,
            "requires": v.requires,
            "implies": v.implies,
            "impliesLock": v.impliesLock,
        }});
        if (displays !== undefined) {
            const groups = new Set<string>();
            displays.forEach(v => {
                if (v.group !== undefined) {
                    groups.add(v.group);
                }
            });
            [...groups].forEach(g => {
                if (displays.find(v => v.uid === `#${g}`) === undefined) {
                    displays.unshift({
                        "uid": `#${g}`,
                        "name": i18next.exists(`apgames:displays.${ctor.gameinfo.uid}.${`#${g}`}.name`) ? i18next.t(`apgames:displays.${ctor.gameinfo.uid}.${`#${g}`}.name`) : undefined,
                        "description": i18next.exists(`apgames:displays.${ctor.gameinfo.uid}.${`#${g}`}.description`) ? i18next.t(`apgames:displays.${ctor.gameinfo.uid}.${`#${g}`}.description`) : undefined,
                        "group": g,
                    });
                } else {
                    const idx = displays.findIndex(v => v.uid === `#${g}`);
                    displays[idx].name = i18next.exists(`apgames:displays.${ctor.gameinfo.uid}.${`#${g}`}.name`) ? i18next.t(`apgames:displays.${ctor.gameinfo.uid}.${`#${g}`}.name`) : undefined;
                    displays[idx].description = i18next.exists(`apgames:displays.${ctor.gameinfo.uid}.${`#${g}`}.description`) ? i18next.t(`apgames:displays.${ctor.gameinfo.uid}.${`#${g}`}.description`) : undefined;
                    displays[idx].group = g;
                }
            });
        }
        return displays;
    }

    /** Declarative input modes with apgames labels (parallel to {@link alternativeDisplays}). */
    public inputModes(): InputMode[] | undefined {
        const ctor = this.constructor as typeof GameBase;
        const defs = ctor.gameinfo.inputModes;
        if (defs === undefined || defs.length === 0) {
            return undefined;
        }
        const modes: InputMode[] = defs.map((v) => ({
            uid: v.uid,
            name: i18next.t(`apgames:inputModes.${ctor.gameinfo.uid}.${v.uid}.name`),
            description: i18next.t(`apgames:inputModes.${ctor.gameinfo.uid}.${v.uid}.description`),
            group: v.group,
            enabledWhen: v.enabledWhen,
            conflictsWith: v.conflictsWith,
            requires: v.requires,
            implies: v.implies,
            impliesLock: v.impliesLock,
        }));
        const groups = new Set<string>();
        modes.forEach((v) => {
            if (v.group !== undefined) {
                groups.add(v.group);
            }
        });
        [...groups].forEach((g) => {
            const keyName = `apgames:inputModes.${ctor.gameinfo.uid}.#${g}.name`;
            const keyDesc = `apgames:inputModes.${ctor.gameinfo.uid}.#${g}.description`;
            if (modes.find((v) => v.uid === `#${g}`) === undefined) {
                modes.unshift({
                    uid: `#${g}`,
                    name: i18next.exists(keyName) ? i18next.t(keyName) : undefined,
                    description: i18next.exists(keyDesc) ? i18next.t(keyDesc) : undefined,
                    group: g,
                });
            } else {
                const idx = modes.findIndex((v) => v.uid === `#${g}`);
                modes[idx]!.name = i18next.exists(keyName) ? i18next.t(keyName) : undefined;
                modes[idx]!.description = i18next.exists(keyDesc) ? i18next.t(keyDesc) : undefined;
                modes[idx]!.group = g;
            }
        });
        return modes;
    }

    /** Sanitized active input mode uid for this game; undefined if the game has no input modes. */
    public resolveActiveInputMode(storedUid: string | null | undefined): string | undefined {
        const ctor = this.constructor as typeof GameBase;
        return sanitizeInputModeForGame(ctor.gameinfo.inputModes, storedUid);
    }

    /** Resolve stored preference through the same constraint pipeline as the client (multi-select safe; pick first). */
    public resolveStoredInputModes(stored: string[] | undefined): string[] {
        const ctor = this.constructor as typeof GameBase;
        return resolveIncomingInputModes(ctor.gameinfo.inputModes, stored);
    }

    /**
     * Raw display uids from render options (legacy single string or altDisplays array).
     */
    protected coalesceDisplayIncoming(opts?: IRenderOpts): string[] | undefined {
        if (opts?.altDisplays !== undefined) {
            const list = opts.altDisplays.filter((u) => u !== "default");
            return list.length > 0 ? list : undefined;
        }
        if (opts?.altDisplay !== undefined && opts.altDisplay !== "default") {
            return [opts.altDisplay];
        }
        return undefined;
    }

    /**
     * Sanitized active display uids for this game (uses gameinfo.displays constraints).
     */
    public resolveActiveDisplays(opts?: IRenderOpts): string[] {
        const ctor = this.constructor as typeof GameBase;
        return resolveIncomingDisplays(ctor.gameinfo.displays, this.coalesceDisplayIncoming(opts));
    }

    /** Whether a display uid is active after constraint resolution. */
    public hasDisplay(opts: IRenderOpts | undefined, uid: string): boolean {
        return this.resolveActiveDisplays(opts).includes(uid);
    }

    /** Per-group radio choices derived from active displays. */
    public displaySelectionState(opts?: IRenderOpts) {
        const ctor = this.constructor as typeof GameBase;
        return resolveDisplaySelection(ctor.gameinfo.displays, this.resolveActiveDisplays(opts));
    }

    protected applyDisplayConstraints(
        incoming?: string[],
        options?: { mode?: ResolveIncomingDisplaysMode },
    ): string[] {
        const ctor = this.constructor as typeof GameBase;
        return resolveIncomingDisplays(ctor.gameinfo.displays, incoming, options);
    }
    public static info(): string {
        return JSON.stringify(this.gameinfo);
    }
    public static coords2algebraic(x: number, y: number, height: number, reverseNumbers = false): string {
        return coords2algebraic(x, y, height, reverseNumbers);
    }

    public static algebraic2coords(cell: string, height: number, reverseNumbers = false): [number, number] {
        return algebraic2coords(cell, height, reverseNumbers);
    }

    public abstract stack: Array<IIndividualState>;
    public lastmove?: string;
    public abstract gameover: boolean;
    public abstract numplayers: number;
    public abstract winner: number[];
    public abstract results: Array<APMoveResult>;
    public abstract variants: string[];
    public abstract currplayer: number|undefined;

    public abstract move(move: string, opts?: IMoveOptions): GameBase;
    public abstract render(opts: IRenderOpts): APRenderGameOutput;
    public abstract state(opts?: {strip?: boolean, player?: number}): IAPGameState;
    public abstract load(idx: number): GameBase;
    public abstract clone(): GameBase;
    protected abstract moveState(): any;

    public resign(player: number): GameBase {
        return this.eog(player, "resign", {type: "resigned", player});
    }

    public timeout(player: number): GameBase {
        return this.eog(player, "timeout", {type: "timeout", player});
    }

    public draw(): GameBase {
        return this.eog(-1, "draw", {type: "drawagreed"});
    }

    public abandoned(): GameBase {
        return this.eog(-1, "abandoned", {type: "gameabandoned"});
    }

    protected specialMove(move: string): boolean {
        return move === "resign" || move === "draw" || move === "timeout" || move === "abandoned";
    }

    /**
     * Optional override when a seat resigns or times out.
     * Return a definitive `winner` list when rules make the outcome knowable without playing on.
     * Return `undefined` to use the default: every seat except the withdrawing player wins together.
     */
    protected winnersAfterWithdrawal(
        withdrawingPlayer: number,
        reason: "resign" | "timeout",
    ): number[] | undefined {
        void withdrawingPlayer;
        void reason;
        return undefined;
    }

    /**
     * Helper for resign/timeout when some seats are out of contention (eliminated, shipless, …).
     * Returns a sole winner, a filtered co-win omitting ghosts, or `undefined` for the default.
     */
    protected withdrawalWinnersAmongContenders(
        withdrawingPlayer: number,
        inContention: (player: number) => boolean,
    ): number[] | undefined {
        const contenders: number[] = [];
        for (let p = 1; p <= this.numplayers; p++) {
            if (p === withdrawingPlayer) {
                continue;
            }
            if (!inContention(p)) {
                continue;
            }
            contenders.push(p);
        }
        const defaultSize = withdrawingPlayer >= 1 ? this.numplayers - 1 : this.numplayers;
        if (contenders.length === 1) {
            return contenders;
        }
        if (contenders.length > 0 && contenders.length < defaultSize) {
            return contenders;
        }
        return undefined;
    }

    private eog(player: number, move: string, result: APMoveResult): GameBase {
        this.results = [result]
        // If one person resigns, the others win together (unless winnersAfterWithdrawal overrides)
        this.gameover = true;
        this.lastmove = move;
        this.results.push({type: "eog"});
        const winners: number[] = [];
        const resigner: string[] = [];
        let found = false;
        for (let n = 1; n <= this.numplayers; n++) {
            if (n !== player) {
                if (result.type !== "gameabandoned")
                    winners.push(n);
                resigner.push('');
            } else {
                found = true;
                resigner.push(move);
            }
        }
        if (!found && player !== -1) {
            throw new Error("eog: No such player");
        }
        if (this.getFlags().includes("simultaneous")) {
            this.lastmove = resigner.join(',');
        } else {
            this.lastmove = move;
        }
        let finalWinners = winners;
        if (result.type === "resigned" || result.type === "timeout") {
            const reason = result.type === "resigned" ? "resign" : "timeout";
            const override = this.winnersAfterWithdrawal(player, reason);
            if (override !== undefined) {
                finalWinners = override;
            }
        }
        this.winner = [...finalWinners];
        this.results.push({type: "winners", players: [...this.winner]});
        this.saveState();
        return this;
    }

    protected saveState(): void {
        const state = this.moveState();
        this.attachSoloStateFields(state);
        this.stack.push(state);
    }

    /** Solo seeded play: persist challenge seed and RNG counter on stack entries. */
    protected attachSoloStateFields(state: IIndividualState): void {
        if (this.numplayers !== 1) {
            return;
        }
        if (this.challengeSeed !== undefined) {
            state.challengeSeed = this.challengeSeed;
        }
        if (this.rng !== undefined) {
            state.rngCounter = this.rng.getCounter();
        }
    }

    /**
     * Solo seeded play: restore RNG stream from a stack entry after `load(idx)`.
     * Call from game `load()` once board/hand state is copied from `stack[idx]`.
     */
    protected restoreSoloRngFromEntry(entry: IIndividualState): void {
        if (this.numplayers !== 1 || this.challengeSeed === undefined) {
            return;
        }
        const counter = typeof entry.rngCounter === "number" ? entry.rngCounter : 0;
        if (this.rng === undefined) {
            this.rng = new GameRng(this.challengeSeed, counter);
        } else {
            this.rng.restore(this.challengeSeed, counter);
        }
    }

    /** Solo seeded play: initialise PRNG before any random setup when `numplayers === 1`. */
    public initRng(seed: string, counter = 0): void {
        if (this.numplayers !== 1) {
            return;
        }
        this.challengeSeed = seed;
        this.rng = new GameRng(seed, counter);
    }

    /** Challenge seed for archive / replay; undefined when solo RNG is not in use. */
    public getChallengeSeed(): string | undefined {
        return this.challengeSeed;
    }

    /** Solo outcome model; override in solo titles. Multiplayer: leave undefined. */
    public getSoloOutcomeMeta(): ISoloOutcomeMeta | undefined {
        return undefined;
    }

    /** Graded solo: tier definitions. */
    public getGradeTiers(): IGradeTier[] | undefined {
        return undefined;
    }

    /** Graded solo: best tier id for final score. */
    public getPlayerGrade(player: number): string | undefined {
        const solo = this.getSoloOutcomeMeta();
        if (solo?.outcomeType !== "graded" || player !== 1) {
            return undefined;
        }
        const score = this.getPlayerScore(player);
        const tiers = this.getGradeTiers();
        if (score === undefined || typeof score !== "number" || tiers === undefined) {
            return undefined;
        }
        return evaluateGrade(score, tiers, soloScoreDirection(solo))?.id;
    }

    /** Binary solo: pass/fail at EOG. */
    public getBinaryPassed(player: number): boolean | undefined {
        void player;
        return undefined;
    }

    /** Timed solo: elapsed ms from stack timestamps (override only for pause variants). */
    public getPlayerElapsedMs(): number | undefined {
        const solo = this.getSoloOutcomeMeta();
        if (solo?.outcomeType !== "timed") {
            return undefined;
        }
        return computeElapsedMs(this.stack);
    }

    private getSoloArchiveScore(player: number): number | undefined {
        const solo = this.getSoloOutcomeMeta();
        if (solo === undefined || this.numplayers !== 1 || player !== 1) {
            return undefined;
        }
        if (solo.outcomeType === "timed") {
            return this.getPlayerElapsedMs();
        }
        const score = this.getPlayerScore(player);
        return typeof score === "number" ? score : undefined;
    }

    /* eslint-disable @typescript-eslint/no-unused-vars -- default handleClick stub */
    public handleClick(
        move: string,
        row: number,
        col: number,
        piece?: string,
        ui?: IHandleClickUi,
    ): IClickResult {
        return {
            move,
            valid: false,
            message: i18next.t("apgames:validation._general.DEFAULT_HANDLER")
        };
    }
    /* eslint-enable @typescript-eslint/no-unused-vars */

    public undo(): GameBase {
        if (this.stack.length < 1) {
            throw new UserFacingError("INITIAL_UNDO", i18next.t("apgames:validation._general.INITIAL_UNDO"));
        }
        this.stack.pop();
        return this;
    }

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    public sidebarStatuses(isPartial: boolean, partialMove: string): IStatus[] {
        return [] as IStatus[];
    }

    public sidebarScores(): IScores[] {
        return [] as IScores[];
    }

    public turnModel(): TurnModel {
        return "sequential";
    }

    /** Who made the move that produced `stack[stackIndex]`? */
    protected plyActor(stackIndex: number): number {
        return defaultPlyActor(this, stackIndex);
    }

    protected plyFromStack(stackIndex: number): IGamePly {
        const state = this.stack[stackIndex];
        if (!state.hasOwnProperty("lastmove")) {
            throw new Error("No `lastmove` property found.");
        }
        return {
            actor: this.plyActor(stackIndex),
            move: state.lastmove as string,
            results: state._results !== undefined ? [...state._results] : [],
            stackIndex,
            round: 0,
            playOrder: 0,
        };
    }

    protected shouldCloseRound(roundPlies: IGamePly[], stackIndex: number): boolean {
        void stackIndex;
        return defaultShouldCloseRound(this, roundPlies);
    }

    public getPlies(): IGamePly[] {
        return walkStackPlies({
            stack: this.stack,
            numplayers: this.numplayers,
            plyFromStack: (stackIndex) => this.plyFromStack(stackIndex),
            shouldCloseRound: (roundPlies, stackIndex) => this.shouldCloseRound(roundPlies, stackIndex),
        });
    }

    protected buildRoundRow(roundPlies: IGamePly[]): IGameRound {
        const row: IGameRound = new Array(this.numplayers).fill(null);
        for (const ply of roundPlies) {
            const seatIdx = ply.actor - 1;
            if (seatIdx < 0 || seatIdx >= this.numplayers) {
                throw new Error(`Ply actor ${ply.actor} is out of range for ${this.numplayers} players.`);
            }
            const results = ply.results;
            let slot: string | IGameRoundSlot;
            if (ply.playOrder !== ply.actor) {
                slot = results.length > 0
                    ? { move: ply.move, sequence: ply.playOrder, result: [...results] }
                    : { move: ply.move, sequence: ply.playOrder };
            } else if (results.length > 0) {
                slot = { move: ply.move, result: [...results] };
            } else {
                slot = ply.move;
            }
            row[seatIdx] = slot;
        }
        return row;
    }

    public getRounds(): IGameRound[] {
        const plies = this.getPlies();
        const rounds: IGameRound[] = [];
        let currentRound = -1;
        let roundPlies: IGamePly[] = [];
        for (const ply of plies) {
            if (ply.round !== currentRound) {
                if (roundPlies.length > 0) {
                    rounds.push(this.buildRoundRow(roundPlies));
                }
                currentRound = ply.round;
                roundPlies = [];
            }
            roundPlies.push(ply);
        }
        if (roundPlies.length > 0) {
            rounds.push(this.buildRoundRow(roundPlies));
        }
        return rounds;
    }

    /**
     * Move-table presentation rows (UI). Gamerecord export uses {@link getRounds}.
     */
    public getMoveTableRounds(opts: IGetMoveTableRoundsOptions = {}): IGameRound[] {
        return getMoveTableRoundsForEngine(
            this,
            opts,
            (roundPlies) => this.buildRoundRow(roundPlies),
        );
    }

    /** Map move-table cell to stack path index (0-based), or null for empty seat. */
    public pathIndexForMoveTableCell(opts: IPathIndexForMoveTableCellOptions): number | null {
        return pathIndexForMoveTableCellImpl(this, opts);
    }

    /**
     * Result `type` values omitted from published gamerecord move-slot `result` arrays.
     * Default: `eog` and `winners` (header already carries outcome). Override when more types should be omitted.
     */
    protected recordExportExclude(): string[] {
        return ["eog", "winners"];
    }

    /** Strip excluded result types from round slots (does not change round count or seating). */
    protected filterRoundsForRecord(rounds: IGameRound[], exclude: string[]): IGameRound[] {
        return rounds.map((row) => row.map((slot) => {
            if (slot === null) {
                return null;
            }
            if (typeof slot === "string") {
                return slot;
            }
            const filtered = slot.result !== undefined
                ? slot.result.filter((obj) => !exclude.includes(obj.type))
                : [];
            if (slot.sequence !== undefined) {
                if (filtered.length > 0) {
                    return { move: slot.move, sequence: slot.sequence, result: filtered };
                }
                return { move: slot.move, sequence: slot.sequence };
            }
            if (filtered.length > 0) {
                return { move: slot.move, result: filtered };
            }
            return slot.move;
        }));
    }

    /** Drop trailing `null` seats — stride-shaped {@link getMoveList} rows omit them today. */
    protected compactExportRounds(rounds: IGameRound[]): IGameRound[] {
        return rounds.map((row) => {
            const copy: IGameRound = [...row];
            while (copy.length > 0 && copy[copy.length - 1] === null) {
                copy.pop();
            }
            return copy;
        });
    }

    public moveHistory(): string[][] {
        const moves: string[][] = [];
        for (let i = 1; i < this.stack.length; i += this.numplayers) {
            const round: string[] = [];
            for (let j = 0; j < this.numplayers; j++) {
                const idx = i + j;
                if (idx >= this.stack.length) {
                    break;
                }
                const state = this.stack[idx];
                if (! state.hasOwnProperty("lastmove")) {
                    throw new Error("No `lastmove` property found.");
                }
                round.push(state.lastmove as string);
            }
            moves.push(round);
        }
        return moves;
    }

    public moveHistoryWithSequence(): [number, string][][] {
        const moves: [number, string][][] = [];
        for (let i = 1; i < this.stack.length; i += this.numplayers) {
            const round: [number, string][] = [];
            for (let j = 0; j < this.numplayers; j++) {
                const idx = i + j;
                if (idx >= this.stack.length) {
                    break;
                }
                const state = this.stack[idx];
                if (! state.hasOwnProperty("lastmove")) {
                    throw new Error("No `lastmove` property found.");
                }
                const prevState = this.stack[idx - 1];
                if (! prevState.hasOwnProperty("currplayer")) {
                    throw new Error("You can't produce a move list with sequence numbers unless `currplayer` is defined in the move's state.");
                }
                round.push([prevState.currplayer as number, state.lastmove as string]);
            }
            moves.push(round);
        }
        return moves;
    }

    public resultsHistory(): APMoveResult[][] {
        const hist: APMoveResult[][] = [];
        for (const state of this.stack) {
            if ( (state._results !== undefined) && (state._results.length > 0) ) {
                hist.push([...state._results]);
            }
        }
        return hist;
    }

    private defaultVariantLabel(group: string | undefined): string {
        if (group === undefined) {
            return "";
        }
        const ctor = this.constructor as typeof GameBase;
        const uid = ctor.gameinfo.uid;
        const key = `apgames:variants.${uid}.#${group}.name`;
        return i18next.exists(key) ? i18next.t(key) : `Default ${group}`;
    }

    public getVariants(): string[] {
        // if ( (this.variants === undefined) || (this.variants.length === 0) ) {
        //     return undefined;
        // }
        const vars: string[] = [];
        const possibleVariants = this.allvariants();
        if (possibleVariants !== undefined) {
            const grpNames = possibleVariants.map(v => v.group).filter(g => g !== undefined) as string[];
            const groups = new Set<string>(grpNames);
            for (const v of this.variants) {
                const rec = possibleVariants.find(x => x.uid === v)!;
                if (rec !== undefined) {
                    // remove from the list of groups, if defined
                    if (rec.group !== undefined) {
                        groups.delete(rec.group);
                    }
                    if (rec.name !== undefined) {
                        vars.push(rec.name);
                    } else {
                        if (rec.uid.startsWith("#")) {
                            vars.push(this.defaultVariantLabel(rec.group));
                        } else {
                            vars.push(v);
                        }
                    }
                }
            }
            // Any groups that are not represented, insert the default
            groups.forEach(g => {
                const found = possibleVariants.find(v => v.uid === `#${g}`);
                if (found !== undefined) {
                    if (found.name !== undefined) {
                        vars.push(found.name);
                    } else {
                        vars.push(this.defaultVariantLabel(g));
                    }
                }
            });
        }
        return vars;
    }

    public getStartingPosition(): string {
        return "";
    }

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    public getPlayerScore(player: number): number | string | undefined {
        return undefined;
    }

    protected getPlayerResult(player: number): number | undefined {
        if (! this.gameover) {
            return undefined;
        }
        const solo = this.getSoloOutcomeMeta();
        if (solo !== undefined && this.numplayers === 1 && player === 1) {
            switch (solo.outcomeType) {
                case "binary": {
                    const passed = this.getBinaryPassed(player);
                    return passed ? 1 : 0;
                }
                case "graded": {
                    const gradeId = this.getPlayerGrade(player);
                    const tiers = this.getGradeTiers() ?? [];
                    const idx = tiers.findIndex((t) => t.id === gradeId);
                    return idx >= 0 ? idx : 0;
                }
                case "score":
                case "timed":
                    return this.getSoloArchiveScore(player);
            }
        }
        if (this.winner.includes(player)) {
            return 1;
        } else {
            return 0;
        }
    }

    protected getMoveList(): any[] {
        return this.compactExportRounds(
            this.filterRoundsForRecord(this.getRounds(), this.recordExportExclude()),
        );
    }

    // Check whether two moves with potentially different string representations are actually the same move.
    // For many games you can override this with just: return move1.toLowerCase().replace(/\s+/g, "") === move2.toLowerCase().replace(/\s+/g, "");
    protected sameMove(move1: string, move2: string): boolean {
        if (move2 === undefined || move2 === null || move2 === "") {
            return false;
        }
        move1 = move1.toLowerCase().replace(/\s+/g, "");
        if (move1 === move2.toLowerCase().replace(/\s+/g, ""))
            return true;
        if (this.specialMove(move1) || this.specialMove(move2))
            return false;
        if (this.lastmove?.toLowerCase().replace(/\s+/g, "") !== move1) {
            throw new Error(`To compare moves the current state must be the one after move1 was made ${move1} !== ${this.lastmove}`);
        }
        const cloned: GameBase = this.clone();
        cloned.stack.pop();
        cloned.load(-1);
        cloned.gameover = false;
        cloned.winner = [];
        cloned.move(move2, {trusted: true});
        const currPosition1 = _.omit(this.moveState(), ["lastmove", "_version", "_results", "_timestamp"]);
        const currPosition2 = _.omit(cloned.moveState(), ["lastmove", "_version", "_results", "_timestamp"]);
        const s1 = JSON.stringify(currPosition1, sortingReplacer);
        const s2 = JSON.stringify(currPosition2, sortingReplacer);
        return s1 === s2;
    }

    public randomMove(): string {
        const myself = this as unknown as { moves: () => string[] };
        if (typeof myself.moves !== "function") {
            throw new Error("This game does not support random moves because it does not implement the `moves()` method.");
        }
        const moves = myself.moves();
        return moves[Math.floor(Math.random() * moves.length)];
    }

    /** Structured chat: map a game seat to an actor ref (override for automated opponents). */
    public getChatActorRef(seat: number): ChatActorRef {
        return { kind: "seat", seat };
    }

    /**
     * Seat attributed to player-facing lines in a stack frame.
     * Override when results use `r.who` or simultaneous indexing instead of `currplayer - 1`.
     */
    public resolveChatSeat(r: APMoveResult, currplayer: number): number {
        void r;
        let seat = currplayer - 1;
        if (seat < 1) {
            seat = this.numplayers;
        }
        return seat;
    }

    /** Structured area/board label for a seat; resolved to a display string in front. */
    protected seatAreaLabel(
        seat: number,
        textKey: string,
        textParams?: ChatLogTextParamsInput,
    ): StructuredRenderLabel {
        const cleaned = textParams === undefined
            ? undefined
            : Object.fromEntries(
                Object.entries(textParams).filter((entry): entry is [string, string | number] => entry[1] !== undefined),
            );
        const label: StructuredRenderLabel = {
            textKey,
            actor: { kind: "seat", seat },
        };
        if (cleaned !== undefined && Object.keys(cleaned).length > 0) {
            label.textParams = cleaned;
        }
        return label;
    }

    /** Structured area/board label with no seat actor; resolved in front via i18n only. */
    protected neutralAreaLabel(
        textKey: string,
        textParams?: ChatLogTextParamsInput,
    ): StructuredRenderLabel {
        const cleaned = textParams === undefined
            ? undefined
            : Object.fromEntries(
                Object.entries(textParams).filter((entry): entry is [string, string | number] => entry[1] !== undefined),
            );
        const label: StructuredRenderLabel = {
            textKey,
            actor: { kind: "none" },
        };
        if (cleaned !== undefined && Object.keys(cleaned).length > 0) {
            label.textParams = cleaned;
        }
        return label;
    }

    /**
     * Whether a seat-owned stash/hand `pieces` area should use `veiled` in `render()`
     * (opponent supply when the viewer has a participant perspective).
     */
    protected stashAreaVeiled(seat: number, opts: IRenderOpts = {}): boolean {
        if (opts.omniscient === true) {
            return false;
        }
        const v = opts.perspective;
        if (v === undefined || v < 1 || v > this.numplayers) {
            return false;
        }
        return seat !== v;
    }

    /** Structured sidebar status value for a seat (display name only). */
    protected seatStatusValue(seat: number): StructuredRenderLabel {
        return this.seatAreaLabel(seat, "apgames:status._player");
    }

    /** Sidebar cell: one glyph from the sheet (`renderSheetGlyph`). */
    protected statusSheetGlyph(name: string, colour: ColourResolvable): SidebarSheetGlyph {
        return { kind: "sheet", name, colour };
    }

    /** Sidebar cell: full legend entry (`renderLegendGlyph`), e.g. decktet `Card.toGlyph()`. */
    protected statusLegendGlyph(entry: LegendEntry): SidebarLegendGlyph {
        return { kind: "legend", entry };
    }

    /** Stash row: sheet glyph (alias of {@link statusSheetGlyph}). */
    protected stashSheetGlyph(name: string, colour: ColourResolvable): SidebarSheetGlyph {
        return this.statusSheetGlyph(name, colour);
    }

    /** Stash row: legend entry (alias of {@link statusLegendGlyph}). */
    protected stashLegendGlyph(entry: LegendEntry): SidebarLegendGlyph {
        return this.statusLegendGlyph(entry);
    }

    protected pushSeatChatLine(
        lines: ChatLogLine[],
        seat: number,
        textKey: string,
        textParams: ChatLogTextParamsInput = {},
    ): void {
        const merged: ChatLogTextParamsInput = { ...textParams, player: chatPlayerToken(seat) };
        const cleaned = Object.fromEntries(
            Object.entries(merged).filter((entry): entry is [string, string | number] => entry[1] !== undefined),
        );
        lines.push({
            actor: this.getChatActorRef(seat),
            textKey,
            textParams: cleaned,
        });
    }

    protected pushNeutralChatLine(
        lines: ChatLogLine[],
        textKey: string,
        textParams?: ChatLogTextParamsInput,
    ): void {
        const line: ChatLogLine = {
            actor: { kind: "none" },
            textKey,
        };
        if (textParams !== undefined) {
            const cleaned = Object.fromEntries(
                Object.entries(textParams).filter((entry): entry is [string, string | number] => entry[1] !== undefined),
            );
            if (Object.keys(cleaned).length > 0) {
                line.textParams = cleaned;
            }
        }
        lines.push(line);
    }

    /** Map serialized `eog.reason` tokens to `gameApresultsEn.EOG` catalog leaves when normalization is not enough. */
    protected eogReasonAliases(): Record<string, string> {
        return {};
    }

    /**
     * Game-specific EOG chat line (seat params, branching). When undefined, {@link defaultEogChatLine} runs.
     */
    protected eogChatLineOverride(r: Extract<APMoveResult, { type: "eog" }>, ctx: ChatLogCollectContext): ChatLogLine | undefined {
        void r;
        void ctx;
        return undefined;
    }

    protected defaultEogChatLine(r: Extract<APMoveResult, { type: "eog" }>): ChatLogLine {
        const uid = (this.constructor as typeof GameBase).gameinfo.uid;
        const { textKey, textParams } = resolveEogCatalogKey(
            uid,
            r.reason,
            this.eogReasonAliases(),
            (key) => i18next.exists(key),
        );
        const line: ChatLogLine = {
            actor: { kind: "none" },
            textKey,
        };
        if (textParams !== undefined) {
            line.textParams = textParams;
        }
        return line;
    }

    protected buildEogChatLogLine(r: Extract<APMoveResult, { type: "eog" }>, ctx: ChatLogCollectContext): ChatLogLine {
        const override = this.eogChatLineOverride(r, ctx);
        if (override !== undefined) {
            return override;
        }
        return this.defaultEogChatLine(r);
    }

    protected collectEogChatLogLine(lines: ChatLogLine[], r: Extract<APMoveResult, { type: "eog" }>, ctx: ChatLogCollectContext): boolean {
        lines.push(this.buildEogChatLogLine(r, ctx));
        return true;
    }

    /** Structured EOG line for the terminal stack frame (game-over UI). */
    public eogChatLogLine(players: string[] = []): ChatLogLine | undefined {
        for (let i = this.stack.length - 1; i >= 0; i--) {
            const state = this.stack[i];
            if (state._results === undefined || state._results.length === 0) {
                continue;
            }
            const eog = state._results.find((res) => res.type === "eog");
            if (eog === undefined) {
                continue;
            }
            const currplayer = state.currplayer as number;
            const ctx: ChatLogCollectContext = {
                results: state._results,
                currplayer,
                defaultSeat: this.resolveChatSeat(state._results[0], currplayer),
                players,
            };
            return this.buildEogChatLogLine(eog as Extract<APMoveResult, { type: "eog" }>, ctx);
        }
        return undefined;
    }

    public formatEogSummary(players: string[] = [], t: (key: string, params?: Record<string, unknown>) => string): string | undefined {
        const line = this.eogChatLogLine(players);
        if (line === undefined) {
            return undefined;
        }
        return formatChatLogLine(line, players, t);
    }

    /**
     * 1-based seat for the primary `{{player}}` param on the terminal EOG catalog line
     * (completed-game indexes, list “how ended”). Default: sole winner when present.
     * Override when copy names a different seat (e.g. Yonkoma crosscut loser).
     */
    public eogSubjectSeat(): number | undefined {
        return this.winner.length > 0 ? this.winner[0] : undefined;
    }

    /**
     * Emit structured chat for one result. Return true when handled.
     * Games override alongside or instead of legacy {@link chat}.
     */
    public collectChatLogLine(lines: ChatLogLine[], r: APMoveResult, ctx: ChatLogCollectContext): boolean {
        const seat = ctx.defaultSeat;
        switch (r.type) {
            case "move":
                if (r.what === undefined) {
                    this.pushSeatChatLine(lines, seat, "apresults:_general.MOVE.nowhat", { from: r.from, to: r.to });
                } else {
                    this.pushSeatChatLine(lines, seat, "apresults:_general.MOVE.complete_what", {
                        what: r.what, from: r.from, to: r.to,
                    });
                }
                return true;
            case "place":
                if (r.what === undefined) {
                    this.pushSeatChatLine(lines, seat, "apresults:_general.PLACE.nowhat", { where: r.where });
                } else {
                    this.pushSeatChatLine(lines, seat, "apresults:_general.PLACE.complete", {
                        what: r.what, where: r.where,
                    });
                }
                return true;
            case "pass":
                this.pushSeatChatLine(lines, seat, "apresults:_general.PASS.simple", {});
                return true;
            case "button":
            case "take-button":
                this.pushSeatChatLine(lines, seat, "apresults:_general.BUTTON.default", {});
                return true;
            case "play-second":
                this.pushSeatChatLine(lines, seat, "apresults:_general.PLAYSECOND.default", {});
                return true;
            case "komi":
                this.pushSeatChatLine(lines, seat, "apresults:_general.KOMI.default", { value: r.value });
                return true;
            case "flip":
                this.pushSeatChatLine(lines, seat, "apresults:_general.FLIP.default", { where: r.where, revealed: r.revealed });
                return true;
            case "reclaim":
                this.pushNeutralChatLine(lines, "apresults:_general.RECLAIM.noperson", { what: r.what });
                return true;
            case "capture":
                if (r.where === undefined) {
                    if (r.what === undefined) {
                        this.pushNeutralChatLine(lines, "apresults:_general.CAPTURE.minimal");
                    } else {
                        this.pushNeutralChatLine(lines, "apresults:_general.CAPTURE.noperson.nowhere_what", { what: r.what });
                    }
                } else if (r.what === undefined) {
                    this.pushNeutralChatLine(lines, "apresults:_general.CAPTURE.noperson.nowhat", { where: r.where });
                } else {
                    this.pushNeutralChatLine(lines, "apresults:_general.CAPTURE.noperson.simple", {
                        what: r.what, where: r.where,
                    });
                }
                return true;
            case "bearoff":
                this.pushSeatChatLine(lines, seat, "apresults:_general.BEAROFF.complete", {
                    count: parseInt(r.what!, 10), from: r.from,
                });
                return true;
            case "promote":
                this.pushNeutralChatLine(lines, "apresults:mchess.PROMOTE.default", { into: r.to });
                return true;
            case "orient":
                this.pushSeatChatLine(lines, seat, "apresults:_general.ORIENT.nowhat", {
                    facing: r.facing, where: r.where,
                });
                return true;
            case "add":
                if (r.num === undefined) {
                    this.pushSeatChatLine(lines, seat, "apresults:_general.ADD.nonum", { where: r.where });
                } else {
                    this.pushSeatChatLine(lines, seat, "apresults:_general.ADD.add", { count: r.num, where: r.where });
                }
                return true;
            case "remove":
                if (r.num === undefined) {
                    this.pushSeatChatLine(lines, seat, "apresults:_general.REMOVE.nonum", { count: r.num, where: r.where });
                } else {
                    this.pushSeatChatLine(lines, seat, "apresults:_general.REMOVE.remove", { count: r.num, where: r.where });
                }
                return true;
            case "claim":
                this.pushSeatChatLine(lines, seat, "apresults:_general.CLAIM.default", { where: r.where });
                return true;
            case "eog":
                return this.collectEogChatLogLine(lines, r as Extract<APMoveResult, { type: "eog" }>, ctx);
            case "resigned": {
                const rname = this.resolveChatPlayerName(r.player, ctx.players);
                this.pushNeutralChatLine(lines, "apresults:_general.RESIGN.default", { player: rname });
                return true;
            }
            case "timeout": {
                const tname = this.resolveChatPlayerName(r.player, ctx.players);
                this.pushNeutralChatLine(lines, "apresults:_general.TIMEOUT.default", { player: tname });
                return true;
            }
            case "drawagreed":
                this.pushNeutralChatLine(lines, "apresults:_general.DRAWAGREED.default");
                return true;
            case "gameabandoned":
                this.pushNeutralChatLine(lines, "apresults:_general.ABANDONED.default");
                return true;
            case "winners": {
                const names: string[] = [];
                for (const w of r.players) {
                    names.push(this.resolveChatPlayerName(w, ctx.players));
                }
                if (r.players.length === 0) {
                    this.pushNeutralChatLine(lines, "apresults:_general.WINNERSNONE.default");
                } else {
                    this.pushNeutralChatLine(lines, "apresults:_general.WINNERS", {
                        count: r.players.length,
                        winners: names.join(", "),
                    });
                }
                return true;
            }
            default:
                return false;
        }
    }

    protected resolveChatPlayerName(seat: number, players: string[]): string {
        if (seat <= players.length && players[seat - 1] !== undefined && players[seat - 1].length > 0) {
            return players[seat - 1];
        }
        return chatPlayerToken(seat);
    }

    public chatLogEntries(players: string[] = []): ChatLogEntry[] {
        const entries: ChatLogEntry[] = [];
        for (const state of this.stack) {
            if (state._results !== undefined && state._results.length > 0) {
                const lines: ChatLogLine[] = [];
                const currplayer = state.currplayer as number;
                const defaultSeat = this.resolveChatSeat(state._results[0], currplayer);
                const ctx: ChatLogCollectContext = {
                    results: state._results,
                    currplayer,
                    defaultSeat,
                    players,
                };
                for (const r of state._results) {
                    this.collectChatLogLine(lines, r, ctx);
                }
                if (state._results.find((res) => res.type === "deltaScore") !== undefined) {
                    if ("scores" in state && !this.getFlags().includes("simultaneous")) {
                        this.pushSeatChatLine(lines, defaultSeat, "apresults:_general.SCORE_REPORT.default", {
                            score: (state.scores as number[])[defaultSeat - 1],
                        });
                    }
                }
                entries.push({
                    timestamp: (state._timestamp && new Date(state._timestamp).toISOString()) || "unknown",
                    lines,
                });
            }
        }
        return entries;
    }

    /**
     * @deprecated Legacy per-result hook; no longer used — implement {@link collectChatLogLine} instead.
     */
    public chat(node: string[], player: string, results: APMoveResult[], r: APMoveResult, players: string[] = []): boolean {
        void node;
        void player;
        void results;
        void r;
        void players;
        return false;
    }

    public chatLog(players: string[]): string[][] {
        return formatChatLogEntryNodes(
            this.chatLogEntries(players),
            players,
            (key, params) => i18next.t(key, params),
        );
    }

    /** Frozen stride shim — zips {@link moveHistory} with {@link resultsHistory}. Prefer {@link recordExportExclude} + default {@link getMoveList}. */
    protected getMovesAndResults(exclude: string[] = []): any[] {
        const moves = this.moveHistory();
        const moveCount = moves.map((x) => { return x.length; }).reduce((a, b) => { return a + b; });
        const results = this.resultsHistory();
        if (moveCount !== results.length) {
            throw new Error(`The list of moves and list of results are not the correct length.\nMoves: ${moveCount}, Results: ${results.length}\nFirst move: ${moves[0].join("|")}, First result: ${JSON.stringify(results[0])}\nLast move: ${moves[moves.length - 1].join("|")}, Last result: ${JSON.stringify(results[results.length - 1])}`);
        }
        const combined = [];
        for (let i = 0; i < moves.length; i++) {
            const node = [];
            for (let j = 0; j < this.numplayers; j++) {
                if (moves[i].length >= j + 1) {
                    const move = moves[i][j];
                    const result = results[(i * this.numplayers) + j];
                    const filtered = result.filter((obj) => {
                        return ! exclude.includes(obj.type);
                    });
                    if (filtered.length > 0) {
                        node.push({
                            move,
                            result: filtered
                        });
                    } else {
                        node.push(move);
                    }
                }
            }
            combined.push(node);
        }
        return combined;
    }

    /** Frozen stride shim — zips {@link moveHistoryWithSequence} with {@link resultsHistory}. */
    protected getMovesAndResultsWithSequence(exclude: string[] = []): any[] {
        const moves = this.moveHistoryWithSequence();
        const moveCount = moves.map((x) => { return x.length; }).reduce((a, b) => { return a + b; });
        const results = this.resultsHistory();
        if (moveCount !== results.length) {
            throw new Error(`The list of moves and list of results are not the correct length.\nMoves: ${moveCount}, Results: ${results.length}\nFirst move: ${moves[0].join("|")}, First result: ${JSON.stringify(results[0])}\nLast move: ${moves[moves.length - 1].join("|")}, Last result: ${JSON.stringify(results[results.length - 1])}`);
        }
        const combined = [];
        for (let i = 0; i < moves.length; i++) {
            const node = [];
            for (let j = 0; j < this.numplayers; j++) {
                if (moves[i].length >= j + 1) {
                    const move = moves[i][j];
                    const result = results[(i * this.numplayers) + j];
                    const filtered = result.filter((obj) => {
                        return ! exclude.includes(obj.type);
                    });
                    if (filtered.length > 0) {
                        node.push({
                            sequence: move[0],
                            move: move[1],
                            result: filtered
                        });
                    } else {
                        node.push({
                            sequence: move[0],
                            move: move[1]
                        });
                    }
                }
            }
            combined.push(node);
        }
        return combined;
    }

    public genRecord(data: IRecordDetails): APGameRecord | undefined {
        if (! this.gameover) {
            return undefined;
        }

        let startDate = new Date(this.stack[0]._timestamp);
        let endDate = new Date(this.stack[this.stack.length - 1]._timestamp);
        if (data.dateStart !== undefined) {
            startDate = data.dateStart;
        }
        if (data.dateEnd !== undefined) {
            endDate = data.dateEnd;
        }

        const gameinfo = Object.getPrototypeOf(this).constructor.gameinfo as APGamesInformation;
        const rec: APGameRecord = {
            header: {
                game: {
                    name: gameinfo.name,
                    variants: this.getVariants()
                },
                event: data.event,
                round: data.round,
                site: {
                    name: "Abstract Play",
                    gameid: data.uid
                },
                "date-start": startDate.toISOString(),
                "date-end": endDate.toISOString(),
                "date-generated": new Date().toISOString(),
                // This exception is here because the type requires 1+ entries
                // but here at initialization, we can't.
                players: []
            },
                        moves: this.getMoveList()
        };
        if ( (data.unrated !== undefined) && (data.unrated) ) {
            rec.header.unrated = data.unrated;
        }
        if ( (data.pied !== undefined) && (data.pied) ) {
            rec.header["pie-invoked"] = true;
        }

        if (gameinfo.flags?.includes("random-start")) {
            rec.header.startingPosition = this.getStartingPosition();
        }

        const solo = this.getSoloOutcomeMeta();
        if (solo !== undefined && this.numplayers === 1) {
            const direction = soloScoreDirection(solo);
            rec.header["outcome-type"] = solo.outcomeType;
            rec.header["score-direction"] = direction;
            if (solo.scoreLabel !== undefined) {
                rec.header["score-label"] = solo.scoreLabel;
            }
            const challengeSeed = this.getChallengeSeed();
            if (challengeSeed !== undefined) {
                rec.header["challenge-seed"] = challengeSeed;
            }
        }

        for (let i = 0; i < data.players.length; i++) {
            let result = this.getPlayerResult(i + 1);
            if (result === undefined) {
                result = -Infinity;
            }
            const playerEntry: Record<string, unknown> = {
                name: data.players[i].name,
                userid: data.players[i].uid,
                is_ai: data.players[i].isai,
                score: this.getSoloArchiveScore(i + 1) ?? this.getPlayerScore(i + 1),
                result,
            };
            if (solo !== undefined && this.numplayers === 1 && i === 0) {
                if (solo.outcomeType === "binary") {
                    const passed = this.getBinaryPassed(i + 1);
                    if (passed !== undefined) {
                        playerEntry.passed = passed;
                    }
                }
                if (solo.outcomeType === "graded") {
                    const grade = this.getPlayerGrade(i + 1);
                    if (grade !== undefined) {
                        playerEntry.grade = grade;
                    }
                }
            }
            rec.header.players.push(playerEntry as (typeof rec.header.players)[number]);
        }

        rec.header["turn-model"] = this.turnModel();

        return rec;
    }

    // This method is just to help generate the move list when serialize is overwritten and expensive
    public cheapSerialize(opts?: {strip?: boolean, player?: number}): string {
        return JSON.stringify(this.state(opts), replacer);
    }

    public serialize(opts?: {strip?: boolean, player?: number}): string {
        return this.cheapSerialize(opts);
    }

    public botContext(): null|Record<string, any> {
        return null;
    }

    public getButtons(): ICustomButton[] {
        return [];
    }

    public getCustomRotation(): number|undefined {
        return undefined;
    }

    // compares the most recent state to all previous states and returns
    // the number of times the state has been repeated
    // Provide a dictionary of the properties to check in the state, and the
    // instances of that property to check for occurence in the stack.
    public stateCount(toCheck: Map<string, any>): number {
        const stack = [...this.stack];
        let count = 0;
        // If any of the keys of toCheck does not exist in the state, throw an error
        for (const key of toCheck.keys()) {
            if (!stack[0].hasOwnProperty(key)) {
                throw new Error(`The key ${key} does not exist in the state.`);
            }
        }
        const srcStr = JSDstringify(toCheck, { replacer: sortingReplacer });
        for (const state of stack) {
            const test = new Map<string, any>();
            for (const key of toCheck.keys()) {
                                test.set(key, state[key]);
            }
            const otherStr = JSDstringify(test, { replacer: sortingReplacer });
            if (srcStr === otherStr) {
                count++;
            }
        }
        return count;
    }
}

export abstract class GameBaseSimultaneous extends GameBase {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    public isEliminated(id: number): boolean {
        return false;
    }

    public currplayer = undefined;

    public turnModel(): TurnModel {
        return "simultaneous";
    }

    public getPlies(): IGamePly[] {
        return buildSimultaneousPlies(this);
    }

    public getRounds(): IGameRound[] {
        return buildSimultaneousRounds(this);
    }

    /** Keep full seating width — trailing nulls are eliminated seats, not padding. */
    protected compactExportRounds(rounds: IGameRound[]): IGameRound[] {
        return rounds;
    }
}

export abstract class GameBaseSkipTurn extends GameBase {
    public turnModel(): TurnModel {
        return "skip-turn";
    }

    /** Whether `seat` (1-based) may act at the pre-move state for `stack[stackIndex]`. */
    protected abstract isSeatActive(seat: number, stackIndex: number): boolean;

    protected shouldCloseRound(roundPlies: IGamePly[], stackIndex: number): boolean {
        return skipTurnShouldCloseRound(this, roundPlies, stackIndex);
    }

    protected buildRoundRow(roundPlies: IGamePly[]): IGameRound {
        const row = super.buildRoundRow(roundPlies);
        if (roundPlies.length === 0) {
            return row;
        }
        const stackIndex = roundPlies[roundPlies.length - 1]!.stackIndex;
        const actorsInRound = new Set(roundPlies.map((ply) => ply.actor));
        for (let seat = 1; seat <= this.numplayers; seat++) {
            if (actorsInRound.has(seat)) {
                continue;
            }
            if (!this.isSeatActive(seat, stackIndex)) {
                row[seat - 1] = null;
            }
        }
        return row;
    }

    /** Keep full seating width — trailing nulls are inactive seats, not padding. */
    protected compactExportRounds(rounds: IGameRound[]): IGameRound[] {
        return rounds;
    }
}

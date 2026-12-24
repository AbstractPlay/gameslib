# Game object

Every game is a class extending one of the `GameBase` hierarchy:

| Base class | `turnModel()` | When to use |
|------------|---------------|-------------|
| `GameBase` | `"sequential"` | Default — one stack entry per ply; turns advance in seat order |
| `GameBaseSimultaneous` | `"simultaneous"` | One stack entry per round; `lastmove` is comma-split per seat (Pigs, Entropy, …) |
| `GameBaseSkipTurn` | `"skip-turn"` | Inactive seats skipped in turn order; `null` in export for eliminated players (Armadas, Homeworlds) |
| `GameBaseSequenced` | `"sequenced"` | Seat may act **multiple times** before the cycle completes; sparse one-row-per-ply export (optional sugar — see mixin hooks) |

See **[Creating games — Choosing a base class](/gameslib/creating-games/#choosing-a-base-class)** for a decision guide and worked examples.

## Required abstract methods

| Method | Purpose |
|--------|---------|
| `move(m, opts?)` | Apply a move string; return updated game |
| `render(opts?)` | Return `APRenderRep` (or array) for the renderer |
| `state(opts?)` | Return `IAPGameState` snapshot |
| `load(idx)` | Load stack position (default: latest) |
| `clone()` | Deep copy |
| `moveState()` | Snapshot for pushing onto stack (protected) |

`GameBaseSkipTurn` also requires `isSeatActive(seat, stackIndex)` — whether a 1-based seat may act at the pre-move state for `stack[stackIndex]`.

### Mixin hooks (`plyActor`, `shouldCloseRound`)

All bases inherit overridable hooks from `GameBase` (implemented in `_turn-plies.ts` and base `getRounds()`). Override these when turn structure is **not** strict round-robin but you are **not** using skip-turn nulls or simultaneous comma-moves:

| Hook | Default behaviour |
|------|-------------------|
| `plyActor(stackIndex)` | Actor = `stack[stackIndex - 1].currplayer` |
| `shouldCloseRound(roundPlies, stackIndex)` | Close every `numplayers` plies (every ply when `numplayers === 1`) |
| `getRounds()` | Pack plies into `numplayers`-wide rows via `buildRoundRow` |
| `compactExportRounds()` | Trim trailing `null` seats per row (sequential export) |

**`GameBaseSequenced`** sets `turnModel()` → `"sequenced"`, uses seat-cycle `shouldCloseRound`, sparse `getRounds()` (one row per ply), and skips trailing-null compaction. See **[Sequenced turn model](/gameslib/sequenced-turn-model/)** for a full example (duplicate actions per round, round-close rules, Frogger `refills`).

**[Frogger](https://play.abstractplay.com/games/frogger)** (`refills` variant) is migrating to this model; shipped code still uses legacy stack `skipto` via [`_turn-sequenced-skipto.ts`](/gameslib/src/games/_turn-sequenced-skipto.ts). See **[Sequenced turn model](/gameslib/sequenced-turn-model/)** for the target refactor shape.

Do **not** override `moveHistory()` for export fixes — bots and legacy tests depend on the frozen stride shape.

### Move table presentation (`getMoveTableRounds`)

**Gamerecord export** stays on **`getRounds()`** / **`getMoveList()`** — do not change those shapes for UI convenience.

For round-grid move trees (sequenced, simultaneous, skip-turn), clients call:

| API | Role |
|-----|------|
| `getMoveTableRounds({ density?, pathLength? })` | Rows for the UI; `density` is `compact` (default) or `sparse` |
| `pathIndexForMoveTableCell({ density, model, useRoundGrid, … })` | Map a grid cell to exploration path index |

**Defaults on `GameBase`:**

- **Sequential** — same as `getRounds()` (front uses stride layout; this API is unused).
- **Simultaneous** or **more than one ply per `stackIndex`** (wire-expanded export, e.g. Thricewise) — always `getRounds()`; compact packing is not applied.
- **Sequenced** — `sparse` → sparse `getRounds()`; `compact` → `packPliesForMoveTable(getPlies(), …)` (seat cycles merge; duplicate `actor` in one round stays one row per ply).

Helpers (`packPliesForMoveTable`, `moveTableRoundsFromExplorationPath`, `resolveMoveTableRounds`) live in [`_turn-move-table.ts`](/gameslib/src/games/_turn-move-table.ts). Override `getMoveTableRounds` only when QA shows the generic branch is wrong for a specific game.

## State shape (`IAPGameState`)

```ts
{
  game: string;        // uid
  numplayers: number;
  variants: string[];  // active variant uids — see [Variants](/gameslib/variants/)
  gameover: boolean;
  winner: number[];
  stack: IIndividualState[];
}
```

You typically don't need to alter `IAPGameState`, but if there is game-wide information you need to store (information that doesn't change move to move), this is the most efficient place to store it.

Each `IIndividualState` requires `_version`, `_results`, `_timestamp`. The rest is up to the game itself. It's really up to the developer how they want to structure things. As long as the game code will correctly hydrate a saved state, you're good.

## Provided by `GameBase`

Serialization: `serialize()`, `undo()`, `resign()`, `timeout()`, `draw()`, `abandoned()`.

Override **`winnersAfterWithdrawal(withdrawingPlayer, reason)`** when resign or timeout should not treat every other seat as a co-winner (for example, eliminated or shipless seats in a multi-player elimination game). Return `undefined` to keep the default behaviour. Use **`withdrawalWinnersAmongContenders(withdrawingPlayer, inContention)`** when the rule is “drop seats that fail `inContention`; sole survivor wins, otherwise co-win among contenders only.”

**Flags:** `getFlags()` returns effective flags for this session (variant and player-count aware). Override `static resolveFlags(context)` on the game class when flags depend on context. See [Flags](/gameslib/flags/). Session capability (`getFlags()` includes `pie` / `pie-even`) is separate from turn phase (`isPieTurn()`, `isKomiTurn()` on individual games).

UI: `handleClick()`, `moves()`, `validateMove()`, `sidebarStatuses()`, `sidebarScores()`, `getButtons()` (when flagged). Sidebar status/score labels use structured `RenderLabel` objects (`seatStatusValue()`, `neutralAreaLabel()`); front resolves them at display time. See **[Structured render labels](/gameslib/structured-render-labels/#sidebar-status)**.

History and records: `moveHistory()`, `getPlies()`, `getRounds()`, `recordExportExclude()`, `resultsHistory()`, `chatLog()`, `chat()`, `genRecord()`.

## Turn model and record export

There are two related layers:

1. **Canonical turn structure** — `getPlies()` / `getRounds()` walk the stack with ply-correct round boundaries. Slots include full `_results` (no export filtering).
2. **Published gamerecord** — `genRecord().moves` comes from the export pipeline below.

```mermaid
flowchart LR
  GP[getPlies]
  GR[getRounds]
  RE[recordExportExclude]
  FR[filterRoundsForRecord]
  CE[compactExportRounds]
  GML[getMoveList / genRecord.moves]
  GP --> GR
  GR --> FR
  RE --> FR
  FR --> CE
  CE --> GML
```

### `getPlies()` and `getRounds()`

- **`getPlies()`** — flat list of plies with `actor`, `move`, `results`, `round`, `playOrder`, `stackIndex`.
- **`getRounds()`** — seating-indexed rows (`IGameRound`), one entry per player seat per round. A slot is a move string, `{ move, result? }`, `{ move, sequence, result? }`, or `null` when that seat did not act (eliminated / inactive).

Simultaneous and skip-turn games keep **full row width** (including `null` columns); sequential games may trim trailing `null` seats in export only.

### Move table presentation (`getMoveTableRounds`)

**Gamerecord export** uses `getRounds()` (for `GameBaseSequenced`, sparse one row per ply). The **live / playground move tree** may use **compact** rows (one seating-indexed row per logical `round` when each seat acts at most once per round).

- **`getMoveTableRounds({ density?: "compact" | "sparse", pathLength?: number })`** — UI rows; does not change `getMoveList()` / `genRecord()`.
- **`pathIndexForMoveTableCell(...)`** — maps a table cell to a 0-based stack path index.
- Helpers in `_turn-move-table.ts` (`packPliesForMoveTable`, `moveTableRoundsFromExplorationPath`, …) are exported from the package for clients that build exploration trees.

When a stack frame expands to **multiple plies** (simultaneous wire, Thricewise select, …), compact density still uses **`getRounds()`** (stack-indexed rows).

### `recordExportExclude()`

Override this protected hook to control which `_results.type` values are **stripped from published move slots** in `genRecord().moves`. It does **not** change `getRounds()` — only the export copy.

**Default** (no override needed for most games):

```ts
protected recordExportExclude(): string[] {
    return ["eog", "winners"];
}
```

`eog` and `winners` are already in the gamerecord header; omitting them from per-move `result` arrays avoids duplication.

**When to override:** your game previously used `getMoveList()` → `getMovesAndResults([...exclude])` to hide annotation types from the published record (e.g. per-move `move`, `place`, `capture` objects that duplicate the move string). Copy the **same type list** into `recordExportExclude()` — do **not** override `getMoveList()`.

Example (Volcano — omits move annotations from export):

```ts
protected recordExportExclude(): string[] {
    return ["move", "eog", "winners"];
}
```

Example (Tablero — several annotation types):

```ts
protected recordExportExclude(): string[] {
    return ["place", "take", "pass", "eog", "winners"];
}
```

**Do not override `getMoveList()`** for export filtering. The default implementation is:

```ts
protected getMoveList(): any[] {
    return this.compactExportRounds(
        this.filterRoundsForRecord(this.getRounds(), this.recordExportExclude()),
    );
}
```

Only override `getMoveList()` if export row **shape** must differ from `getRounds()` after filtering (rare; Armadas 3+ used to be an example — now handled by `GameBaseSkipTurn` + `buildRoundRow`).

### `genRecord()` header

`genRecord()` sets `header["turn-model"]` from `turnModel()` (Phase 4). Values: `sequential`, `simultaneous`, `sequenced`, `skip-turn`. Recranks and stats consumers use this to replay sequenced/skip-turn rounds and count null-aware move totals; legacy records without the header keep stride replay and `rec.moves.length`.

### `moveHistory()` (frozen)

Legacy stride-based grouping (`i += numplayers`). Still used by bots, AiAi, and some golden tests. **Not** the source for `genRecord().moves` after the Phase 1b export pipeline.

Do not override `moveHistory()` to fix record export — use `getRounds()` / `recordExportExclude()` instead.

### `getMovesAndResults()` (deprecated for export)

Frozen stride shim for old code paths. New games should not call it. Migrating games: replace `getMoveList() { return this.getMovesAndResults([...]); }` with `recordExportExclude()` only.

## `IRenderOpts`

Optional `render()` arguments: `perspective`, `altDisplay` (legacy single uid), `altDisplays` (active toggle uids), `hideLayer`. Use `hasDisplay(opts, uid)` inside `render()` instead of branching on `altDisplay` alone. See **[Alternative displays](/gameslib/displays/)**. Games with `stacking-expanding` pass click coordinates through render options.

`render()` may return a single `APRenderRep`, an array of reps (frame stack), or an `APRenderComposite` for multi-board SVGs. Composite games should use stable `panels[].id` values for routing.

`handleClick(move, row, col, piece?, ui?)` — optional **`ui`** (`IHandleClickUi`: `panelId` for composite `boardClick`, `board` as **`IClickBoardContext`** with `boardStyle`, `width`, `height`, optional **`inputMode`** as the player-selected uid from **`gameinfo.inputModes`**) describes client context for the click. Pass **`ui.board`** from the drawn `APRenderRep` when alternative displays change `board.style`. **Input mode** is separate from **alternative displays**: displays change render output; input mode (when declared) selects click semantics. Clients should pass **`ui.inputMode`** whenever the game lists input modes; engines with no `inputModes` omit it and may ignore it until they opt in. Games that ignore layout may omit **`ui`**.

### Render labels

Area and board `label` fields may be plain strings or structured `RenderLabel` objects (`textKey`, optional `textParams`, optional `actor`). Use **`seatAreaLabel(seat, textKey)`** on `GameBase` for player-owned pieces areas; front resolves usernames and i18n at draw time. Full guide: **[Structured render labels](/gameslib/structured-render-labels/)**.

## `IClickResult`

Returned by `handleClick`: `valid`, `message`, `move`, optional `complete` and `canrender`. Same `complete` semantics as `validateMove` (below).

### `handleClick` and `validateMove`

**`validateMove(m)` is the authoritative validation path.** Front, lab, and designer logic classify partial vs full applies, “Complete move,” and exploration persistence from **`validateMove` on the move string**, not from ad hoc fields on the last click payload.

`handleClick` should stay thin: interpret the click (update staging if needed), choose the resulting move string, then return **`validateMove`’s result for that string** with `move` set to the wire value. Do **not** override `complete`, `canrender`, or `message` after validation unless the string you validate is not the string you return (avoid that — validate the string you emit).

`move()` and other helpers should call `validateMove` the same way. A game is wrong if `handleClick` reports `complete: 0` while `validateMove` on `result.move` returns `complete: 1`, or the reverse.

## `validateMove` and `complete`

`validateMove(m)` returns `IValidationResult`. When `valid` is true, `complete` tells the UI whether the move box holds a submittable turn and whether more clicks are expected.

| `complete` | Meaning for players / UI | `move(m)` without `partial` |
|------------|---------------------------|-----------------------------|
| **`1`** | Turn is finished. No further human input is possible or required. Auto-commit is appropriate. | Must succeed (subject to failsafe / `moves()` checks). |
| **`0`** | The string is already a **legal finished move**, but the game **optionally** allows more input before commit (player may stop or extend). | Must succeed. |
| **`-1`** | **Not** a finished move. More **required** input before submit. | Must fail. |

### Required vs optional continuation

The common mistake is treating **`-1`** and **`0`** as “incomplete vs complete.” Both can describe in-progress building in the move box; the distinction is whether the current string is already a **legal full turn**:

- **Mandatory** follow-up (compound turn with required second leg, mandatory suffix on the move string, half-built ordo, and similar) → **`complete: -1`** until the canonical string is complete, then **`1`**.
- **Optional** follow-up (player may submit now or add an optional extra step that the rules allow them to skip) → **`complete: 0`** when the base move is legal; **`1`** only after they decline or finish the optional step, per game design.

Do **not** use **`0`** for prefixes that `move()` would reject. Do **not** use **`-1`** when `move(m)` would already accept the string and the only remaining input is optional.

### `canrender` and `partial`

Setting `canrender: true` (or `complete` **`0`** / **`1`**, which imply it) signals that `move(m, { partial: true })` may update the board for previews. For **`complete: -1`**, games may still set `canrender` when a partial apply helps the UI; game logic must not depend on the flag.

Contract source: [`IValidationResult` in `_base.ts`](/gameslib/src/games/_base.ts) JSDoc.

## Example games

- **[Complica](https://play.abstractplay.com/games/complica)** — full `GameBase` lifecycle; default `recordExportExclude()`
- **[Volcano](https://play.abstractplay.com/games/volcano)** — `recordExportExclude()` omits `move` annotations from export
- **[Homeworlds](https://play.abstractplay.com/games/homeworlds)** — `GameBaseSkipTurn`; `null` export slots for eliminated seats
- **[Robo Battle Pigs](https://play.abstractplay.com/games/pigs)** — `GameBaseSimultaneous`; one stack entry per round
- **[Frogger](https://play.abstractplay.com/games/frogger)** — `refills` variant: sequenced export (see [Sequenced turn model](/gameslib/sequenced-turn-model/)); legacy `skipto` until refactor

## Solo play (`numplayers === 1`)

Solo titles use ordinary `GameBase` with `turnModel: "sequential"` — there is no `SoloGameBase`. A class may serve both solo and multiplayer (`playercounts: [1, 2, …]`); solo-only paths activate when `numplayers === 1`.

### Outcome types

Declare the outcome model via `getSoloOutcomeMeta()`:

| `outcome-type` | Record fields | Score source |
|----------------|---------------|--------------|
| `binary` | `passed` (boolean), optional `score` | `getPlayerScore()` + `getBinaryPassed()` |
| `graded` | `grade` (tier id), `score` | `getPlayerScore()` + `getGradeTiers()` |
| `score` | `score` only | `getPlayerScore()` |
| `timed` | `score` = elapsed ms | `getPlayerElapsedMs()` (stack timestamps) |

Games must declare `score-direction` (`higher` or `lower`) for binary, graded, and score. **`timed` always archives `score-direction: lower`** (faster is better).

Types and helpers live in [`_solo-outcome.ts`](/gameslib/src/games/_solo-outcome.ts): `evaluateGrade()`, `computeElapsedMs()`, `soloScoreDirection()`.

### Seeded RNG (`GameRng`)

New solo games that need deterministic puzzles use [`GameRng`](/gameslib/src/common/rng.ts) (`seedrandom.alea`) — **not** unseeded `Math.random()`.

| Step | Contract |
|------|----------|
| Create | `challengeSeed` optional; `resolveChallengeSeed()` / `generateChallengeSeed()` assign one before play |
| Setup | `initRng(seed)` before any random event |
| Play | Pass `this.rng` to `randomInt()` / `shuffle()` / `Deck.shuffle(rng)` |
| Save | `saveState()` snapshots `rngCounter` on each stack entry (via `attachSoloStateFields`) |
| Load | `restoreSoloRngFromEntry(stack[idx])` after copying board state |
| Archive | `genRecord()` writes `header["challenge-seed"]` when present |

**Strategy A (persist outcomes):** store rolls, draw-pile order (`drawPile` / `serializeDrawOrder()`), etc. on stack entries — do not re-roll on `load()`.

**Strategy B (RNG stream):** `rngCounter` on stack entries enables catch-up without replaying all prior draws.

`randomInt` and `shuffle` accept an optional `GameRng`; default remains `Math.random()` so shipped multiplayer games need no changes.

### Replay helpers

[`replay.ts`](/gameslib/src/common/replay.ts): `replayToStackIndex()` and `assertReplayMatches()` for tests and recranks validation.

### Move-handler rules (solo)

| Rule | Why |
|------|-----|
| Never call `randomInt` / `shuffle` when `emulation: true` | Preview must not advance RNG |
| Never reroll if `stack[idx].roll` already set | Dice games |
| Never `shuffle()` in `load()` if draw order on stack | Deck games |
| Consume RNG only on committed moves | Optional rolls / stymie |

### Move-handler rules (live exploration)

On `/move/`, exploration uses `emulation: true` for preview plies. Games with **`no-explore`** never hit this path — see [Exploration and emulation](/gameslib/exploration-emulation/).

Explore-allowed references: **WaldMeister** and **Frogger** (persist stack on emulated complete moves without hidden scoring/refill tails). Do not use Canoe or Emu as templates (`no-explore` on live play).

### `genRecord()` solo header (additive)

- `outcome-type`, `score-direction`, optional `score-label`
- `challenge-seed` when solo RNG is in use
- `players[0].passed` (binary), `players[0].grade` (graded), `players[0].score` (raw numeric; timed = ms)

Solo EOG uses `{type: "eog"}` plus outcome fields — not `{type: "winners"}` as the primary narrative.

### Structured move log (`chatLogEntries`)

Structured move logs separate **who spoke** (`ChatActorRef`) from **what was said** (i18n `textKey` / `textParams`), so consumers substitute display names and style automated actors at render time. Full guide: **[Structured move log](/gameslib/structured-chat-log/)**.

| Export | Role |
|--------|------|
| `ChatActorRef`, `ChatLogLine`, `ChatLogEntry`, `ChatLogCollectContext` | Types in [`chat-log.ts`](/gameslib/src/common/chat-log.ts) |
| `formatChatLogEntries`, `formatChatLogEntryNodes` | Resolve `textKey` / label actors at display time |
| `chatPlayerToken`, `applyChatPlayerNames` | Seat lines embed `Player N`; only seat actors get display-name substitution |

**Game hooks**

- `chatLogEntries(players)` — walk `stack` and emit structured lines. Default on `GameBase` handles standard `apresults:*` result types.
- `collectChatLogLine(lines, r, ctx)` — emit structured lines per result; override for game-specific result types (always delegate unhandled types to `super`).
- `pushSeatChatLine` / `pushNeutralChatLine` — protected helpers; emit i18n keys, not translated strings.
- `getChatActorRef(seat)` — default `{ kind: "seat", seat }`; override for non-human seats (label actor with `apresults:` i18n key).
- `resolveChatSeat(r, currplayer)` — default `currplayer - 1` (wrap); override when the first result encodes the frame actor.

Override `chatLogEntries` for simultaneous indexing or aggregated frames — see the guide.

**Consumer integration (playground / front)**

1. Call `formatChatLogEntryNodes(game.chatLogEntries(playerNames), playerNames, t)` (or `formatChatLogEntries` for a flat list).
2. For solo (`numplayers === 1`), pass one human display name — do not map seat `2` to a second player name.
3. Optional: render `line.actor.kind` in the UI for label/neutral styling.

# Change log

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Since the `1.0.0-beta` release, the version in `package.json` has stayed at `1.0.0-beta`. CI publishes tarballs as `1.0.0-ci-<GitHub Actions run id>.0` (see `.github/workflows/node-dev.js.yml` and `node-prod.js.yml`). Entries below are grouped by theme and approximate **production** ship window (when changes landed on `main` and, for games, when they left the experimental catalogue). The exact CI build is whichever workflow run produced the artifact you installed.

**Going forward:** keep work-in-progress notes under `[Unreleased]` (experimental catalogue only — see below). When a change is merged to `main` and visible on the production site, append it under **one** `[1.0.0-ci]` section for the **current calendar month** (do not add a new dated header per commit). If that month’s section already exists, bump its date to today and add bullets under the right `###` heading. Do not log every commit.

## [Unreleased]

### Added

- **New games (dev / experimental only):** Bagh Chal, Colorfield, Golomb's Game, Ice Palace, Lag, Make Muster, Pallanguli, Rout, Serpent, Sleepers, Squares, Suffragetto.

## [1.0.0-ci] - 2027-01-02

### Fixed

- **Anda / Eneda:** end-of-turn smother resolution repeats enemy-then-friendly captures until none remain, then balances prison (fixes chains where friendly removals leave newly smothered enemy groups).

## [1.0.0-ci] - 2026-12-31

### Added

- **New games:** Agents of M.A.R.S., Anda, Dodo, DVONN, Eneda, GIPF, Hinge, LYNGK, Morelli, Petrary, Polypods, PÜNCT, Residuel, Skisma, TZAAR, YINSH, ZERTZ — production catalogue (`dateAdded` 2026-12-25).

### Changed

- **TZAAR:** flat and stacked views use a customizable board backfill (default `#fedc9f`).
- **Playground:** honour game `_context_board` defaults (e.g. TZAAR backfill) unless Board is set under Customize; no longer pins `contextGlobal` false with a white `colourContext.board`.

- **Locale / lint:** share one parsed `ts-morph` project across locale-en read paths and the game-names locale check; `npm run locale-en -- check keys` runs both in one process during `npm run lint` (less memory and duplicate parsing on large game trees).
- **Docs:** document that `validateMove` is authoritative and `handleClick` should return validation for the emitted move string ([game object](/gameslib/game-object/), [creating games](/gameslib/creating-games/)).

### Fixed

- **PÜNCT:** legal board slides use `validateMove` `complete: 0` (confirm or rotate before commit); `handleClick` no longer overrides `complete` after validation.

## [1.0.0-ci] - 2026-12-20

### Changed

- **Pinch:** multi-step turns (pinch captures and relocations) render as animation frames derived on demand; single-step turns still use one board; **`custom-randomization`** with `randomMove()` that picks a random empty cell and completes relocations via validation.
- **Playground (local dev):** Vite resolves a sibling `../renderer/build` checkout for all `@abstractplay/renderer` imports when present, so multicell boundary-walk fixes are visible before the published renderer dep is bumped.
- **Clear Path:** the dots now mark the vital points of both players at all times, whoever is to move: red for a point vital to Red, blue for one vital to Blue, and a larger purple dot for a point vital to both. Before, only the placements illegal for the player to move were dotted (`version` `20261128`).

### Added

- **Ordo:** experimental **Ordo X** rules variant (`ordox`) — compound sideways-then-forward turns, expanded ordo movement (including single-file slides and diagonal forward ordos), split-group removal with capture tie-break notation; Classic remains the default `#rules` variant.
- **Amoeba:** community **Wider board** variant (hex-of-tri 6/9) with expanded starting rows; rules unchanged.
- **Bluestone:** **Medium board** variant (30 blue perimeter stones; pentagonal size 7).
- **Spora:** **Stack height** alternative display — flat disks with stack height as a numeral (black or white via `bestContrast`).
- **Intermedium:** **Stack height** alternative display and sidebar **Discs on board** (total discs per player, not stack count).
- **LYNGK:** optional **Stack of 6** variant (`stack6`) — height-six stacks with joker-as-white, instant win on owned six-stack, no five-stack capture; immobilization uses on-board tiebreak score sidebar (`goal>set` catalogue tag).

### Fixed

- **Guerrilla Checkers:** security capture move generation is much faster on dense insurgent boards (memoized search, legal-move cache); still enumerates all quiet and capture branches.
- **Akimbo:** winning connection highlight uses the shortest edge-to-edge path instead of the first edge pair found.
- **Akimbo (Okimba):** legal moves that replace the board’s sole naked diagonal are accepted again (validation matches crosscut/removal resolution).
- **Bluestone:** perimeter blue-stone render row matches board size; endgame scoring clears prior winner state so ties resolve to a draw.
- **EOG reason copy:** Wire `eog.reason` catalog leaves (`EOG.<reason>`) use only `{{player}}` for completed-game “How ended” labels; rich move-log lines use separate `*_log` keys where needed (DVONN, ZERTZ, LYNGK, Clear Path, Bashni, shared `_general` repetition).

## [1.0.0-ci] - 2026-11-29

### Added

- **New games (experimental):** PÜNCT — final GIPF Project connection game on the hexhex-4 board with polyhex pieces, stacking, bridges, Standard/Basic rules, isometric and overhead views, and layer peel.
- **New games (experimental):** LYNGK — GIPF Project #7 on the 43-intersection hex-of-tri board with colour claiming, LYNGK chains, stack capture scoring, and capture/tiebreak endgame.
- **New games:** Bashni, Counterflow, Croda, Dama, QBF
- **New games:** Bricka, Neutron, Outbound, Thricewise
- **Input modes (catalogue + contract):** optional **`inputModes`** on game metadata (schema/registry), optional **`inputMode`** on **`IHandleClickUi`** for `handleClick`; shared **`apgames:inputModes`** copy for picker UI; **`sanitizeInputModeForGame`** and related helpers exported for clients; playground persists selected mode and passes **`ui.inputMode`** when a game declares modes.
- **New games:** Clear Path, Kill-All Go, Selfo, Thue-Morse Go, Yodd, Yonkoma (Kill-All Go handicap opening variant remains unrated).
- **Quax:** optional **Diamond board** display (`squares-diamonds` with connection flood fill; vertex board remains default).
- **Locale tooling:** `npm run audit-locale` (dev-only catalog/shape/stale-MT audit with `locale-src/en/_locale-audit-allowlist.json`); `npm test` includes full-registry **missing catalog key** checks for runtime i18n.
- **Arimaa: Dicey Moves**
  - Roll a weighted d4 (weights {1, 1, 1, 3}) and take up to that number of steps each turn (see wiki for details)

### Fixed

- **GameBase:** default **`eogSubjectSeat()`** is the winner seat so completed-game **How ended** rows interpolate `{{player}}` without per-game boilerplate (Yonkoma crosscut still overrides with the loser).
- **Agents of MARS:** pyramid moves and board swaps may jump over intervening pyramids when landing exactly face-value steps away in a cardinal direction; optional **Slide move** variant restores clear-path sliding.
- **Tumbleweed (fog):** off-line-of-sight captures tombstone the victim seat’s `fogMemory` at the captured cell so stripped client boards and LOS no longer keep a phantom stack; `repairTumbleweedFogStack` / `repairTumbleweedFogStackJson` replay stacks to refresh `fogMemory` on every ply (node-backend one-shot `backfill-tumbleweed-fog` script), including resign/timeout/draw/abandoned endings.
- **Chameleon:** end-of-game reason distinguishes annihilation (no pieces left) from stalemate (no legal moves); infiltration wins use the correct opposing back rank for player 1; one-time ops backfill patches legacy terminal `eog` results on completed games (see node-backend).
- **Tablero stack repair:** deep-copy board stacks; doubles **take** commits a take frame then a **`pass` stack frame** (move tree and event log show the forced pass; legacy merged take+pass `_results` still log the skipped seat); move log distinguishes **game-ending bump** (`BUMP`) from **forced pass after a take** (`PASS.afterTake`), including legacy stacks without `why` on `pass` results; exported `verifyTableroStackIntegrity`, `repairTableroStack`, `repairTableroStackJson`, `diagnoseTableroStackIntegrity`, `isLegacyDuplicatePassFrame`, `tableroTipMismatchFields`, and `tableroPlayableTipMismatchFields` to replay stacks (withdrawal plies, stored rolls, legacy board shapes) and merge duplicate `pass` frames when the playable tip still matches; verify/repair normalize saved stack boards before compare, report tip failures on board/piece counts only, and replace stacks from replay when the saved tip is corrupt but replay self-verifies.
- **Neutron:** `handleClick` and pawn preview dots use the board after the chosen neutron slide (pawn may land on the neutron’s departure square; partial preview no longer invalidates the pawn step); endgame credits the player whose winning row the neutron occupies, not only the mover (forced slides onto the opponent’s back rank).
- **Alien City:** reject tower claims on a placement after which neither player can legally build (rules last-placement claim); EOG claim nullification unchanged as a fallback.
- **Armadas, Pacru, Pigs, Homeworlds, Knight Line, Stawvs, Yavalath:** resign and timeout use `winnersAfterWithdrawal` so shipless, eliminated, or otherwise out-of-contention seats are not co-winners when a sole remaining contender is knowable (Armadas prod case); early Homeworlds resign without eliminations unchanged.
- **Bricka:** skip blocked-region flood markers when `lastmove` is a special move (`resign`, `timeout`, etc.) so render JSON validates after resignation.
- **Mixtour:** reject stack moves that restore the board to the position before the opponent's previous turn (rules no-takeback).
- **Thricewise:** move log and ply export attribute compound placements (and related flat `_results`) using stored `who`, not `currplayer`, so the inactive seat’s elim token on simultaneous wire no longer credits the wrong player.
- **Thricewise:** end the game when hands are exhausted even if deferred cards remain unplaced (last-round tied ranks with an empty deck); avoids a stuck simultaneous select with no legal submission.
- **Buku:** move log uses `TAKE.row` / `TAKE.col` and `CLAIM.singletons` / `CLAIM.repetition` i18n stems so take and claim lines translate instead of showing raw keys.
- **Yonkoma:** `eogSubjectSeat()` reports the crosscut loser for completed-game indexes; completed-game lists interpolate `{{player}}` when `gameEndPlayer` is present (with front/backend support).
- **LYNGK:** claim-prefixed turns evaluate legality as if the reserve claim already applied, so LYNGK chains and landings that require owning the top colour (e.g. claim green then move `b3` with green on top) appear in the move list and click handler.

### Changed

- **Tumbleweed (fog):** stripped game state adds victim-only synthetic capture results and a move-log line when your stack is taken off line of sight (opponent plies stay redacted); full serialize and god/omniscient view unchanged.
- **Flags:** exported **`sessionIsSimultaneous`**; simultaneous resign and default chat-log score lines use **`getFlags()`** instead of static `gameinfo.flags`. Documented that the **`simultaneous` flag** (via `getFlags()` / `resolveGameFlags`) is canonical for simultaneous submit routing in integrators — not `turnModel()`.
- **Playground:** simultaneous seat mode, partial submit, and related UI use **`sessionIsSimultaneous`** with live **`getFlags()`** and challenge **`resolveGameFlags`** (selected variants and player count), including variant-gated simultaneous modes before launch.
- **Cubeo:** faster legal move listing on midgame boards (including d10/d12) via shared slide-topology pass caching; unchanged rules and move strings for clients using automove or full movelists.
- **Locale merge / translate:** `locale-en merge --write` name seeding keeps managed `apgames.json` in **English key order**; `locale-prune` and `translate` **reshape on disk** when translations are up to date (no Gemini) so merge-only runs do not leave `descriptions`-first drift.
- **Alien City:** faster placement legality (board-local road graph instead of full-state clones), cached road distances for scoring, **`hasLegalPlacement`** for pass validation, **`no-moves` removed** so legal move lists are available to clients again; reject endgame tower claims when no legal placements remain; structured move log includes **`nullifyClaim`** when a claim is voided at game end.
- **`handleClick` API:** optional fifth argument **`IHandleClickUi`** (`panelId`, `board` as **`IClickBoardContext`**) for composite panels and draw-grid-aware board clicks; clients pass `ui.board` from the visible `APRenderRep.board` (Abstract Play front and playground ship this for Quax diamond-board).
- **Render annotations:** connection paths, win lines, and other undirected polylines use `type: "line"` instead of `type: "move"` with `arrow: false` (dozens of games; piece-slide highlights unchanged in Tintas, Chase, and Swarm; Even at Odds unchanged; Fractured score-track shifts stay `move` with arrows; Sentinel lines-of-sight stay `move` without arrowheads).
- **Clear Path:** after a cut-off win the board no longer draws the winner's sealing chain (which steps diagonally and could pass a crosscut); it draws one of the winner's remaining possible connections instead, the one needing the fewest further stones, as a dashed line with the stones still to be placed shown faintly. A completed winning path is still drawn as a solid line. Game description states the cut-off ending, and the move-log line names the winner and the dashed line (`version` `20261117`).
- **Arimaa Input Update:**
  - Control Inputs (lowest priority; actual input takes precedence)
    - Click on an empty square to mark the move complete
    - Click on an opposing piece to undo the last move token
  - Basic Input Mode (default)
    - Click on a piece and then its destination to move it (and never any other piece) there
    - "Chains" work, except for the 2-piece loop chain, which was deemed too easy to accidentally input and get surprised by for Basic Mode (it works in Advanced Mode)
    - Pushes and Pulls can be input in either order
    - The order you move pieces in determines which pieces are captured and not captured in traps
  - Advanced Input Mode
    - Click on a piece and then its final destination to move it there
    - "Chains" work
    - Moves which are necessary to make your input legal are inferred
    - The capture triangle stays in the upper-right corner of the trap square as the board rotates. Click a hollow triangle to try to spare the piece and a filled triangle to try to capture it.
    - Clicking on an empty square you can move a piece to without selecting a piece first (called a "target" click/move internally) moves a piece there if it can narrow your intention down to one possibility (see wiki for exact hierarchy)

### Fixed

- **Quax diamond-board:** square placement clicks map on the squares-diamonds grid when draw context is supplied (vertex fallback when omitted).
- **Scribe:** glyph scoring now tries every in-bounds translation of each rotated/reflected pattern (not only `dc, dr ≥ 0`), so Pipe and other small glyphs match when shifted toward board edges (e.g. the bottom-left mini after **a3**).
- **`GameBase.sameMove`:** treat empty or missing `move2` as not a match instead of throwing when comparing exploration or premove branches.
- **apresults path map:** keep shared `EOG.breakthrough` under `_general` when the Breakthrough game uid is in the registry (fixes `test:scripts` round-trip after catalogue collision).

## [1.0.0-ci] - 2026-10-31

### Added

- **Tablero:** Fan scoring variants **Add 1d6** (`addVar`) and **Random 1d6** (`setVar`); optional per-column `spaceScores` on saved state; center-row render shows column dice plus score text when values differ.
- **Tumbleweed:** "Fog of war" variant (line-of-sight visibility, stale dimmed cells, hidden scores, redacted move tree after the opening ply; explore disabled).
- **Move table presentation API:** `getMoveTableRounds({ density, pathLength })`, `pathIndexForMoveTableCell`, `packPliesForMoveTable`, and exploration wire helpers (`moveTableRoundsFromExplorationPath`, …) on `GameBase` — export `getRounds()` unchanged; compact sequenced UI merges seat cycles.
- **Docs:** [Exploration and emulation](/gameslib/exploration-emulation/) for explore-allowed games (`no-explore` moot on live play); WaldMeister and Frogger as primary references.
- **Focus:** Goal variants `captures-6`, `captures-10`, and `hegemony`; per-seat capture tally in saved state; sidebar **Controlled** / **Captures** (captures row only in capture-target modes).
- **EOG reasons:** Shared `collectEogChatLogLine` / `formatEogSummary` resolver for `{ type: "eog", reason }`; new and updated `apresults` EOG copy across games that emit reasons; audit script `scripts/audit-eog-reasons.mjs` and [EOG reason catalog](/gameslib/eog-reason-catalog/).
- **Composite render output:** `APRenderGameOutput`, `isAPRenderComposite()`, and `GameBase.render()` / `handleClick(..., panelId?)` for multi-board JSON; optional `renderColumn(col, row, panelId?)` on stacking-expanding games.
- **Ops:** `ap:service` and `ap:stage` cost-allocation tags on the `abstractplay-gameslib-playground` Serverless stack and S3 bucket (via `serverless client deploy`).
- **Docs:** [Rules PDF mirrors](/gameslib/rules-mirror/) — maintainer `bin/mirror-rules.ts` tooling and `rules.abstractplay.com` hosting convention (`{uid}.pdf`, `rules-mirrors.json`).
- **Render:** `pieces` areas may set `veiled` so the renderer dims the opponent stash grid; perfect-information stash/hand games (Alien City, Four, Fnap, Pylon, Subdivision, WaldMeister, Gyges, Penguin, Rincala, Moon Squad) set it from `render({ perspective })` via `GameBase.stashAreaVeiled()` (requires matching `@abstractplay/renderer` with `AreaPieces.veiled`).
- **Mirador variants:** Swap-2 and Swap-5
- **Taiji:**
  - Swap-2, Swap-5, Simple pie (variant group) (No pie is left as default for consistency)
  - No mirroring (checkbox variant)
  - 5 groups score, 15x15 board (added to their respective variant groups)
  - Visual cues for which groups score and how, and whether diagonal placements are allowed (Tonga)
- **Gonnect:** Show score
- **Mega-volcano/Volcano:** add frames
- **Storisende:** Total disks for each side in status panel
- **Homeworlds:** **Traditional** board display (2-player) — row bands for peripheries from opening `stack[2]` pairing (large, small, micro, or one two-size home); falls back to **Deterministic (Rows)** when unsupported; **Deterministic (Rows)** display (size 1–3 → rows 0–2); columnar **Deterministic** unchanged (render-only).

### Changed

- **Mimic:** Sidebar lists each player’s count of unfrozen (movable) pieces.
- **Bao:** Sidebar **Phase** row shows **Namua** or **Mtaji** for the player on turn.
- Normalized `localStash` emitters to dense bottom→top columns (no `"-"` spacers in Volcano, Mega-Volcano, Agents of MARS bag, and Ice Palace 3D hand/pool stashes).
- **Locale JSON formatting:** English and community locale files normalized to 2-space indent (matching `translate` / `sync-game-names-locale` output); shared `locale-json-format.mjs` and `check-locale-json-format` in lint.
- **CI:** Dev Server CI (`develop` pushes) runs `npm run test:scripts` after `npm run build`, matching PR validation.
- **CI:** Pull request validation checks out the PR head commit instead of `develop`, so `npm test`, `npm run build`, and `npm run lint` (including `sync-game-names-locale`) run on the proposed changes.
- **CI deps:** `npm run setup-git` registers the `merge.ours` driver for `ci-deps.*.json`, `package.json`, and `package-lock.json` (`.gitattributes` alone did not prevent develop↔`main` conflicts); documented GitHub PR merge limitation.
- **i18n:** `npm run locale-en -- merge --write` also refreshes `apresults-path-map.json` and seeds managed-locale `names.*` when merging apgames (default **both**), so authors need not run separate path-map and game-name scripts for routine string edits.
- **Witch Stones:** Player seat colours show grey until the second player chooses sun or moon; affiliations then use the usual red/blue palettes (`custom-colours`, `getPlayerColour`). Sidebar affiliation stash removed; earthstones use Customize palette slot 3.
- **Rules mirror (`bin/mirror-rules.ts`):** `bulk` processes games in uid order; `--from-letter <a-z>` resumes a full run from that letter (lexicographic). `bulk --tier all` resolves in order: direct PDF URLs → designer sites (scan for PDF, else Playwright print) → BGG `thread/…` forum posts (Playwright print) → BGG filepage/boardgame (`gameinfo.bggid` preferred among boardgame links). BGG file discovery uses `api.geekdo.com/api/files` when `xmlapi2/thing` omits `boardgamefile` links; downloads try XML file API, authenticated file download URLs, then Playwright with a persistent browser profile (`bgg-browser-login`, default `bin/.bgg-browser-profile`) for Cloudflare. When BGG has no rules-like file PDF, a description heuristic may Playwright-print the thing description (e.g. Luis Bolaños Mures BGG-only games); `bgg-probe` reports geekdo files and description score. BGG token may be read from sibling `../apsecrets.yml` (`bgg_api_token`). BGG and designer PDF selection **prefers English** (`_EN`, localized titles, geekdo `language`); `bgg-language-scan` lists games with both English and localized rules files.
- **i18n (English tooling):** `npm run locale-en` is the single router for merged English `apgames` and `apresults` (`check` both by default; `merge`, `keys`, `remap`, `prune`, `audit` subcommands). Replaces separate `merge-*-en` / `check-*` npm scripts. Lint runs `locale-en` plus `locale-en -- keys --warn --strict --summary`; develop/production CI run `locale-en` after tests. `npm run playground` (`predist-dev`) runs `locale-en -- merge --write` before copying locales into `dist/`. `translate.mjs` copies duplicate normalized English from existing managed-locale strings before calling Gemini and dedupes API requests per unique English text.
- **i18n (`apgames`):** Integrators still load a single `locales/{lang}/apgames.json` per language with the same `apgames:` key paths. English is authored in `locale-src/en/apgames/shared/`, each game’s `gameinfo`, and `gameApgamesEn` in `src/games/<uid>.ts`; `npm run locale-en -- merge --write` writes `locales/en/apgames.json` (do not hand-edit). Legacy root paths are normalized (`validation._general.*` for global move/undo, `validation.homeworlds.*` for Homeworlds commands, `status.icepalace.*` for Ice Palace UI). Registry games export per-game English via `gameApgamesEn`; `GameBase.description()` / `notes()` use uid-derived keys with `defaultValue`. `locale-en keys --strict` enforces full-registry catalog ↔ TypeScript coverage in lint; duplicate English vs shared shards remains **warn-only**. Variant group defaults use `variants.<uid>.#<group>.name`; shared validation stems live under `validation._general` and `validation._inarow` where appropriate.
- **i18n (`apresults`):** English move-log strings use nested `apresults:<uid>.<Type>.<leaf>` paths (shared stems under `apresults:_general.*`). Author `locale-src/en/apresults/shared/_general/` and per-game **`gameApresultsEn`** in `src/games/<uid>.ts`; merge via `locale-en` into `locales/en/apresults.json` (do not hand-edit). `locale-en keys --strict` enforces catalog ↔ TypeScript coverage (like `apgames`); duplicate English vs `_general` stays warn-only. `node scripts/translate.mjs` asserts merged English before translating `apresults.json`.
- **Symple:** enter highlights persist for the current and previous turn, colour-coded by the player who placed those stones.
- **Clear Path:** cut-off wins when a placement leaves the opponent with no possible connection; end-of-game chain overlay and move-log line (`gameApresultsEn`); skipped-turn fixture uses 4×4 (`version` `20261014`).
- **Tumbleweed:** Faster render and scoring via shared line-of-sight maps; `move()` no longer rebuilds the full movelist for the post-`validateMove` failsafe; opening `moves()` returns the `No movelist in opening` sentinel (same pattern as other board-click openings) instead of ~28k wires.

### Fixed

- **Guerrilla Checkers (match):** game-1 ending ply is saved on the stack before the G2 reset checkpoint (with `lastmove`); sequenced export skips non-ply reset rows; `repairGuerrillaMatchStack` splits legacy combined transition frames for load/export (replay clears `gameover` on the stack prefix so finished matches can be inferred).
- **Weblate sync:** `overlay-weblate-locales` + `reset-weblate-export` for hosted export vs GitHub `develop` (merge conflicts in Diagnostics).
- **Bao:** Fixed a regression introduced a few days ago that blocked taxing the nyumba.
- **Tumbleweed:** standard opening ply `lastmove` is stored as the full `p1,p2` wire; legacy games with only P1 in `lastmove`/`_results` are repaired from the stack-1 board delta for move history, export, and load; chat log uses one combined setup line.
- **Strip export (`state({ strip })`):** clone stack frames before redacting hidden information so `serialize({ strip, player })` no longer mutates the live engine (Jacynth, Biscuit, Quincunx, Frogger, Emu, Magnate, Pigs2, Siege of Jacynth, Cifra setup redaction).
- **Weblate branch review:** `check-weblate-branch` / `merge-weblate-branch` block truncated exports (mass key removal with no translation updates, e.g. Weblate “Remove blank strings”) instead of allowing a blind locale import.
- **WaldMeister / Frogger:** emulated complete exploration plies call `saveState()` without end-of-year scoring (WaldMeister) or refill/croc/market tails (Frogger), so live exploration can stay `emulation: true` and reload from `cheapSerialize()`.
- **Generatorb:** `noglobes` is stored on game-level `state.variants` (legacy saves with empty `variants` infer `noglobes` from the opening board on `stack[0]`).
- **Mixtour:** Best-of-three / best-of-five score variants are stored on `state.variants` so they persist across save and reload (legacy states with empty `variants` but non-default `target` are inferred on load).
- **Rincala:** `shared-pieces` flag so seats are not treated as player-owned board colours (matches Four and fixes preferred-colour palette remap on the client).
- **i18n (`apresults`):** `apresults-path-map.json` entry for `clearpath.EOG.cutoff` (path-map drift since Clearpath cutoff copy landed).
- **i18n merge:** `gameApgamesEn` extraction no longer wraps quoted variant ids (e.g. `size-9`, `#board`) in extra quote characters, so merged `variants.*` keys match `i18next.t("apgames:variants.<uid>.…")` and game-record variant labels resolve again.
- **Squares / Ice Palace / Kill-All Go:** Replaced dynamic `apgames:` template keys with literal `i18next.t` / `gameApgamesUidKey` anchors so `locale-en keys --strict --uid` passes (variant/display copy still resolved in `GameBase` where applicable).
- **Tumbleweed:** move log again interpolates cell coordinates and attributes plies to the mover after the opening (regression from overly broad opening-setup detection in structured chat).
- **Entropy:** structured move log emits place/move/pass lines for in-progress simultaneous (partial) rounds, with correct seat attribution via `lastmove`; stack frames that would produce no lines are omitted.
- **Entropy:** partial-round move/place arrows use the submitting seat from the comma wire (fixes P2 arrows drawn on the wrong board).
- **i18n (`apresults`):** Merged and remapped `apresults.json` plural keys use i18next `_one` / `_other` suffixes again (nested `{ one, other }` objects broke chat log lines such as `_general.DELTA_SCORE_GAIN`).
- **Linage:** When seat 2 places on the pie ply, vertical/horizontal territory and sidebar role labels now follow the first mover (Vertical) for games whose archive version is `20261020` or later; older archives keep prior scoring for consistent replay. For the same archive cutover, if the game ends while the button is still available, the half-point is awarded to the player who did not make the last move.
- **Arimaa:** During setup, clicking the empty part of a square beside a placed piece now unplaces that piece, the same as clicking the piece itself.
- **Alfred's Wyke:** Button-bar cooldown highlights use customizable player-tinted fills (palette slots 3–4) instead of fixed greys; the selected move type is highlighted while a ply is in progress.
- **Take-Back-Toe:** Emulated move preview keeps the current turn's die visible and does not roll the next die until the move is submitted (matches other dice games).
### Removed

- **AiAi (embedded bot):** `aiai` game flag; `state2aiai`, `translateAiai`, and `aiaiMgl` on engines; `src/common/aiai.ts` coordinate helpers. Standalone registered bots use **bot-aiai** dialect code instead.
- **stormc:** Dropped never-shipped game copy from English legacy slice and pruned matching `apgames` keys from all locale files.

## [1.0.0-ci] - 2026-09-30

### Added

- **New games:** Bridges, El Oso.
- **`gameinfo` metadata:** category and family tags; variant `people` for crediting designers; fan-made variant labelling; **retracted games** registry for removed catalogue entries.
- **Alternative displays:** combinable display groups (`implies`, `impliesLock`, back-pressure constraints, default checkbox behaviour). See [displays](/gameslib/displays/).
- **Crosshairs:** turbulence and concealed-fire variants (designer rules).
- **Arimaa:** lightvector notation and click-based move entry; Harlog leader shown as a coloured piece.
- **Sidebar status aids** for Mega-Volcano and Tintas (spoiler-friendly).
- **Asli:** area-scoring variant; Gonnect cascading variant follow-ups (including outright-win messaging and render fixes).
- **Bao:** `malawi-full` variant (Figure 2 Bawo rules); `malawi` renamed to setup-only (8 kuu / 20 reserve, Zanzibar rules); Zanzibar / kujifunza / Malawi variants share one `rules` radio group.

### Changed

- Production export strips **`experimental`** games, variants, and flags (`filterGameinfoForProduction`). Dev server continues to ship in-progress implementations.
- **Lielow:** “moves until suicide” score marked as a spoiler in status output.
- Button labels for shared UI moved into `apgames.json` (from the front end).

### Fixed

- **Bao:** Zanzibar rule alignment — mtaji mandatory nyumba relay after kutakata laps, takasia first-lap-from-nyumba exception, and namu kutakata placement (2+ unless all front pits are singletons); mtaji captures confirmed with `processMove` when the marker heuristic applies; mtaji kutakata forbids relay through an empty inner row and sole front kichwa kutakata must sow toward the center.
- **CIFRA:** numbered King/Sum pieces and stash labels stay upright when the board is rotated (`orientation: vertical` on piece labels).

### Removed

- Legacy embedded **AI** implementations (explore/automove paths retained where applicable).

## [1.0.0-ci] - 2026-08-30

### Added

- **Full ESM** package (`"type": "module"`, NodeNext emit); dual **browser/node** entry points; hardened CJS/ESM tests.
- **Structured chat** API refinements on top of the March sidebar/chat parameter work.
- **Structured sidebar / render labels** (i18n-ready status and score areas).
- **`ci-deps` prod/dev manifests** and relay pinning for `@abstractplay/renderer` / `@abstractplay/recranks`.
- **Game turn models** (`GameBaseSequenced` and related registry/docs); **dynamic build flags** for optional game subsets.
- **Variant constraints** and display back-pressure (phase 1).
- **Translatable game names**; Esperanto and **es-US** in the managed locale set; Weblate + automated translation pipeline updates.
- **New games:** BITESIZE (renamed from Eat Your Neighbor), Canoe, Carnac, Circle of Life, Druid, Estate, Even at Odds, Fractured, Guerrilla, Intermedium, Knight Line, Mutternland, Scribe, Stapeldammen, Swarm, Unstack.
- **Guerrilla:** match variant.

### Changed

- **`bggid`** on game metadata where BoardGameGeek ids exist.
- Homeworlds critical fix after renderer/Vite migration; Entropy annotation fix; Carnac EOG fix.

## [1.0.0-ci] - 2026-06-30

### Added

- **New games:** Abande Libre, Akimbo, Arimaa, Atarigo, Bamboo, BTT, Compart, Court, Crosscontrol, Enso, Forms, Frogger, Go, Halma, Halma Climbers, Invector, Krypte, Linage, Magnate, Minefield, Minimize, Narrows, Oonpia, Plurality, Pollux, Posit, Product, Rampart, Rincala, Sentinel, Shape Chess, Soccolot, Spora, Squirm, Stiletto, Synapse, Tanbo, Tricouleur, Twin Flames, Unane, Virus War, Waldmeister, Wunchunk, Xana.
- **`unrated` variant property**; expanded **custom colours** and Alien City customization docs.
- Modular **Tintas** layout variant.
- Sidebar API rename: `statuses()` → `sidebarStatuses()`, `getPlayersScores()` → `sidebarScores()`; **`scores` flag** now governs EOG email score lookup only (sidebars no longer need a flag).
- Centralized default **`randomMove()`**; removed per-game copies.
- **`players` parameter on `chat()`** (structured chat groundwork).

### Changed

- **`experimental` variant** property documented and enforced in production filtering.
- Playground support for **multi-render** games.

### Removed

- **Storm Clouds** (withdrawn from the catalogue).

## [1.0.0-ci] - 2025-12-31

### Added

- **New games:** Amoeba, Assembly, Azacru, Basalt, Biscuit, Bloqueo, C1, Catapult, Chameleon, Churn, Cifra, Conspirateurs, Cubeo, Deckfish, Emu, Emergo, Gliss, Gorogo, Gyges, Gyve, Kachit, Lasca, Meg, Morphos, Nakatta, Omny, Owlman, Pacru, Paintbucket, Pahtum, Penguin Soccer, Pilastri, Pontedd, Quincunx, Siege of Jacynth, Squaredance, Stairs, Stibro, Storisende, Sunspot, Surmount, Terrace, Tessella, Yavalath, Yonmoque.
- **`coder` / people metadata** on games; links to Abstract Play profiles; **implementation notes** filled in across many catalogue entries.
- Alternate **Amazons** displays.

### Changed

- **Biscuit** in-hand scoring variants; **Quincunx** hand/status display polish.
- **Homeworlds** variant display tweaks; **Decktet** display fixes for double-deck games.

## [1.0.0-ci] - 2024-12-31

### Added

- **New games:** Connections, Control, Dots and Boxes, Dragon Eyes, Gonnect, Hula, Jacynth, Konane, Lifeline, Logger, Lox, Majorities, Moon Squad, Pods, Pigs 2, Pylon, Query, Shifty, Strands, Subdivision, Tritium.
- **Adere** star board variant (with Connections/Boxes release batch).

### Changed

- **Pigs 2** special-move handling revamp (with Moon Squad release).

## [1.0.0-ci] - 2024-06-30

### Added

- **New games:** Anache, Asli, Atoll, Ayu, Binar, Blockade, Cairo Corridor, Catchup, Clusterfuss, Conect, Conhex, Connecticut, Dameo, Fightopia, Fnap, Four in a Row, Havannah, Hex, Mattock, Meridians, Nex, Onager, Oust, Oware, Pletore, Quax, Queensland, Reversi, Saltire, Spire, Spook, Spline, Sploof, Spree, Stigmergy, Susan, Symple, Tafl, Tablero, TBT, Tumbleweed, Twixt, Valley.
- **`categories` and `dateAdded`** on gameinfo; **`custom-randomization`** flag; **`custom-buttons`** / `getButtons()` (replacing ad-hoc pass buttons); **`custom-rotation`** scaffold.
- **`experimental` on variants** for production filtering.

### Changed

- Removed **`multistep`** flag; **`custom-pass`** retired in favour of custom buttons.
- **Entropy** simultaneous annotation/chat fixes.

## [1.0.0-ci] - 2023-12-31

### Added

- **New games:** Agere, Alien City, Almatafl, Armadas, Bao, Bide, Blooms, Boom & Zoom, Bounce, Clearcut, Complica, Crossway, Dag en Nacht, Diffusion, Fanorona, Flume, Focus, Furl, Generatorb, Hexagonal Y, Iqishiqi, Lielow, Mixtour, Mirador, Murus, Phutball, Pulling Strings, Quagmire, Realm, Robo Battle Pigs, Scaffold, Slither, Streetcar Suburb, Tintas, Toguz, Trike, Witch Stones, Wizard's Garden.
- **`experimental` game flag** so in-progress games can deploy to dev while staying off the production catalogue.
- **`check` flag** for front-end game-ending hints.
- **`notes` property** on `gameinfo` for implementation commentary.
- **Alternative displays** on Volcano and Mega-Volcano (flat vs 3D stack view).
- GitHub Actions **dev/prod CI** publishing `1.0.0-ci-*` tarballs.

### Changed

- **Homeworlds:** renderer and click-handler refresh; catastrophes mid-sacrifice; kamikaze draws; sorted move list.
- **Streetcar Suburb:** dashed newly claimed lines; mandatory second line when legal.
- **Taiji:** sum-of-squares and product scoring variants; **Lines of Action** classic 8×8 variant restored.

### Fixed

- Cross-game **`sameMove`** improvements (default implementation, Ordo, Chase, game-ending moves).
- Notable rule/validation fixes across **Cannon**, **Chase**, **Fendo**, **Homeworlds**, **LoA**, **Martian Chess**, **Pikemen**, **Tintas**, **Volcano**, **Zola**, and others shipped in this window.

## [1.0.0-beta] - 2023-04-30

Initial beta release.

## [0.6.0] - 2021-12-27

### Added

- Added the game Archimedes, with move generation and AI.
- Added the game Zola, with move generation and AI.
- Added the game Monkey Queen, with move generation and AI.
- Added the game Dipole, with move generation and AI.
- Added the game Alfred's Wyke. No move generation or AI.
- Added `pie` flag to signal games where the front end should give the second player a chance to change seats after the first move.

## [0.5.0] - 2021-12-10

### Added

#### New Games
- Added Accasta, with move generation and very slow AI (large move tree).
- Added Epaminondas, with move generation and slow AI. I also added the "stones" variant proposed by Néstor Romeral Andrés.
- Added Taiji (superior variant of Tonga), with three board sizes, three scoring options, and the "Tonga" variant that allows diagonal placement.
- Added Breakthrough, with move generation an stupid AI. Also included the "Bombardment" variant.
- Added Fabrik, including the "Arbeiter" variant. It includes move generation but no AI. The move tree is too big for too long.
- Added Manalath, including move generation but no AI.
- Added Urbino, with move generation but no AI. Includes the "Monuments" variant.

#### New Features

- Click handling, including extensive validation and localized error messages, has been added to all games!
- Added `renderColumn(col: number, row: number): APRenderRep` function to all `stacking-expanding` games. This will return a separate JSON render for *just* the expanded stack. This should greatly improve performance.

## [0.4.0] - 2021-11-15

### Added

- Added `flags` to the `gameinfo` schema to signal to the front-end various features that may need special support. See documentation for details.
- Added Abande, with move generation and AI.
- Added Attangle, with move generation and AI.
- Added Ordo, with move generation and very, very slow AI (need to optimize move generation).
- Added Cephalopod, with move generation and AI (and snubsquare board).
- Added Lines of Action. It's the 9x9 black hole variant, with an optional Scrambled Eggs initial layout. Supports move generation and stupid AI.
- Added Pikemen, with move generation and brain-dead AI.

## [0.3.0] - 2021-11-12

### Added

#### New Games

- Entropy game added. This includes move generation but not AI. Hopefully AI will be doable later.

  This is the first simultaneous game. The engine itself does not accept partial moves. All players' moves must be submitted at the same time. This adds complexity to the API server, which must store partial moves for a time, but prevents the hidden information being stored and transmitted by the game state, which is visible to the client browser.
- Added the modern Volcano, which differs from what was implemented on SDG (no move generation or AI).
- Added the original Mega-Volcano (no move generation or AI).
- Added Chase! Phew! (Includes move generation and rudimentary AI.)

#### Other Features

- i18n is working! Error messages and game chat logs can now all be translated.
- Added a new `eject` move result to signal consequential movement (e.g., eruptions in Volcano).
- Added the `showAnnotations` toggle to the playground.
- Added click handler for Volcano and Mega-Volcano to the playground.

## [0.2.1] - 2021-10-31

### Added

- Homeworlds now uses the expanded annotations feature of the renderer.
- There is now a move generator for Homeworlds! It's not particularly efficient, but it appears to at least function.
- A rudimentary AI has been added, but it's very uneven. The move tree for Homeworlds can balloon quickly with a lot of movement actions.

## [0.2.0] - 2021-10-29

### Added

- Games now produce valid game reports.
- Homeworlds has been implemented. No move generation or AI.

### Changed

- Public API tweaked a little to hide unnecessary details. The `serialize()` function will return a string that can now be handed to the constructor.

## [0.1.0] - 2021-10-21

### Added

- The game "Amazons" has been implemented, including a rudimentary and very slow AI.
- The game "Blam!" has been implemented, including a rudimentary AI.
- The game "Cannon" has been implemented, including a rudimentary AI.
- The game "Martian Chess" (2-player only, including "Of Knights and Kings" variant) has been implemented, including a rudimentary AI.
- Playground added.
- Public API documented

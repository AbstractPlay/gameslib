# Agent guide — gameslib

TypeScript game rules engine for Abstract Play. Published as `@abstractplay/gameslib`; consumed by the front-end, node-backend, and designer. Human docs: [docs.abstractplay.com/gameslib/](https://docs.abstractplay.com/gameslib/).

## Abstract Play (wide)

Org-wide policy for AP repos. Other repos link here instead of duplicating this block.

### Scope and style

- Ship the **smallest correct diff**. Match naming, types, and patterns in the files you touch.
- Comments only for non-obvious rules or invariants. No drive-by refactors or unrelated edits.

### Handoff quality

Before you call work done, run in this repo (exit 0):

```bash
npm run typecheck
npm run lint
```

Run tests appropriate to the change (see **Tests** below). CI runs the full `npm test` suite. If you changed **`docs/`**, also **`npm run docs:check`** (exit 0).

### Dependencies

- Use registry versions and `ci-deps.*.json` pins in consuming repos; here, keep `@abstractplay/*` dev deps on published CI builds unless you are explicitly doing a local integration test.
- **Do not leave `file:` path or tarball dependencies** in delivered `package.json` / lockfiles.
- After `npm link` or local tarball tests, restore registry installs (`npm unlink`, reinstall) before handoff.
- Cross-branch merges: run **`npm run setup-git`** once per clone so `.gitattributes` `merge=ours` keeps pins on the branch you merge into; then `sync-deps` / `sync-deps:prod` only when bumping pins.

### Changelog

Log **substantive** user- or integrator-visible changes in root [`CHANGELOG.md`](CHANGELOG.md) ([Keep a Changelog](https://keepachangelog.com/)).

- **`[Unreleased]`:** experimental catalogue games only (see changelog header). When a new game still has **`experimental` in `gameinfo.flags`**, **do not** add dated-section bullets for that game’s fixes or features — only extend the `[Unreleased]` new-games list if needed.
- **Shipped work:** append under the **single** `[1.0.0-ci]` section for the **current calendar month** — bump that section’s date to today when adding bullets; do **not** create a new dated header per commit or per PR. Game-specific bullets belong here only after the game has left the experimental catalogue (production-visible).
- **Never** leave multiple `## [1.0.0-ci] - YYYY-MM-*` headers in the same month.

Cursor: [`.cursor/rules/changelog-monthly.mdc`](.cursor/rules/changelog-monthly.mdc).

### Internationalization

- **English `apgames` / `apresults`:** author sources under `locale-src/en/**` and `gameApgamesEn` / `gameApresultsEn` in `src/games/<uid>.ts`; run [`npm run locale-en -- merge --write`](package.json) and commit merged [`locales/en/apgames.json`](locales/en/apgames.json) / [`locales/en/apresults.json`](locales/en/apresults.json). **Never hand-edit** merged JSON. See [`docs/i18n.md`](docs/i18n.md) and `.cursor/rules/apgames-en-sources.mdc` / `apresults-en-sources.mdc`.
- Do not hand-edit other `locales/*` languages or gameslib `locale-src/{de,fr,it,es-US}/` tracking files.
- **Nested locale JSON (all AP repos):** for dotted i18next paths (`t("Foo.bar")`), use **nested objects** in JSON (`"Foo": { "bar": "…" }`). Do **not** use a single key whose name contains a dot (`"Foo.bar": "…"`). Flat keys break front `scripts/translate.mjs` (managed `public/locales` never update; only `locale-src` sidecars drift).
- No optional-parenthesis plurals (`piece(s)`). Use i18next pairs: `KEY_one`, `KEY_other`.

### Documentation (vendor-synced repos)

Human docs ship from the [docs](https://github.com/AbstractPlay/docs) site ([docs.abstractplay.com](https://docs.abstractplay.com/)). Content is authored under each product repo’s `docs/` and aggregated via submodules; **`main` merges dispatch `dep_update_prod`**, which runs **`docs:check`** on vendored tips. Broken docs in gameslib/renderer/backend block prod deploy.

- New published page (`docs/**/*.md`, not `_`-prefixed) → that repo’s [`docs/nav.json`](docs/nav.json) (`slug` without `.md`).
- **Internal links** in `docs/**/*.md`: use **published paths** with trailing slash (`/gameslib/creating-games/`, `/renderer/homeworlds-layout/`, `/backend/.../`), **not** `other-page.md`, `./foo.md`, or `../foo.md`. `docs:check` resolves links from the **page URL** (e.g. `/renderer/engines/`), so relative `.md` targets become wrong paths and fail CI. Copy URL style from that repo’s `docs/index.md`.
- **Renderer only:** `docs/samples/*.json` — sheet legend glyphs use **`paint`**, not `colour` / `colour2`; enforced by `npm test`.
- Fix content in the **owning repo**, not copies under `docs/vendor/*` in the docs checkout.

### DynamoDB (single-table ops)

Default to the **narrowest read path**; full-table **`Scan` is forbidden** in maintained ops scripts and Lambdas unless there is genuinely no key (no partition, no GSI, no id) and a human has accepted the cost for a one-off audit.

- Prefer **`GetItem`** when you have the full key; **`Query`** on `pk` (and `begins_with(sk, …)` when you can) for partition-local iteration.
- A **`Scan` with `FilterExpression`** still walks **every item in the table** — it is not a scoped read. Do not use it as a substitute for `Query` on a known partition (e.g. `pk = 'GAME'`).
- Avoid misleading logs (`Scanned N rows`) when the code uses `Query` or `GetItem`; say what the API actually did.
- node-backend and crons: durable CLIs live under `scripts/`; follow this policy there first (most regressions come from backfill/reconcile tools).

### Secrets

Never commit `.env`, API keys, tokens, or credentials. `bin/state.json` is scratch debug output only.

### AI assistants

Do **not** `git commit`, `git push`, or amend commits unless the human explicitly asks. Read-only `git status`, `diff`, and `log` are fine.

---

## Layout and workflow

| Area | Purpose |
|------|---------|
| `src/games/<uid>.ts` | Game implementation (`static gameinfo` drives registry) |
| `src/common/` | Shared graphs, flags, decktet, serialization, etc. |
| `test/games/` | Per-game Mocha tests |
| `test/fixtures/` | Shared deterministic fixtures |
| `locale-src/en/apgames/shared/`, `gameApgamesEn` | English `apgames` sources (merge → `locales/en/apgames.json`) |
| `locale-src/en/apresults/`, `locales/en/apresults.json` | English `apresults` sources → merged runtime file |
| `docs/` | Contributor documentation (vendor-synced to docs site) |

1. Fork and branch from **`develop`**.
2. After adding/changing `gameinfo`, run `npm run generate-registry` (or any test/build).
3. New games: add **`"experimental"` to `gameinfo.flags`** until production-ready (not a top-level `gameinfo` property — only variants and alternative displays use `experimental: boolean` on their entries). See [docs/flags.md](docs/flags.md).
4. **Scaffold `test/games/<uid>.test.ts` from the game’s rules** (sources cited in `gameinfo` / design notes) **before or alongside** the first implementation pass — see **Tests → New games** below.
5. Guide: [docs/creating-games.md](docs/creating-games.md).
6. **`validateMove` / `complete`:** see [docs/game-object.md](docs/game-object.md#validatemove-and-complete) (`1` done, `0` optional extra input, `-1` required input missing).

## Commands

| Command | When |
|---------|------|
| `npm run test0` | Fast local loop — edit script in `package.json` to point at one file or `--grep` |
| `npm test` | Full Mocha suite (CI); `pretest` runs typecheck + registry |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | Weblate keys, game names locale, JSON format, ESLint |
| `npm run build` | Release compile, registry check, lint |
| `npm run docs:check` | Full site check via sibling `../docs` (syncs this repo into `vendor/gameslib`, runs `docs:check`; CI sets `AP_DOCS_ROOT`) |
| `npm run json2ts` | Regenerate `.d.ts` from JSON schemas |

Shared code (`src/common/**`, `src/games/_turn-model.ts`, registry/locale scripts): run **full** `npm test` before merge.

## Tests

Tests must be **self-contained** and **deterministic**.

- Inputs live **inline** in the test file or in **`test/fixtures/`** only.
- **Never** read `bin/`, `docs/`, `src/`, or other repo paths at test runtime (`readFileSync("bin/state.json")`, `import` of JSON outside `test/`, etc.). CI cwd must not matter.
- Reproduce bugs from `bin/state.json` by **copying** state into a fixture, not pointing tests at `bin/`.
- After `new SomeGame(...)`, set `hands`, `board`, `deferred`, and every seat that affects assertions — do not rely on random deals.
- **No flaky randomness:** do not `randomMove()` / `move(randomMove())` and then assert specific follow-on state (cells, scores, `complete` on a named next move). Use **fixed move strings** or fixtures. `randomMove` tests are only for legality/format; pin `Math.random` when the engine deals or shuffles (see `test/games/golomb.test.ts`). Details: `.cursor/rules/test-fixtures.mdc` (Randomness section).
- Assert **behaviour and contracts** (ordering, presence, public APIs), not tunable visuals or private legend key strings when a pattern-based check is enough.
- Do **not** assert **`experimental`** in per-game tests (transitory catalogue metadata). Test stable `flags` when behaviour depends on them; registry filtering stays in `test/registry-filter.test.ts`.

Cursor: [`.cursor/rules/test-fixtures.mdc`](.cursor/rules/test-fixtures.mdc), [`.cursor/rules/test-contracts.mdc`](.cursor/rules/test-contracts.mdc).

### New games

When adding a game, **always** create an initial test file grounded in **rule contracts**, not in whatever structure or helpers the implementation happened to use.

- **Derive cases from the rules:** starting setup (board, hands, piles, turn order, variants), legal vs illegal moves, scoring, captures, phase changes, win/draw/stalemate (EOG), and any hidden-information or simultaneous-play rules. Name tests after behaviours (“cannot jump own piece”, “threefold repetition draws”) not after private methods.
- **Write against outcomes:** `move()`, `getMoveList()`, `gameover`, `winner`, `serialize`/`restore`, chat log parity when customized — whatever players and integrators depend on — not on internal field names, call order, or incidental constructor defaults unless those defaults *are* part of the published rules.
- **Fixtures express positions from the rules** (inline or `test/fixtures/`): “white to move, black wins on capture” rather than “state after my `refillPending` runs”.
- **Later tests are fine** for specific subroutines, regressions, render/legend edge cases, or refactors — add them once core rule coverage exists; do not replace rule-based tests with tests that only mirror the current code path.

If implementation and a rule-based test disagree, **fix the implementation** (or clarify the spec with the human); do not weaken the test to match the first draft of the code.

**Local scope:** one game or narrow surface → `npm run test0` on that file. Touching shared helpers → full `npm test`. See [docs/testing.md](docs/testing.md).

## Schemas

After editing `src/schemas/*.json`, run `npm run json2ts`. Generated headers should use `eslint-disable @typescript-eslint/naming-convention` (not `tslint:disable`) — see [README.md](README.md).

## Documentation

Published: [docs.abstractplay.com/gameslib/](https://docs.abstractplay.com/gameslib/). See **Documentation (vendor-synced repos)** above for link/nav rules.

- Changing **`GameBase`**, **`gameinfo.json`**, or public API → update **`docs/`** in the same PR.
- **Catalog pages** (`meta-games.md`, `categories.md`) are generated — run `npm run gen-docs-catalog` or let `docs:check` regenerate them; do not hand-edit gitignored outputs.
- After `docs/` edits: `npm run docs:check` (sibling `../docs`); fix every **`ERROR:`** (broken `vendor/gameslib` links).

## Contact

[#dev-curious on Discord](https://discord.abstractplay.com)

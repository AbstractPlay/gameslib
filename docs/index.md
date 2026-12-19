# Games Library

`@abstractplay/gameslib` contains TypeScript implementations of all Abstract Play games. The front end and back end load games through a small public API.

## Documentation

- [Meta-game catalog](/gameslib/meta-games/) — alphabetical display names and `metaGame` uids (generated at docs build)
- [Categories & tags](/gameslib/categories/) — tag vocabulary and games per tag (`categories.prose.md` + generated lists)
- [Creating games](/gameslib/creating-games/) — workflow, **choosing a base class**, helpers, renderer, PR
- [API](/gameslib/api/) — `GameFactory`, `gameinfo`, `resolveGameFlags`
- [gameinfo metadata](/gameslib/gameinfo/) — schema (`gameinfo.json`), `customizations`, `player` palette tags
- [Game object](/gameslib/game-object/) — `GameBase` contract, turn model, **`validateMove` / `complete`**, mixin hooks, and `recordExportExclude` for gamerecord export
- [Flags](/gameslib/flags/) — `gameinfo` flags reference
- [Variants](/gameslib/variants/) — optional rules, constraint fields, constructor helper
- [Helpers](/gameslib/helpers/) — grids, graphs, serialization, and shared utilities
- [i18n](/gameslib/i18n/) — translation files
- [Examples by feature](/gameslib/examples/by-feature/) — which games use which helpers

## Resources

- [Renderer docs](/renderer/) — board JSON schema
- [Renderer playground](https://renderer.dev.abstractplay.com) — experiment with `render()` output
- [Gameslib playground](https://gameslib.dev.abstractplay.com) — run games in the browser
- [Developer docs](https://docs.abstractplay.com/) — platform overview and repository index
- [Discord #dev-curious](https://discord.abstractplay.com)

*Last verified against `develop` branch.*

When changing `GameBase`, `gameinfo.json`, or public exports, update `/docs` in the same PR.

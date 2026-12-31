import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseLocaleEnArgv } from "../../scripts/lib/locale-en-cli.mjs";

describe("locale-en-cli parseLocaleEnArgv", () => {
    it("defaults to check when no subcommand", () => {
        const parsed = parseLocaleEnArgv([]);
        assert.deepEqual(parsed.subcommands, ["check"]);
    });

    it("chains check and keys", () => {
        const parsed = parseLocaleEnArgv(["check", "keys", "--warn", "--strict", "--summary"]);
        assert.deepEqual(parsed.subcommands, ["check", "keys"]);
        assert.equal(parsed.warn, true);
        assert.equal(parsed.strict, true);
        assert.equal(parsed.summary, true);
    });

    it("parses single explicit subcommand", () => {
        const parsed = parseLocaleEnArgv(["merge", "--write", "apgames"]);
        assert.deepEqual(parsed.subcommands, ["merge"]);
        assert.equal(parsed.write, true);
        assert.deepEqual(parsed.namespaces, ["apgames"]);
    });
});
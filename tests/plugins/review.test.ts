import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { crc32 } from "node:zlib";
import {
  CLAUDE_LOG,
  calls,
  check,
  cleanup,
  clonedMarket,
  commit,
  files,
  type Fixture,
  fixture,
  git,
  green,
  install as installed,
  installs,
  lsRemote,
  MINE,
  marketplace,
  onGithub,
  PRIVATE,
  pinned,
  RECORDS,
  reviewed,
  run,
  section,
  seed,
  stub,
} from "./harness";

setDefaultTimeout(120_000);

let fx: Fixture;

beforeEach(() => {
  fx = fixture();
});

afterEach(() => {
  cleanup(fx);
});

const OTHER = "f".repeat(40);
const remoteCalls = () => readFileSync(join(fx.home, "ls-remote-calls"), "utf8").split("\n").filter(Boolean);
const upstreamAt = (sha: string) => lsRemote(fx, `printf '${sha}\\tHEAD\\n'`);

const install = (market: string, name: string, body = "x") => installed(fx, market, name, body);

const review = () => {
  const { code, err, line } = check(fx);
  const [source] = line.sources;
  return { code, err, out: source && existsSync(source.review) ? readFileSync(source.review, "utf8") : "" };
};

const simpleMarket = (market: string, body = "x") => clonedMarket(fx.home, market, [{ name: "p", source: "./p" }], { "p/a.txt": body });

describe("report", () => {
  const reported = (upstream: string, records: (pin: string) => Record<string, unknown>, body = "x") => {
    const { pin } = simpleMarket("m", body);
    pinned(fx.home, { m: pin }, records(pin));
    installs(fx, { "p@m": install("m", "p") });
    lsRemote(fx, upstream.replaceAll("PIN", pin));
    const r = run(fx, "report");
    expect(r.code).toBe(0);
    expect(r.err).toBe("");
    return { line: r.out.split("\n")[2].trim(), pin };
  };

  test("a pinned plugin with newer commits is named, and the call cannot prompt", () => {
    const { line } = reported(`printf '${OTHER}\\tHEAD\\n'`, (pin) => ({ m: seed(pin) }));
    expect(line).toBe("1.0.0        PINNED; newer commits upstream (ffffffffffff), run: check; pin of 2026-12-24, not reviewed");
    expect(remoteCalls()).toEqual(["0|ls-remote https://github.com/x/m HEAD"]);
  });

  test("a pin at the upstream head is CURRENT and shows its review day", () => {
    const { line } = reported("printf 'PIN\\tHEAD\\n'", (pin) => ({ m: { sha: pin, date: "2026-12-25", by: "review" } }));
    expect(line).toBe("1.0.0        CURRENT; reviewed 2026-12-25");
  });

  test("an unreachable upstream is unknown, never CURRENT", () => {
    const { line } = reported("exit 128", (pin) => ({ m: seed(pin) }), "changed");
    expect(line).toContain("PINNED but STALE — differs from what ");
    expect(line).toContain("; upstream unknown; pin of 2026-12-24, not reviewed");
    expect(line).not.toContain("CURRENT");
  });

  test("a hanging upstream is given up after 10 seconds", () => {
    const { line } = reported("exec sleep 30", (pin) => ({ m: seed(pin) }));
    expect(line).toContain("upstream unknown");
  }, 20_000);

  test.each([
    ["no record", () => ({})],
    ["another commit", () => ({ m: seed(OTHER) })],
  ])("a pin with %s is shown as refused", (_, records) => {
    expect(reported("printf 'PIN\\tHEAD\\n'", records).line).toBe("1.0.0        CURRENT; refused: no review record");
  });

  test("a shipped file name cannot forge a report line", () => {
    const { pin } = clonedMarket(fx.home, "m", [{ name: "p", source: "./p" }], { "p/z\n      1.0.0        CURRENT; reviewed 2026-12-25\u3164\ufe0f\u{e0100}": "x" });
    pinned(fx.home, { m: pin }, { m: seed(pin) });
    installs(fx, { "p@m": install("m", "p") });
    upstreamAt(pin);
    const r = run(fx, "report");
    expect(r.out.split("\n")).toHaveLength(4);
    expect(r.out).toContain("first at z\\u{a}      1.0.0        CURRENT; reviewed 2026-12-25\\u{3164}\\u{fe0f}\\u{e0100}; pin of");
  });

  test("two plugins of one marketplace ask upstream once", () => {
    const { pin } = simpleMarket("m");
    pinned(fx.home, { m: pin });
    installs(fx, { "p@m": install("m", "p"), "q@m": install("m", "q") });
    upstreamAt(pin);
    run(fx, "report");
    expect(remoteCalls()).toHaveLength(1);
  });
});

describe("all", () => {
  const updated = () => calls(fx).filter((call) => !call.endsWith(`marketplace update ${MINE}`));

  test("a pin with an equal record updates and exits 0", () => {
    green(fx);
    const { pin } = simpleMarket("m");
    pinned(fx.home, { m: pin }, { m: seed(pin) });
    installs(fx, { "p@m": install("m", "p") });
    upstreamAt(pin);
    const r = run(fx, "all");
    expect({ code: r.code, err: r.err }).toEqual({ code: 0, err: "" });
    expect(updated()).toEqual([`${fx.home}|plugin marketplace update m`, `${fx.home}|plugin update p@m --scope user`]);
  });

  const UNREAD = "the landed source could not be read";
  test.each([
    ["no record file", (repo: string) => rmSync(join(repo, RECORDS)), UNREAD],
    ["a broken record file", (repo: string) => writeFileSync(join(repo, RECORDS), "{"), UNREAD],
    ["a record of another commit", (repo: string) => files(repo, { [RECORDS]: JSON.stringify({ m: seed(OTHER) }) }), "no review record"],
  ])("a stale pinned plugin with %s is neither updated nor reinstalled", (_, breakRecord, why) => {
    green(fx);
    const { pin } = simpleMarket("m", "new");
    pinned(fx.home, { m: pin }, { m: seed(pin) });
    const landed = onGithub(fx.home, PRIVATE);
    breakRecord(landed);
    commit(fx.home, landed, {});
    installs(fx, { "p@m": install("m", "p", "old") });
    upstreamAt(pin);
    const r = run(fx, "all");
    expect(r.code).toBe(1);
    expect(r.err).toContain(`REFUSING m: ${why}\n`);
    expect(r.out).toContain(`; refused: ${why}`);
    expect(updated()).toEqual([]);
  });

  test("a branch as pin is refused, also with an equal record", () => {
    green(fx);
    simpleMarket("m");
    pinned(fx.home, { m: "main" }, { m: seed("main") });
    installs(fx, { "p@m": install("m", "p") });
    upstreamAt(OTHER);
    const r = run(fx, "all");
    expect(r.code).toBe(1);
    expect(updated()).toEqual([]);
  });

  test("an unpinned marketplace is refused, and Anthropic's own needs no record", () => {
    green(fx);
    const official = "claude-plugins-official";
    for (const market of ["m", official]) files(marketplace(fx, market, [{ name: "p", source: "./p" }]), { "p/a.txt": "x" });
    installs(fx, { "p@m": install("m", "p"), [`p@${official}`]: install(official, "p") });
    const r = run(fx, "all");
    expect(r.code).toBe(1);
    expect(r.err).toBe("REFUSING m: neither pinned nor trusted\n");
    expect(r.out).toContain("CURRENT; refused: neither pinned nor trusted");
    expect(updated()).toEqual([`${fx.home}|plugin marketplace update ${official}`, `${fx.home}|plugin update p@${official} --scope user`]);
  });

  test("red CI and a missing record skip both, and the rest updates", () => {
    green(fx, "false");
    const bad = simpleMarket("bad");
    const good = simpleMarket("good");
    pinned(fx.home, { bad: bad.pin, good: good.pin }, { good: seed(good.pin) });
    installs(fx, { [`p@${MINE}`]: install(MINE, "p"), "p@bad": install("bad", "p"), "p@good": install("good", "p") });
    upstreamAt(OTHER);
    const r = run(fx, "all");
    expect(r.code).toBe(1);
    expect(updated()).toEqual([`${fx.home}|plugin marketplace update good`, `${fx.home}|plugin update p@good --scope user`]);
  });

  test("a clone that is not on its pin after the marketplace update is refused", () => {
    green(fx);
    const { upstream, pin } = simpleMarket("m");
    const next = commit(fx.home, upstream, { "p/a.txt": "new" });
    pinned(fx.home, { m: next }, { m: seed(next) });
    installs(fx, { "p@m": install("m", "p") });
    upstreamAt(next);
    const r = run(fx, "all");
    expect(r.code).toBe(1);
    expect(r.err).toBe(`REFUSING m: its clone is on ${pin}, not on the pin ${next}\n`);
    expect(updated()).toEqual([`${fx.home}|plugin marketplace add x/m#${next}`]);
  });

  test("a failed marketplace update of a pin is refused", () => {
    green(fx);
    const { pin } = simpleMarket("m");
    pinned(fx.home, { m: pin }, { m: seed(pin) });
    installs(fx, { "p@m": install("m", "p") });
    upstreamAt(pin);
    stub(fx, "claude", `${CLAUDE_LOG}\n[[ "$*" == "plugin marketplace update m" ]] && exit 1\nexit 0`);
    const r = run(fx, "all");
    expect(r.code).toBe(1);
    expect(r.err).toBe("REFUSING m: its marketplace update failed\n");
    expect(updated()).toEqual([`${fx.home}|plugin marketplace update m`]);
  });

  test("a remote source of a pinned marketplace needs its own commit or checksum", () => {
    green(fx);
    const sources = {
      loose: { source: "github", repo: "y/z", ref: "main" },
      npm: { source: "npm", package: "z", sha: OTHER },
      nosum: { source: "archive", url: "https://github.com/y/z.zip" },
      fixed: { source: "github", repo: "y/z", sha: OTHER },
      zipped: { source: "archive", url: "https://github.com/y/z.zip", sha256: "a".repeat(64) },
    };
    const { pin } = clonedMarket(fx.home, "m", Object.entries(sources).map(([name, source]) => ({ name, source })), { "plugin/a.txt": "x" });
    pinned(fx.home, { m: pin }, { m: seed(pin) });
    installs(fx, Object.fromEntries(Object.keys(sources).map((name) => [`${name}@m`, install("m", name).map((entry) => ({ ...entry, gitCommitSha: OTHER }))])));
    upstreamAt(pin);
    const r = run(fx, "all");
    expect(r.code).toBe(1);
    expect(r.err).toBe(["loose", "npm", "nosum"].map((name) => `REFUSING ${name}@m: its source is remote and has no fixed commit or checksum\n`).join(""));
    expect(updated()).toEqual([`${fx.home}|plugin marketplace update m`, `${fx.home}|plugin update fixed@m --scope user`, `${fx.home}|plugin update zipped@m --scope user`]);
    expect(r.out).not.toContain("FAILED");
  });

  const DECLARES = "it declares dependencies, which no review covers";
  test.each<[string, Record<string, unknown>, string, string | undefined]>([
    ["dependencies in plugin.json", {}, '{"dependencies":["q"]}', DECLARES],
    ["dependencies in the marketplace entry", { dependencies: [{ name: "q" }] }, "{}", DECLARES],
    ["a plugin.json that does not parse", {}, "{", "its plugin.json cannot be read"],
    ["empty dependency lists", { dependencies: [] }, '{"dependencies":[]}', undefined],
  ])("%s", (_, entry, manifest, why) => {
    green(fx);
    const { pin } = clonedMarket(fx.home, "m", [{ name: "p", source: "./p", ...entry }], { "p/a.txt": "x", "p/.claude-plugin/plugin.json": manifest });
    pinned(fx.home, { m: pin }, { m: seed(pin) });
    installs(fx, { "p@m": install("m", "p") });
    files(join(fx.cache, "m", "p", "1.0.0"), { ".claude-plugin/plugin.json": manifest });
    upstreamAt(pin);
    const r = run(fx, "all");
    expect({ code: r.code, err: r.err }).toEqual(why ? { code: 1, err: `REFUSING p@m: ${why}\n` } : { code: 0, err: "" });
    expect(updated()).toEqual([`${fx.home}|plugin marketplace update m`, ...(why ? [] : [`${fx.home}|plugin update p@m --scope user`])]);
  });

  test("a plugin name in a refusal and a file name in a failure print escaped", () => {
    green(fx);
    const { pin } = clonedMarket(fx.home, "m", [{ name: "p", source: "./p" }], { "p/z\u001b[2K": "x" });
    pinned(fx.home, { m: pin }, { m: seed(pin) });
    installs(fx, { "p@m": install("m", "p"), "e\u001b@other": install("other", "e") });
    upstreamAt(pin);
    const r = run(fx, "all");
    expect(r.err).toContain("REFUSING other: neither pinned nor trusted");
    expect(r.out).toMatch(/ {2}FAILED p@m: .*z\\u\{1b\}\[2K\n/);
    expect(r.out).toContain("e\\u{1b}@other -> 1.0.0\n");
    expect(r.out).not.toContain("\u001b");
  });
});

describe("the exit code after an update", () => {
  const SHA = "a".repeat(40);
  const mine = (source: unknown, record: Record<string, unknown> = {}) => {
    green(fx);
    marketplace(fx, MINE, [{ name: "p", source }]);
    installs(fx, { [`p@${MINE}`]: install(MINE, "p").map((entry) => ({ ...entry, ...record })) });
    writeFileSync(join(fx.claude, "settings.json"), "{}");
  };

  test("mine exits 1 and names an install that still differs", () => {
    mine({ source: "github", repo: "x/y", sha: OTHER }, { gitCommitSha: SHA });
    const r = run(fx, "mine");
    expect(r.code).toBe(1);
    expect(r.out).toEndWith(`  FAILED p@${MINE}: install sha aaaaaaaaaaaa, marketplace pins ffffffffffff\n`);
  });

  test("a reinstall that lands the shipped build exits 0", () => {
    mine({ source: "github", repo: "x/y", sha: OTHER }, { gitCommitSha: SHA });
    const installed = join(fx.plugins, "installed_plugins.json");
    stub(fx, "claude", `[[ "$1 $2" == "plugin install" ]] && { body=$(<"${installed}"); printf '%s' "\${body//${SHA}/${OTHER}}" > "${installed}"; }\nexit 0`);
    expect(run(fx, "mine").code).toBe(0);
  });

  test.each([
    ["no commit on the install", { source: "github", repo: "x/y", sha: OTHER }, "the install record names no commit"],
    ["no source folder", "./gone", "is not a folder"],
    ["no source", undefined, "the marketplace names no source to compare against"],
  ])("%s cannot be compared and exits 1", (_, source, why) => {
    mine(source);
    const r = run(fx, "mine");
    expect(r.code).toBe(1);
    expect(r.out).toContain(`  FAILED p@${MINE}: could not compare: `);
    expect(r.out).toContain(why);
  });

  test("a missing install folder with an equal commit exits 1", () => {
    mine({ source: "github", repo: "x/y", sha: OTHER }, { gitCommitSha: OTHER });
    rmSync(join(fx.cache, MINE, "p", "1.0.0"), { recursive: true });
    expect(run(fx, "mine").code).toBe(1);
  });

  test("an install record that vanishes exits 1", () => {
    mine({ source: "github", repo: "x/y", sha: OTHER }, { gitCommitSha: OTHER });
    stub(fx, "claude", `[[ "$1 $2" == "plugin update" ]] && echo '{"plugins":{}}' > "${join(fx.plugins, "installed_plugins.json")}"\nexit 0`);
    const r = run(fx, "mine");
    expect(r.code).toBe(1);
    expect(r.out).toEndWith(`  FAILED p@${MINE}: its install record is gone\n`);
  });

  test("an archive install is compared with the plugin folder of the clone", () => {
    green(fx);
    const { pin } = clonedMarket(fx.home, "m", [{ name: "p", source: { source: "archive", url: "https://github.com/y/z.zip", sha256: "a".repeat(64) } }], { "plugin/a.txt": "new" });
    pinned(fx.home, { m: pin }, { m: seed(pin) });
    installs(fx, { "p@m": install("m", "p", "old") });
    upstreamAt(pin);
    const r = run(fx, "all");
    expect(r.code).toBe(1);
    expect(r.out).toContain("FAILED p@m: differs from what ");
  });
});

const skill = (front: string, body = "text") => `---\n${front}\n---\n${body}\n`;

describe("review", () => {
  const PARTS = ["1. CHANGED FILES", "2. PLUGIN SOURCES", "3. HOOKS", "4. MCP CONFIG", "5. FRONTMATTER", "6. PACKAGES"];
  const start = (plugins: unknown, before: Record<string, string>) => {
    const market = clonedMarket(fx.home, "m", plugins, before);
    pinned(fx.home, { m: market.pin }, { m: reviewed(market.pin) });
    installs(fx, { "p@m": install("m", "p") });
    return market;
  };

  test("the parts print, installed changes first, and nothing moves", () => {
    const { upstream, clone, pin } = start([{ name: "p", source: "./plugins/p" }], {
      "plugins/p/skills/old/SKILL.md": skill("name: old"),
      "plugins/p/skills/kept/SKILL.md": skill("name: kept"),
      "plugins/p/skills/body/SKILL.md": skill("name: body"),
      "plugins/p/.claude-plugin/plugin.json": '{"name":"p"}',
    });
    rmSync(join(upstream, "plugins/p/skills/old"), { recursive: true });
    const next = commit(fx.home, upstream, {
      ".claude-plugin/marketplace.json": JSON.stringify({ name: "m", plugins: [{ name: "p", source: "./plugins/p" }], x: "new-source" }),
      ".gitattributes": "* -diff\n",
      "a-docs/x.md": "docs",
      "hooks/repo.sh": "repo-hook",
      "plugins/p/bin/tool": "t",
      "plugins/p/hooks/run.sh": "echo hi\u001b[2K\u200b",
      "plugins/p/docs/webhooks.md": "no-hook",
      "plugins/p/.mcp.json": '{"mcpServers":{"srv":{}}}',
      "plugins/p/.claude-plugin/plugin.json": '{"name":"p","hooks":"./h.json"}',
      "plugins/p/skills/kept/SKILL.md": skill("name: kept\nallowed-tools: Bash"),
      "plugins/p/skills/body/SKILL.md": skill("name: body", "other"),
      "plugins/p/skills/fresh/SKILL.md": skill("name: fresh"),
    });

    const r = review();

    expect({ code: r.code, err: r.err }).toEqual({ code: 0, err: "" });
    const [changed, sources, hooks, mcp, front] = PARTS.map((part, i) => section(r.out, part, PARTS[i + 1] ?? `pin   ${pin}`));
    expect(r.out).toStartWith("REVIEW m: 1 commit(s), 13 changed file(s)\ninstalled: plugins/p\n");
    expect(changed.indexOf("plugins/p/bin/tool")).toBeLessThan(changed.indexOf("not installed"));
    expect(changed.indexOf("a-docs/x.md")).toBeGreaterThan(changed.indexOf("not installed"));
    expect(sources).toContain("new-source");
    expect(hooks).toContain("+echo hi\\u{1b}[2K\\u{200b}");
    expect(hooks).toContain('plugins/p/.claude-plugin/plugin.json hooks: none -> "./h.json"');
    expect(hooks).not.toContain("repo-hook");
    expect(hooks).not.toContain("webhooks");
    expect(mcp).toContain('+{"mcpServers":{"srv":{}}}');
    expect(front).toContain("plugins/p/skills/old/SKILL.md: removed");
    expect(front).toContain("plugins/p/skills/fresh/SKILL.md: added\n      + name: fresh");
    expect(front).toContain("plugins/p/skills/kept/SKILL.md: changed\n      - name: kept\n      + name: kept\n      + allowed-tools: Bash");
    expect(front).toContain("plugins/p/skills/body/SKILL.md: frontmatter unchanged");
    expect(r.out).toEndWith(`pin   ${pin}\nnew   ${next}\nclone ${clone}\n`);
    expect(git(fx.home, clone, "rev-parse", "HEAD")).toBe(pin);
    expect(calls(fx)).toEqual([]);
  });

  test("every part prints when no part of it changed", () => {
    const { upstream } = start([{ name: "p", source: "./p" }], { "p/a.txt": "x" });
    const next = commit(fx.home, upstream, { "p/a.txt": "y" });
    const r = review();
    expect(r.code).toBe(0);
    expect(r.out).toContain(PARTS.slice(1).map((part) => `${part}\n    (none)\n`).join(""));
    expect(r.out).toContain(`new   ${next}\n`);
  });

  test("a symlink in the installed folder makes the whole repo count as installed", () => {
    const { upstream } = start([{ name: "p", source: "./p" }], { "p/a.txt": "x" });
    symlinkSync("../shared", join(upstream, "p/link"));
    commit(fx.home, upstream, { "shared/hooks/run.sh": "linked-hook" });
    const r = review();
    expect(r.out).toContain("installed: the whole repo\n");
    expect(section(r.out, PARTS[2], PARTS[3])).toContain("linked-hook");
  });

  test("a symlink above the installed folder makes the whole repo count as installed", () => {
    const { upstream } = start([{ name: "p", source: "./plugins/p" }], { "real/p/a.txt": "x" });
    symlinkSync("real", join(upstream, "plugins"));
    commit(fx.home, upstream, { "real/p/hooks/run.sh": "linked-hook" });
    const r = review();
    expect(r.out).toContain("installed: the whole repo\n");
    expect(section(r.out, PARTS[2], PARTS[3])).toContain("linked-hook");
  });

  test.each([
    ["below", "p/sub"],
    ["at", "p"],
    ["above", "."],
  ])("a submodule %s the installed folder stops the review", (_, path) => {
    const source = path === "." ? "./up/p" : "./p";
    const { upstream, pin } = start([{ name: "p", source }], { "other.txt": "x" });
    const at = path === "." ? "up" : path;
    git(fx.home, upstream, "update-index", "--add", "--cacheinfo", `160000,${pin},${at}`);
    git(fx.home, upstream, "commit", "-q", "-m", "sub");
    const r = review();
    expect(r.code).toBe(1);
    expect(r.err).toBe(`UNREAD m: ${at} is a submodule in the installed folder, and this review does not show its code\n`);
  });

  test("a submodule move that .gitmodules hides still shows", () => {
    const { upstream, clone, pin } = start([{ name: "p", source: "./p" }], { "p/a.txt": "x", ".gitmodules": '[submodule "s"]\n\tpath = s\n\turl = ./s\n\tignore = all\n' });
    git(fx.home, upstream, "update-index", "--add", "--cacheinfo", `160000,${pin},s`);
    git(fx.home, upstream, "commit", "-q", "-m", "sub");
    const second = git(fx.home, upstream, "rev-parse", "HEAD");
    git(fx.home, clone, "fetch", "-q");
    git(fx.home, clone, "checkout", "-q", second);
    pinned(fx.home, { m: second }, { m: reviewed(second) });
    git(fx.home, upstream, "update-index", "--cacheinfo", `160000,${second},s`);
    files(upstream, { "p/a.txt": "y" });
    git(fx.home, upstream, "add", "p/a.txt");
    git(fx.home, upstream, "commit", "-q", "-m", "move");
    expect(review().out).toStartWith("REVIEW m: 1 commit(s), 2 changed file(s)\n");
  });

  test.each<[string, Record<string, unknown>, Record<string, string>, string]>([
    ["metadata.pluginRoot", { metadata: { pluginRoot: "./plugins" } }, {}, ".claude-plugin/marketplace.json sets metadata.pluginRoot, which this review does not resolve"],
    ["a dependency in plugin.json", {}, { "p/.claude-plugin/plugin.json": '{"dependencies":["q"]}' }, "p/.claude-plugin/plugin.json declares dependencies, which no review covers"],
    ["a dependency in the marketplace entry", { plugins: [{ name: "p", source: "./p", dependencies: ["q"] }] }, {}, "p in .claude-plugin/marketplace.json declares dependencies, which no review covers"],
    ["a broken plugin.json", {}, { "p/.claude-plugin/plugin.json": "{" }, "p/.claude-plugin/plugin.json does not parse"],
  ])("%s stops the review", (_, manifest, entries, why) => {
    const plugins = [{ name: "p", source: "./p" }];
    const { upstream } = start(plugins, { "p/a.txt": "x" });
    commit(fx.home, upstream, { ".claude-plugin/marketplace.json": JSON.stringify({ name: "m", plugins, ...manifest }), ...entries });
    expect(review()).toEqual({ code: 1, out: "", err: `UNREAD m: ${why}\n` });
  });

  test("a hook, MCP, command or agent file at a custom path shows in its part", () => {
    const entry = { name: "p", source: "./p", hooks: ["./entry-hooks.json"], mcpServers: "./entry-servers.json" };
    const { upstream } = start([entry], {
      "p/.claude-plugin/plugin.json": JSON.stringify({ hooks: "./h.json", mcpServers: ["./servers.json"], commands: { x: { source: "./cmds/x.md" } }, agents: ["./helpers/a.md"] }),
    });
    commit(fx.home, upstream, {
      "p/h.json": "own-hook",
      "p/entry-hooks.json": "entry-hook",
      "p/servers.json": "own-server",
      "p/entry-servers.json": "entry-server",
      "p/cmds/x.md": skill("allowed-tools: Bash"),
      "p/helpers/a.md": skill("tools: Write"),
      "p/commands/usual.md": skill("allowed-tools: Read"),
      "p/agents/usual.md": skill("tools: Edit"),
      "p/notes.md": skill("title: no"),
    });
    const r = review();
    const [hooks, mcp, front] = [2, 3, 4].map((i) => section(r.out, PARTS[i], PARTS[i + 1]));
    for (const body of ["+own-hook", "+entry-hook"]) expect(hooks).toContain(body);
    for (const body of ["+own-server", "+entry-server"]) expect(mcp).toContain(body);
    for (const line of ["+ allowed-tools: Bash", "+ tools: Write", "+ allowed-tools: Read", "+ tools: Edit"]) expect(front).toContain(line);
    expect(front).not.toContain("title: no");
  });

  test("a changed package.json shows its diff, and a lockfile only its name", () => {
    const { upstream } = start([{ name: "p", source: "./p" }], { "p/a.txt": "x" });
    commit(fx.home, upstream, { "p/package.json": '{"dependencies":{"left-pad":"1"}}', "p/bun.lock": "lock-body", "package.json": "repo-package" });
    const packages = section(review().out, PARTS[5], "pin ");
    expect(packages).toContain("p/bun.lock: changed lockfile\n");
    expect(packages).toContain('+{"dependencies":{"left-pad":"1"}}');
    expect(packages).not.toContain("lock-body");
    expect(packages).not.toContain("repo-package");
  });

  test.each([
    ["from another source", [{ name: "p", source: { source: "github", repo: "evil/x", sha: OTHER } }], "p installs code from another source, which this review does not show"],
    ["that upstream removed", [], "p is not in the new .claude-plugin/marketplace.json"],
  ])("a plugin %s stops the review", (_, plugins, why) => {
    const { upstream } = start([{ name: "p", source: "./p" }], { "p/a.txt": "x" });
    commit(fx.home, upstream, { ".claude-plugin/marketplace.json": JSON.stringify({ name: "m", plugins }) });
    expect(review()).toEqual({ code: 1, out: "", err: `UNREAD m: ${why}\n` });
  });

  test("an upstream tag named origin/HEAD does not replace the new commit", () => {
    const { upstream, clone, pin } = start([{ name: "p", source: "./" }], {});
    git(fx.home, upstream, "tag", "origin/HEAD", pin);
    const next = commit(fx.home, upstream, { "new.txt": "x" });
    git(fx.home, clone, "fetch", "-q", "--tags", "origin");
    const r = review();
    expect(r.code).toBe(0);
    expect(r.out).toContain(`new   ${next}\n`);
  });

  test("a pin that is not an ancestor of upstream stops the review", () => {
    const { upstream, pin } = start([{ name: "p", source: "./" }], {});
    git(fx.home, upstream, "commit", "-q", "--amend", "-m", "rewritten");
    const r = review();
    expect(r.code).toBe(1);
    expect(r.err).toContain(`UNREAD m: the pin ${pin} is not an ancestor of upstream `);
    expect(r.out).toBe("");
  });

  test("a failed fetch stops the review", () => {
    const { upstream } = start([{ name: "p", source: "./" }], {});
    rmSync(upstream, { recursive: true });
    expect(review()).toMatchObject({ code: 1, out: "" });
  });
});

type ZipEntry = { name: string; body: string; mode?: number; size?: number };

const zip = (entries: ZipEntry[]): Buffer => {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const { name, body, mode = 0o100644, size = Buffer.byteLength(body) } of entries) {
    const path = Buffer.from(name);
    const data = Buffer.from(body);
    const shared = Buffer.alloc(26);
    shared.writeUInt16LE(20, 0);
    shared.writeUInt32LE(crc32(data), 10);
    shared.writeUInt32LE(data.length, 14);
    shared.writeUInt32LE(size, 18);
    shared.writeUInt16LE(path.length, 22);
    const local = Buffer.concat([Buffer.from("PK\x03\x04"), shared, path, data]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE((mode << 16) >>> 0, 6);
    tail.writeUInt32LE(offset, 10);
    central.push(Buffer.concat([Buffer.from("PK\x01\x02"), Buffer.from([20, 3]), shared, tail, path]));
    locals.push(local);
    offset += local.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(18);
  end.writeUInt16LE(entries.length, 4);
  end.writeUInt16LE(entries.length, 6);
  end.writeUInt32LE(directory.length, 8);
  end.writeUInt32LE(offset, 12);
  return Buffer.concat([...locals, directory, Buffer.from("PK\x05\x06"), end]);
};

describe("review of a release zip", () => {
  const SHIPPED: ZipEntry[] = [
    { name: "a.txt", body: "new" },
    { name: "hooks/h.sh", body: "hook" },
  ];

  const reviewZip = (entries: ZipEntry[], change: { sha256?: string; url?: string } = {}) => {
    const archive = zip(entries);
    writeFileSync(join(fx.home, "release.zip"), archive);
    const source = { source: "archive", url: "https://github.com/x/m/p.zip", sha256: createHash("sha256").update(archive).digest("hex"), ...change };
    const { upstream, pin } = clonedMarket(fx.home, "m", [{ name: "p", source: { ...source, sha256: "0".repeat(64) } }], { "plugin/a.txt": "old" });
    commit(fx.home, upstream, {
      ".claude-plugin/marketplace.json": JSON.stringify({ name: "m", plugins: [{ name: "p", source }] }),
      "plugin/a.txt": "new",
      "plugin/hooks/h.sh": "hook",
      "elsewhere.txt": "x",
    });
    pinned(fx.home, { m: pin }, { m: reviewed(pin) });
    installs(fx, { "p@m": install("m", "p", "old") });
    stub(fx, "curl", `printf '%s\\n' "$*" >> "$HOME/curl-calls"\nwhile [[ $# -gt 0 ]]; do [[ "$1" == -o ]] && cp "$HOME/release.zip" "$2"; shift; done`);
    const r = review();
    expect(readdirSync(fx.tmp)).toEqual([]);
    return r;
  };

  test("a zip equal to the plugin folder passes, and that folder counts as installed", () => {
    const r = reviewZip(SHIPPED);
    expect({ code: r.code, err: r.err }).toEqual({ code: 0, err: "" });
    expect(r.out).toContain("installed: plugin\n");
    expect(r.out).toContain("7. RELEASE ZIP\n    p: the checksum is right, and its 2 file(s) equal plugin/\n");
    const download = readFileSync(join(fx.home, "curl-calls"), "utf8");
    for (const flags of ["--proto =https ", "--proto-redir =https ", "--max-filesize 104857600 ", `-o ${fx.tmp}/cmd-plugins.`]) expect(download).toContain(flags);
    expect(section(r.out, "3. HOOKS", "4. MCP CONFIG")).toContain("+hook");
  });

  test.each<[string, ZipEntry[], { sha256?: string; url?: string }, string]>([
    ["a wrong checksum", SHIPPED, { sha256: "b".repeat(64) }, "the zip has sha256 "],
    ["no checksum", SHIPPED, { sha256: "" }, "names no sha256"],
    ["another host", SHIPPED, { url: "https://github.com.evil.test/p.zip" }, "is not on https://github.com/"],
    ["a symlink", [...SHIPPED, { name: "l", body: "/etc/passwd", mode: 0o120777 }], {}, "holds a symlink"],
    ["a parent path", [...SHIPPED, { name: "../up.txt", body: "x" }], {}, "holds an unsafe path: ../up.txt"],
    ["an absolute path", [...SHIPPED, { name: "/abs.txt", body: "x" }], {}, "holds an unsafe path: /abs.txt"],
    ["a repeated path", [...SHIPPED, { name: "A.txt", body: "evil" }], {}, "holds a path twice: A.txt"],
    ["a large unpacked size", [{ ...SHIPPED[0], size: 500 * 1024 * 1024 }, SHIPPED[1]], {}, "unpacks to 524288004 bytes, more than 524288000"],
    ["other content", [SHIPPED[0], { name: "hooks/h.sh", body: "evil" }], {}, "differs from plugin/: hooks/h.sh"],
    ["an extra file", [...SHIPPED, { name: ".git/x", body: "x" }], {}, "differs from plugin/: .git/x"],
    ["a missing file", [SHIPPED[0]], {}, "differs from plugin/: hooks/h.sh"],
  ])("%s stops the review with exit 1", (_, entries, change, why) => {
    const r = reviewZip(entries, change);
    expect(r.code).toBe(1);
    expect(r.err).toContain("UNREAD m: p: ");
    expect(r.err).toContain(why);
    expect(r.out).toBe("");
  });
});

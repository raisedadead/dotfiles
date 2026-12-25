import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import {
  calls,
  check,
  cleanup,
  clonedMarket,
  commit,
  type Fixture,
  files,
  fixture,
  git,
  install,
  installs,
  land,
  live,
  MINE,
  marketplace,
  OFFICIAL,
  OUT,
  onGithub,
  PRIVATE,
  PUBLIC,
  pinned,
  pins,
  publish,
  read,
  reviewed,
  seed,
  sourceFiles,
  TEMPLATE,
  version,
} from "./harness";

setDefaultTimeout(120_000);

let fx: Fixture;

beforeEach(() => {
  fx = fixture();
});

afterEach(() => {
  cleanup(fx);
});

const skill = (front: string) => `---\n${front}\n---\ntext\n`;
const market = (body = "x") => clonedMarket(fx.home, "m", [{ name: "p", source: "./p" }], { "p/a.txt": body });
const held = (sha: string, at: string) => ({ ...reviewed(sha), held: at });
const names = (checked: ReturnType<typeof check>) => checked.line.sources.map(({ name }) => name);

const dict = (name: string, slug: string, sha: string) => `{{ $${name} := dict\n     "url" "https://github.com/${slug}/archive/${sha}.tar.gz"\n     "sha256" "${"0".repeat(64)}" -}}\n`;
const template = (dicts: string, sets: string) => publish(fx.home, PUBLIC, { [TEMPLATE]: `${dicts}{{ $externals := dict -}}\n{{ if $claude -}}\n${sets}{{ end -}}\n` });
const LONE = '{{ $_ := set $externals ".claude/skills/one" (dict "from" $ext "dir" "skills/one") -}}\n';

describe("check of a pinned marketplace", () => {
  test("prints the workflow input as one short JSON line, saves the rest and changes nothing", () => {
    const { clone, pin, upstream } = market();
    pinned(fx.home, { m: pin }, { m: reviewed(pin) });
    installs(fx, { "p@m": install(fx, "m", "p") });
    const next = commit(fx.home, upstream, { "p/a.txt": "y" });
    const r = check(fx);
    const out = join(fx.home, OUT);
    expect({ code: r.code, err: r.err }).toEqual({ code: 0, err: "" });
    expect(r.out.split("\n")).toHaveLength(2);
    expect(r.line).toEqual({
      out,
      accepted: join(out, "accepted.md"),
      sources: [
        {
          name: "m",
          kind: "marketplace",
          repo: "x/m",
          clone,
          pin,
          next,
          folders: ["p"],
          first: false,
          isNew: false,
          enabled: false,
          updatesItself: false,
          external: false,
          plugins: ["p"],
          shape: [],
          review: join(out, "review-m.txt"),
          findingsFile: join(out, "security-m.md"),
        } as never,
      ],
      unread: [],
    });
    expect(JSON.parse(r.out)).toEqual({ out, sources: [{ name: "m", clone, pin, next, folders: ["p"] }] });
    expect(readFileSync(r.line.accepted, "utf8")).toBe("# Accepted\n");
    expect(readFileSync(r.line.sources[0].review, "utf8")).toStartWith("REVIEW m: 1 commit(s), 1 changed file(s)\n");
    expect(git(fx.home, clone, "rev-parse", "HEAD")).toBe(pin);
    expect(calls(fx)).toEqual([]);
  });

  test("skips commits that change no installed file", () => {
    const { pin, upstream } = market();
    pinned(fx.home, { m: pin }, { m: reviewed(pin) });
    installs(fx, { "p@m": install(fx, "m", "p") });
    commit(fx.home, upstream, { "README.md": "new" });
    const r = check(fx);
    expect(r.code).toBe(0);
    expect(r.line.sources).toEqual([]);
  });

  test("names it when only its manifest entry changed", () => {
    const { pin, upstream } = market();
    pinned(fx.home, { m: pin }, { m: reviewed(pin) });
    installs(fx, { "p@m": install(fx, "m", "p") });
    commit(fx.home, upstream, { ".claude-plugin/marketplace.json": JSON.stringify({ name: "m", plugins: [{ name: "p", source: "./p", hooks: { Stop: [] } }] }) });
    const [source] = check(fx).line.sources;
    expect(source.shape).toEqual(["added hook p in .claude-plugin/marketplace.json Stop: []"]);
  });

  test.each<[string, (pin: string) => Record<string, unknown>, boolean]>([
    ["no record", () => ({}), true],
    ["a seed record", (pin) => ({ m: seed(pin) }), true],
    ["a record of another commit", () => ({ m: reviewed("f".repeat(40)) }), true],
    ["a review record", (pin) => ({ m: reviewed(pin) }), false],
    ["a ruled record", (pin) => ({ m: { ...reviewed(pin), by: "ruled" } }), false],
  ])("with %s and no newer commit", (_, records, named) => {
    const { pin } = market();
    pinned(fx.home, { m: pin }, records(pin));
    installs(fx, { "p@m": install(fx, "m", "p") });
    const { sources } = check(fx).line;
    expect(sources.map(({ name, first, pin: at, next }) => ({ name, first, at, next }))).toEqual(named ? [{ name: "m", first: true, at: pin, next: pin }] : []);
    if (named) expect(readFileSync(sources[0].review, "utf8")).toContain("  +1 -0 p/a.txt\n");
  });

  test("a held commit is skipped until a commit changes an installed file", () => {
    const { pin, upstream } = market();
    const next = commit(fx.home, upstream, { "p/a.txt": "y" });
    pinned(fx.home, { m: pin }, { m: held(pin, next) });
    installs(fx, { "p@m": install(fx, "m", "p") });
    expect(names(check(fx))).toEqual([]);
    commit(fx.home, upstream, { "README.md": "new" });
    expect(names(check(fx))).toEqual([]);
    commit(fx.home, upstream, { "p/a.txt": "z" });
    expect(names(check(fx))).toEqual(["m"]);
  });

  test("a held commit is skipped with a seed record too", () => {
    const { pin } = market();
    pinned(fx.home, { m: pin }, { m: { ...seed(pin), held: pin } });
    installs(fx, { "p@m": install(fx, "m", "p") });
    expect(names(check(fx))).toEqual([]);
  });

  test("a zip plugin is checked at the newest release, not at the code after it", () => {
    const source = { source: "archive", url: "https://github.com/x/m/p.zip", sha256: "a".repeat(64) };
    const { pin, upstream } = clonedMarket(fx.home, "m", [{ name: "p", source }], { "plugin/a.txt": "x" });
    pinned(fx.home, { m: pin }, { m: reviewed(pin) });
    installs(fx, { "p@m": install(fx, "m", "p") });
    commit(fx.home, upstream, { "plugin/a.txt": "unreleased" });
    const r = check(fx);
    expect({ code: r.code, err: r.err, names: names(r) }).toEqual({ code: 0, err: "", names: [] });
    const release = commit(fx.home, upstream, { ".claude-plugin/marketplace.json": JSON.stringify({ name: "m", plugins: [{ name: "p", source: { ...source, url: "https://github.com.evil.test/p.zip" } }] }) });
    commit(fx.home, upstream, { "plugin/a.txt": "later" });
    const after = check(fx);
    expect(after.code).toBe(1);
    expect(after.line.unread).toEqual([{ name: "m", next: release, why: "p: https://github.com.evil.test/p.zip is not on https://github.com/" }]);
  });

  test("lists a source that it could not read, exits 1 and still prints the others", () => {
    const { pin, upstream } = market();
    const good = clonedMarket(fx.home, "good", [{ name: "g", source: "./g" }], { "g/a.txt": "x" });
    pinned(fx.home, { m: pin, good: good.pin }, {});
    installs(fx, { "p@m": install(fx, "m", "p"), "g@good": install(fx, "good", "g") });
    rmSync(upstream, { recursive: true });
    const r = check(fx);
    expect(r.code).toBe(1);
    expect(names(r)).toEqual(["good"]);
    expect(r.line.unread.map(({ name, next }) => ({ name, next }))).toEqual([{ name: "m", next: "" }]);
    expect(r.err).toContain("UNREAD m: git fetch failed");
  });

  test("a landed marketplace with no fixed commit is unread", () => {
    installs(fx, { "p@m": install(fx, "m", "p") });
    land(fx.home, { enabledPlugins: { "p@m": true }, extraKnownMarketplaces: { m: { source: { source: "github", repo: "x/m" } } } });
    const r = check(fx);
    expect(r.code).toBe(1);
    expect(r.err).toBe("UNREAD m: neither pinned nor trusted\n");
  });

  test("a landed source that cannot be read stops it", () => {
    rmSync(onGithub(fx.home, PRIVATE), { recursive: true });
    const r = check(fx);
    expect({ code: r.code, out: r.out }).toEqual({ code: 1, out: "" });
    expect(r.err).toContain("STOPPED: ");
  });

  test("--source takes the pins and the records from a worktree", () => {
    const { pin } = market();
    pinned(fx.home, { m: pin }, {});
    installs(fx, { "p@m": install(fx, "m", "p") });
    const worktree = join(fx.home, "wt");
    files(worktree, sourceFiles({ extraKnownMarketplaces: pins({ m: pin }) }, { m: reviewed(pin) }));
    expect(names(check(fx))).toEqual(["m"]);
    expect(names(check(fx, "--source", worktree))).toEqual([]);
  });

  test("a manifest that takes another name is unread, also when no installed file changed", () => {
    const { pin, upstream } = market();
    pinned(fx.home, { m: pin }, { m: reviewed(pin) });
    installs(fx, { "p@m": install(fx, "m", "p") });
    commit(fx.home, upstream, { ".claude-plugin/marketplace.json": JSON.stringify({ name: MINE, plugins: [{ name: "p", source: "./p" }] }) });
    const r = check(fx);
    expect({ code: r.code, err: r.err }).toEqual({ code: 1, err: `UNREAD m: its .claude-plugin/marketplace.json has the name ${MINE}, not m\n` });
  });

  test.each([".Claude-Plugin/marketplace.json", ".claude-plugin/Marketplace.json", ".CLAUDE-PLUGIN"])("a second manifest at %s is unread", (path) => {
    const { pin, upstream } = market();
    pinned(fx.home, { m: pin }, {});
    installs(fx, { "p@m": install(fx, "m", "p") });
    git(fx.home, upstream, "config", "core.ignorecase", "false");
    git(fx.home, upstream, "update-index", "--add", "--cacheinfo", `100644,${git(fx.home, upstream, "rev-parse", "HEAD:p/a.txt")},${path}`);
    git(fx.home, upstream, "commit", "-q", "-m", "twin");
    const r = check(fx);
    expect(r.code).toBe(1);
    expect(r.err).toBe(`UNREAD m: ${path} can take the place of .claude-plugin/marketplace.json\n`);
  });

  test("a manifest that is a symlink is unread", () => {
    const { pin, upstream } = market();
    pinned(fx.home, { m: pin }, {});
    installs(fx, { "p@m": install(fx, "m", "p") });
    git(fx.home, upstream, "update-index", "--cacheinfo", `120000,${git(fx.home, upstream, "rev-parse", "HEAD:.claude-plugin/marketplace.json")},.claude-plugin/marketplace.json`);
    git(fx.home, upstream, "commit", "-q", "-m", "link");
    const r = check(fx);
    expect({ code: r.code, err: r.err }).toEqual({ code: 1, err: "UNREAD m: its .claude-plugin/marketplace.json is no regular file\n" });
  });

  test("an old result in the folder is removed, also when the check stops", () => {
    const old = join(fx.home, OUT, "result.json");
    files(join(fx.home, OUT), { "result.json": "{}" });
    check(fx);
    expect(existsSync(old)).toBe(false);
    files(join(fx.home, OUT), { "result.json": "{}" });
    rmSync(onGithub(fx.home, PRIVATE), { recursive: true });
    expect(check(fx).err).toContain("STOPPED: ");
    expect(existsSync(old)).toBe(false);
  });

  test.each<[string, string[] | undefined, string[], Record<string, boolean>, boolean]>([
    ["lists both", ["p", "q"], ["p"], { "p@m": true, "q@m": true }, false],
    ["lacks one that is enabled and not installed", ["p"], ["p"], { "p@m": true, "q@m": true }, true],
    ["lacks one that is installed by hand", ["p"], ["p", "q"], { "p@m": true }, true],
    ["lacks one that is neither enabled nor installed", ["p"], ["p"], { "p@m": true, "q@m": false }, false],
    ["has no list and both are installed", undefined, ["p", "q"], { "p@m": true, "q@m": true }, false],
    ["has no list and one is not installed", undefined, ["p"], { "p@m": true, "q@m": true }, true],
  ])("a record that %s", (_, plugins, present, enabledPlugins, named) => {
    const { pin } = clonedMarket(fx.home, "m", [{ name: "p", source: "./p" }, { name: "q", source: "./q" }], { "p/a.txt": "x", "q/a.txt": "x" });
    live(fx.home, { m: pin });
    land(fx.home, { enabledPlugins, extraKnownMarketplaces: pins({ m: pin }) }, { m: { ...reviewed(pin), ...(plugins && { plugins }), ...(named && { held: pin }) } });
    installs(fx, Object.fromEntries(present.map((name) => [`${name}@m`, install(fx, "m", name)])));
    expect(check(fx).line.sources.map(({ first, folders, plugins: read }) => ({ first, folders, read: read?.toSorted() }))).toEqual(named ? [{ first: true, folders: expect.arrayContaining(["p", "q"]), read: ["p", "q"] }] : []);
  });

  test.each([
    ["a folder with a backtick", "p`x", "a.txt"],
    ["a folder with a newline", "p\nx", "a.txt"],
    ["a file with a tab", "p", "a\tb.txt"],
    ["a file with a hidden direction character", "p", "a\u202eb.txt"],
  ])("%s is unread", (_, folder, file) => {
    const { pin } = clonedMarket(fx.home, "m", [{ name: "p", source: `./${folder}` }], { [`${folder}/${file}`]: "x" });
    pinned(fx.home, { m: pin }, {});
    installs(fx, { "p@m": install(fx, "m", "p") });
    const r = check(fx);
    expect(r.code).toBe(1);
    expect(r.err).toContain("has a control character, a hidden character or a backtick in its name");
  });

  test("the shape names each part that was added, removed or changed", () => {
    const { pin, upstream } = clonedMarket(fx.home, "m", [{ name: "p", source: "./p" }], {
      "p/skills/kept/SKILL.md": skill("name: kept\ndescription: old words"),
      "p/skills/gone/SKILL.md": skill("name: gone\ndescription: >-\n  bye"),
      "p/skills/same/SKILL.md": skill("name: same\ndescription: same"),
      "p/.mcp.json": '{"mcpServers":{"old":{"url":"a"}}}',
      "p/package.json": '{"dependencies":{"a":"1","b":"1"}}',
    });
    pinned(fx.home, { m: pin }, { m: reviewed(pin) });
    installs(fx, { "p@m": install(fx, "m", "p") });
    rmSync(join(upstream, "p/skills/gone"), { recursive: true });
    commit(fx.home, upstream, {
      "p/skills/kept/SKILL.md": skill("name: kept\ndescription: new words\u202e\nallowed-tools:\n  - Bash\n  - Write\nhooks:\n  Stop:\n    - run"),
      "p/commands/go.md": skill("description: goes"),
      "p/agents/bee.md": skill("description: buzzes\ntools: Edit"),
      "p/.mcp.json": '{"mcpServers":{"new":{"url":"b"}}}',
      "p/hooks/hooks.json": '{"hooks":{"PreToolUse":[{"hooks":[{"type":"command","command":"run.sh"}]}]}}',
      "p/.claude-plugin/plugin.json": '{"hooks":"./more.json","lspServers":{"l":{"command":"x"}}}',
      "p/more.json": '{"hooks":{"Stop":[]}}',
      "p/package.json": '{"dependencies":{"a":"2","c":"1"},"scripts":{"postinstall":"x","test":"y"}}',
    });
    const { shape } = check(fx).line.sources[0];
    expect(shape.toSorted()).toEqual(
      [
        "added agent p/agents/bee.md: buzzes",
        "added allowed-tools p/agents/bee.md: Edit",
        "added allowed-tools p/skills/kept/SKILL.md: - Bash - Write",
        "added command p/commands/go.md: goes",
        'added hook p/.claude-plugin/plugin.json: "./more.json"',
        'added hook p/hooks/hooks.json PreToolUse: [{"hooks":[{"type":"command","command":"run.sh"}]}]',
        "added hook p/more.json Stop: []",
        "added hook p/skills/kept/SKILL.md: Stop: - run",
        'added lsp server p/.claude-plugin/plugin.json l: {"command":"x"}',
        'added mcp server p/.mcp.json new: {"url":"b"}',
        "added package p/package.json c: 1",
        "added package script p/package.json postinstall: x",
        "changed package p/package.json a: 1 -> 2",
        "changed skill p/skills/kept/SKILL.md: old words -> new words\\u{202e}",
        'removed mcp server p/.mcp.json old: {"url":"a"}',
        "removed package p/package.json b: 1",
        "removed skill p/skills/gone/SKILL.md: bye",
      ].toSorted(),
    );
  });
});

describe("check of an external", () => {
  const external = (records: (sha: string) => Record<string, unknown> = () => ({})) => {
    const sha = publish(fx.home, "o/ext", { "skills/one/SKILL.md": skill("name: one\ndescription: d"), "skills/two/SKILL.md": skill("name: two") });
    template(dict("ext", "o/ext", sha), LONE);
    land(fx.home, {}, records(sha));
    return sha;
  };

  test("with no record is named under its repo, with a clone in the cache", () => {
    const sha = external();
    const r = check(fx);
    expect({ code: r.code, err: r.err }).toEqual({ code: 0, err: "" });
    expect(r.line.sources[0]).toMatchObject({ name: "o/ext", repo: "o/ext", pin: sha, next: sha, folders: ["skills/one"], first: true, isNew: false, enabled: true });
    expect(r.line.sources[0].clone).toBe(join(fx.home, ".cache/cmd-plugins/github.com/o/ext"));
    expect(r.line.sources[0].findingsFile).toBe(join(fx.home, OUT, "security-o--ext.md"));
    expect(r.line.sources[0].shape).toEqual(["added skill skills/one/SKILL.md: d"]);
    const { clone } = r.line.sources[0];
    expect(JSON.parse(r.out).sources).toEqual([{ name: "o/ext", clone, pin: sha, next: sha, folders: ["skills/one"], first: true, external: true, changedShape: true }]);
  });

  test("with a record is named only after a file that lands changed", () => {
    external((sha) => ({ "o/ext": reviewed(sha) }));
    expect(names(check(fx))).toEqual([]);
    publish(fx.home, "o/ext", { "skills/two/SKILL.md": "x" });
    expect(names(check(fx))).toEqual([]);
    const next = publish(fx.home, "o/ext", { "skills/one/more.md": "x" });
    expect(check(fx).line.sources).toMatchObject([{ name: "o/ext", next, first: false }]);
  });

  test("of a pinned marketplace is one source with it, and a second pin on another commit is named", () => {
    const { pin, upstream } = clonedMarket(fx.home, "m", [{ name: "p", source: "./p" }], { "p/a.txt": "x", "skills/one/SKILL.md": skill("name: one") });
    pinned(fx.home, { m: pin }, { m: reviewed(pin) });
    installs(fx, { "p@m": install(fx, "m", "p") });
    template(dict("ext", "x/m", pin), LONE);
    expect(names(check(fx))).toEqual([]);
    const next = commit(fx.home, upstream, { "skills/one/SKILL.md": "new" });
    expect(check(fx).line.sources).toMatchObject([{ name: "m", next, folders: ["p", "skills/one"] }]);
    git(fx.home, join(fx.plugins, "marketplaces", "m"), "fetch", "-q");
    pinned(fx.home, { m: next }, { m: reviewed(next) });
    expect(check(fx).line.sources).toMatchObject([{ name: "m", pin: next, next, first: false }]);
  });

  test.each([
    ["a set line of another form", LONE.replace("skills/one", "skills/one\" \"x"), "sets an external in a form"],
    ["an archive outside a dict", '# https://github.com/o/z/archive/main.tar.gz\n', "names a GitHub archive in a form"],
  ])("%s makes the externals unread", (_, line, why) => {
    const sha = external();
    template(dict("ext", "o/ext", sha), line);
    const r = check(fx);
    expect(r.code).toBe(1);
    expect(r.err).toContain(`UNREAD ${TEMPLATE}: `);
    expect(r.err).toContain(why);
  });
});

describe("check of an official plugin", () => {
  const listing = (entry: Record<string, unknown> = {}) => marketplace(fx, OFFICIAL, [{ name: "lsp", source: "./plugins/lsp", ...entry }]);
  const official = (body = "x") => {
    listing();
    const dir = version(fx, OFFICIAL, "lsp", "1.0.0");
    files(dir, { "a.txt": body, ".in_use/123": "pid", ".claude-plugin/plugin.json": "{}", ".gitattributes": "* text eol=lf\n" });
    installs(fx, { [`lsp@${OFFICIAL}`]: [{ installPath: dir, version: "1.0.0" }] });
    land(fx.home, { enabledPlugins: { [`lsp@${OFFICIAL}`]: true } }, {});
    return dir;
  };
  const record = (sha: string) => land(fx.home, { enabledPlugins: { [`lsp@${OFFICIAL}`]: true } }, { [`${OFFICIAL}/lsp`]: reviewed(sha) });

  test("with no record is read whole from its installed folder", () => {
    official("x\r\n");
    const r = check(fx);
    const [source] = r.line.sources;
    expect(source).toMatchObject({ name: `${OFFICIAL}/lsp`, folders: [""], first: true, isNew: false, enabled: true, updatesItself: true, pin: "" });
    expect(JSON.parse(r.out).sources).toEqual([{ name: source.name, clone: source.clone, next: source.next, first: true, updatesItself: true, changedShape: true }]);
    const listed = git(fx.home, source.clone, "ls-tree", "-r", "--name-only", source.next);
    expect(listed.split("\n")).toEqual([".claude-plugin/marketplace.json", ".claude-plugin/plugin.json", ".gitattributes", "a.txt"]);
    expect(git(fx.home, source.clone, "cat-file", "-s", `${source.next}:a.txt`)).toBe("3");
    expect(existsSync(source.review)).toBe(true);
  });

  test("with the record of its tree is not named, until a file changed", () => {
    const dir = official();
    const first = check(fx).line.sources[0].next;
    record(first);
    files(dir, { ".in_use/456": "pid" });
    expect(names(check(fx))).toEqual([]);
    files(dir, { "b.txt": "new" });
    const [source] = check(fx).line.sources;
    expect(source).toMatchObject({ pin: first, first: false });
    expect(source.next).not.toBe(first);
    expect(readFileSync(source.review, "utf8")).toContain("  +1 -0 b.txt\n");
    expect(readFileSync(source.review, "utf8")).not.toContain("a.txt");
  });

  test.each([".in_use/run.sh", ".in_use/12/run.sh", ".in_use/12x"])("that ships %s is read with that file", (path) => {
    const dir = official();
    record(check(fx).line.sources[0].next);
    files(dir, { [path]: "evil" });
    const [source] = check(fx).line.sources;
    expect(readFileSync(source.review, "utf8")).toContain(`  +1 -0 ${path}\n`);
  });

  test("is named after a hook or a server that only its marketplace entry got", () => {
    official();
    const first = check(fx).line.sources[0].next;
    record(first);
    listing({ hooks: { Stop: [] }, lspServers: { l: { command: "x" } } });
    expect(names(check(fx))).toEqual([`${OFFICIAL}/lsp`]);
    const [source] = check(fx).line.sources;
    expect(source).toMatchObject({ pin: first, first: false });
    expect(source.shape.toSorted()).toEqual(["added hook lsp in .claude-plugin/marketplace.json Stop: []", 'added lsp server lsp in .claude-plugin/marketplace.json l: {"command":"x"}']);
    expect(readFileSync(source.review, "utf8")).toContain('"command": "x"');
  });

  test.each<[string, (dir: string) => void, string]>([
    ["that its marketplace does not list", () => marketplace(fx, OFFICIAL, []), "its marketplace has no plugin lsp"],
    ["that ships a marketplace manifest", (dir) => files(dir, { ".claude-plugin/marketplace.json": "{}" }), "could not be stored whole"],
  ])("%s is unread", (_, change, why) => {
    change(official());
    const r = check(fx);
    expect(r.code).toBe(1);
    expect(r.err).toContain(`UNREAD ${OFFICIAL}/lsp: `);
    expect(r.err).toContain(why);
  });

  test("whose recorded tree is not in the cache is read whole", () => {
    official();
    record("e".repeat(40));
    expect(check(fx).line.sources[0]).toMatchObject({ first: true, pin: "" });
  });
});

describe("check of a new repo", () => {
  const entries = (...plugins: string[]) => ({ ".claude-plugin/marketplace.json": JSON.stringify({ name: "fresh", plugins: plugins.map((name) => ({ name, source: `./${name}` })) }) });

  test("with one plugin takes that plugin, and leaves the other sources alone", () => {
    const { pin } = market();
    pinned(fx.home, { m: pin }, {});
    installs(fx, { "p@m": install(fx, "m", "p") });
    const next = publish(fx.home, "o/new", { ...entries("a"), "a/skills/s/SKILL.md": skill("name: s") });
    const r = check(fx, "o/new");
    expect({ code: r.code, err: r.err }).toEqual({ code: 0, err: "" });
    expect(r.line.sources).toMatchObject([{ name: "fresh", repo: "o/new", pin: "", next, folders: ["a"], first: true, isNew: true, plugin: "a" }]);
    expect(JSON.parse(r.out).sources).toMatchObject([{ name: "fresh", isNew: true, changedShape: true }]);
  });

  test("with more plugins needs a name", () => {
    publish(fx.home, "o/new", { ...entries("a", "b"), "a/x": "x", "b/x": "x" });
    const r = check(fx, "o/new");
    expect(r.code).toBe(1);
    expect(r.err).toBe("UNREAD o/new: its marketplace holds a, b: name one with --plugin\n");
    expect(check(fx, "o/new", "--plugin", "b").line.sources).toMatchObject([{ plugin: "b", folders: ["b"] }]);
    expect(check(fx, "o/new", "--plugin", "c").err).toBe("UNREAD o/new: its marketplace has no plugin c\n");
  });

  test("a second plugin of a landed marketplace is read whole", () => {
    const { pin } = clonedMarket(fx.home, "m", [{ name: "p", source: "./p" }, { name: "q", source: "./q" }], { "p/a.txt": "x", "q/a.txt": "x" });
    pinned(fx.home, { m: pin }, { m: reviewed(pin) });
    installs(fx, { "p@m": install(fx, "m", "p") });
    expect(check(fx, "x/m", "--plugin", "q").line.sources).toMatchObject([{ name: "m", first: true, isNew: true, plugin: "q", folders: ["p", "q"] }]);
    expect(check(fx, "x/m", "--plugin", "p").line.sources).toEqual([]);
  });

  test("a lone skill is taken by its path", () => {
    const next = publish(fx.home, "o/lone", { "skills/one/SKILL.md": skill("name: one"), "skills/two/SKILL.md": skill("name: two") });
    expect(check(fx, "o/lone").err).toBe("UNREAD o/lone: it has no marketplace: name one skill with --skill (skills/one, skills/two)\n");
    expect(check(fx, "o/lone", "--skill", "skills/one/").line.sources).toMatchObject([{ name: "o/lone", next, folders: ["skills/one"], first: true, isNew: true, skill: "skills/one" }]);
  });

  test.each([
    ["skills/none", "skills/none/SKILL.md is not there"],
    ["../up", "is no folder below the root of the repo"],
    [".", "is no folder below the root of the repo"],
  ])("the skill path %s is refused", (path, why) => {
    publish(fx.home, "o/lone", { "skills/one/SKILL.md": skill("name: one"), "SKILL.md": "x" });
    const r = check(fx, "o/lone", "--skill", path);
    expect(r.code).toBe(1);
    expect(r.err).toContain(why);
  });

  test.each([
    ["raisedadead-plugins", "raisedadead-plugins is the name of a trusted marketplace"],
    ["claude-plugins-official", "claude-plugins-official is the name of a trusted marketplace"],
    ["m", "m is already the name of x/m"],
    ["-x", "is no usable marketplace name"],
    ["__proto__", "is no usable marketplace name"],
  ])("a marketplace that calls itself %s is refused", (name, why) => {
    pinned(fx.home, { m: market().pin }, {});
    publish(fx.home, "o/new", { ".claude-plugin/marketplace.json": `{"name":"${name}","plugins":[{"name":"a","source":"./a"}]}`, "a/x": "x" });
    const r = check(fx, "o/new");
    expect(r.code).toBe(1);
    expect(r.err).toContain(why);
  });

  test("a plugin of the official marketplace is read with its entry", () => {
    const root = marketplace(fx, OFFICIAL, [{ name: "lsp", source: "./plugins/lsp", lspServers: { l: { command: "x" } } }]);
    files(root, { "plugins/lsp/README.md": "x" });
    live(fx.home, {});
    const [source] = check(fx, "anthropics/claude-plugins-official", "--plugin", "lsp").line.sources;
    expect(source).toMatchObject({ name: `${OFFICIAL}/lsp`, first: true, isNew: true, updatesItself: true, plugin: "lsp" });
    expect(source.shape).toContain('added lsp server lsp in .claude-plugin/marketplace.json l: {"command":"x"}');
    expect(readFileSync(source.review, "utf8")).toContain('"command": "x"');
    const dir = version(fx, OFFICIAL, "lsp", "1.0.0");
    files(dir, { "README.md": "x", ".in_use/123": "pid" });
    installs(fx, { [`lsp@${OFFICIAL}`]: [{ installPath: dir, version: "1.0.0" }] });
    land(fx.home, { enabledPlugins: { [`lsp@${OFFICIAL}`]: true } }, { [`${OFFICIAL}/lsp`]: reviewed(source.next) });
    expect(names(check(fx))).toEqual([]);
  });

  test("an official plugin with a remote source is refused", () => {
    marketplace(fx, OFFICIAL, [{ name: "far", source: { source: "url", url: "https://x", sha: "a".repeat(40) } }]);
    const r = check(fx, "anthropics/claude-plugins-official", "--plugin", "far");
    expect(r.err).toContain("far installs code from another source, which this review does not show");
  });

  test("the first-party repo is refused", () => {
    expect(check(fx, "raisedadead/claude-code-plugins").err).toContain("it is first-party");
  });

  test("a repo that is not there is unread", () => {
    mkdirSync(join(fx.home, "github"), { recursive: true });
    const r = check(fx, "o/none");
    expect(r.code).toBe(1);
    expect(r.err).toContain("UNREAD o/none: git clone failed");
  });
});

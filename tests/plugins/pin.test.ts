import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  type CheckSource,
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
  MANAGED,
  MINE,
  marketplace,
  OFFICIAL,
  OUT,
  PUBLIC,
  pinned,
  pins,
  publish,
  RECORDS,
  read,
  reviewed,
  run,
  seed,
  sourceFiles,
  stub,
  TEMPLATE,
  version,
} from "./harness";

setDefaultTimeout(120_000);

let fx: Fixture;
let worktree: string;
let parent: string;

beforeEach(() => {
  fx = fixture();
  worktree = join(fx.home, "wt");
  parent = join(fx.home, "parent");
});

afterEach(() => {
  cleanup(fx);
});

const TODAY = new Date().toLocaleDateString("sv-SE");
const today = (sha: string, by = "review") => ({ sha, date: TODAY, by });
const out = () => join(fx.home, OUT);
const managed = () => readFileSync(join(worktree, MANAGED), "utf8");
const records = () => readFileSync(join(worktree, RECORDS), "utf8");
const pin = (...args: string[]) => run(fx, "pin", worktree, "--out", out(), ...args);

type Rows = Partial<Record<"move" | "ask" | "hold", Pick<CheckSource, "name" | "next" | "plugin" | "skill">[]>>;
const findingsFiles = (): string[] => read(join(out(), "check.json")).sources.map(({ findingsFile }: CheckSource) => findingsFile);
const result = (rows: Rows) => {
  for (const path of findingsFiles()) writeFileSync(path, "no findings\n");
  writeFileSync(join(out(), "result.json"), JSON.stringify({ move: [], ask: [], hold: [], ...rows }));
};
const LOSSES: [string, (path: string) => void][] = [
  ["absent", (path) => rmSync(path)],
  ["empty", (path) => writeFileSync(path, "")],
];
const refusal = (name: string, path: string) => `STOPPED: ${name} has no findings file at ${path}, so nothing was written: check that source again.\n`;

const checked = (entry: Record<string, unknown> = {}) => {
  const { pin: old, upstream } = clonedMarket(fx.home, "m", [{ name: "p", source: "./p" }], { "p/a.txt": "x" });
  const next = commit(fx.home, upstream, { "p/a.txt": "y" });
  const other = "c".repeat(40);
  const settings = { enabledPlugins: { "p@m": true }, extraKnownMarketplaces: pins({ m: old, z: other }) };
  const before = { m: { ...reviewed(old), ...entry }, z: seed(other) };
  pinned(fx.home, { m: old }, before);
  installs(fx, { "p@m": install(fx, "m", "p") });
  files(worktree, sourceFiles(settings, before));
  check(fx);
  return { old, next, before, upstream };
};

describe("pin", () => {
  test("writes the ref and the record of a moved source, and no other byte", () => {
    const { old, next } = checked();
    const [settings, notes] = [managed(), records()];
    result({ move: [{ name: "m", next }] });
    const r = pin("m");
    expect({ code: r.code, err: r.err }).toEqual({ code: 0, err: "" });
    expect(managed()).toBe(settings.replace(old, next));
    expect(records()).toBe(notes.replace(JSON.stringify(reviewed(old)), `{ "sha": "${next}", "date": "${TODAY}", "by": "review", "plugins": ["p"] }`));
    expect(calls(fx)).toEqual([]);
  });

  test("writes a ruled record for a source that the operator accepted", () => {
    const { next } = checked();
    result({ ask: [{ name: "m", next }] });
    expect(pin("--ruled", "m").code).toBe(0);
    expect(read(join(worktree, RECORDS)).m).toEqual({ ...today(next, "ruled"), plugins: ["p"] });
  });

  test("writes only the held commit for a source that is held back", () => {
    const { next, before } = checked();
    const settings = managed();
    result({ hold: [{ name: "m", next }] });
    expect(pin("--held", "m").code).toBe(0);
    expect(managed()).toBe(settings);
    expect(read(join(worktree, RECORDS))).toEqual({ ...before, m: { ...before.m, held: next } });
  });

  test("a move removes the held commit", () => {
    const { next } = checked({ held: "d".repeat(40) });
    result({ move: [{ name: "m", next }] });
    pin("m");
    expect(read(join(worktree, RECORDS)).m).toEqual({ ...today(next), plugins: ["p"] });
  });

  test.each<[string, string[], (next: string) => Rows, string]>([
    ["a source in ask with no ruling", ["m"], (next) => ({ ask: [{ name: "m", next }] }), "m is not in move of the result at"],
    ["a source in hold", ["m"], (next) => ({ hold: [{ name: "m", next }] }), "m is held back"],
    ["a ruled source in hold", ["--ruled", "m"], (next) => ({ hold: [{ name: "m", next }] }), "m is held back"],
    ["a source in both move and hold", ["m"], (next) => ({ move: [{ name: "m", next }], hold: [{ name: "m", next }] }), "m is held back"],
    ["a ruled source that is not in ask", ["--ruled", "m"], (next) => ({ move: [{ name: "m", next }] }), "m is not in ask of the result at"],
    ["a result for another commit", ["m"], () => ({ move: [{ name: "m", next: "b".repeat(40) }] }), "m is not in move of the result at"],
    ["a name that no check holds", ["other"], (next) => ({ move: [{ name: "other", next }] }), "other is not in "],
    ["one bad name beside a good one", ["m", "other"], (next) => ({ move: [{ name: "m", next }] }), "other is not in "],
  ])("refuses %s and writes nothing", (_, args, rows, why) => {
    const { next } = checked();
    const [settings, notes] = [managed(), records()];
    result(rows(next));
    const r = pin(...args);
    expect(r.code).toBe(1);
    expect(r.err).toContain(`STOPPED: ${why}`);
    expect([managed(), records()]).toEqual([settings, notes]);
  });

  describe.each<[string, string[], "move" | "ask" | "hold"]>([
    ["a moved source", ["m"], "move"],
    ["a ruled source", ["--ruled", "m"], "ask"],
    ["a held source", ["--held", "m"], "hold"],
  ])("%s", (_, args, list) => {
    test.each(LOSSES)("is refused when its findings file is %s, and nothing is written", (_, lose) => {
      const { next } = checked();
      const before = [managed(), records()];
      result({ [list]: [{ name: "m", next }] });
      const [path] = findingsFiles();
      lose(path);
      expect(pin(...args)).toEqual({ code: 1, out: "", err: refusal("m", path) });
      expect([managed(), records()]).toEqual(before);
    });
  });

  test("a new check removes the findings of the last one", () => {
    const { next } = checked();
    result({ move: [{ name: "m", next }] });
    const [path] = findingsFiles();
    check(fx);
    expect(existsSync(path)).toBe(false);
  });

  test("--held needs no findings file for a source that check could not read", () => {
    const { next, before } = checked();
    const saved = join(out(), "check.json");
    result({});
    rmSync(findingsFiles()[0]);
    writeFileSync(saved, JSON.stringify({ ...read(saved), sources: [], unread: [{ name: "m", next, why: "w" }] }));
    expect(pin("--held", "m")).toMatchObject({ code: 0, err: "" });
    expect(read(join(worktree, RECORDS)).m).toEqual({ ...before.m, held: next });
  });

  test("refuses with no saved result", () => {
    checked();
    const r = pin("m");
    expect(r.code).toBe(1);
    expect(r.err).toContain("result.json");
  });

  test("refuses when the pin moved after the check", () => {
    const { old, next } = checked();
    result({ move: [{ name: "m", next }] });
    writeFileSync(join(worktree, MANAGED), managed().replace(old, "d".repeat(40)));
    const r = pin("m");
    expect(r.code).toBe(1);
    expect(r.err).toContain(`STOPPED: the worktree pins m at ${"d".repeat(40)}, and the check read ${old}`);
  });

  test("a new marketplace gets its entry, its plugin and its record", () => {
    checked();
    const next = publish(fx.home, "o/new", { ".claude-plugin/marketplace.json": JSON.stringify({ name: "fresh", plugins: [{ name: "a", source: "./a" }] }), "a/x": "x" });
    check(fx, "o/new");
    result({ move: [{ name: "fresh", next, plugin: "a" }] });
    const before = read(join(worktree, MANAGED));
    expect(pin("fresh").code).toBe(0);
    before.enabledPlugins["a@fresh"] = true;
    before.extraKnownMarketplaces.fresh = { source: { source: "github", repo: "o/new", ref: next } };
    expect(managed()).toBe(`${JSON.stringify(before, null, 2)}\n`);
    expect(read(join(worktree, RECORDS)).fresh).toEqual({ ...today(next), plugins: ["a"] });
  });

  const second = () => {
    const { pin: old } = clonedMarket(fx.home, "m", [{ name: "p", source: "./p" }, { name: "q", source: "./q" }], { "p/a.txt": "x", "q/a.txt": "x" });
    pinned(fx.home, { m: old }, { m: reviewed(old) });
    installs(fx, { "p@m": install(fx, "m", "p") });
    files(worktree, sourceFiles({ enabledPlugins: { "p@m": true }, extraKnownMarketplaces: pins({ m: old }) }, { m: reviewed(old) }));
    check(fx, "x/m", "--plugin", "q");
    return old;
  };

  test("a second plugin of a marketplace gets into the list of its record", () => {
    const next = second();
    result({ move: [{ name: "m", next, plugin: "q" }] });
    expect(pin("m").code).toBe(0);
    expect(read(join(worktree, RECORDS)).m).toEqual({ ...today(next), plugins: ["p", "q"] });
    expect(read(join(worktree, MANAGED)).enabledPlugins).toEqual({ "p@m": true, "q@m": true });
  });

  test("a plugin that is off and not installed stays out of the list, and is named when its flag turns on", () => {
    const { pin: old, upstream } = clonedMarket(fx.home, "m", [{ name: "p", source: "./p" }, { name: "q", source: "./q" }], { "p/a.txt": "x", "q/a.txt": "x" });
    const settings = (ref: string, q: boolean) => ({ enabledPlugins: { "p@m": true, "q@m": q }, extraKnownMarketplaces: pins({ m: ref }) });
    live(fx.home, { m: old });
    land(fx.home, settings(old, false), { m: reviewed(old) });
    installs(fx, { "p@m": install(fx, "m", "p") });
    files(worktree, sourceFiles(settings(old, false), { m: reviewed(old) }));
    const next = commit(fx.home, upstream, { "p/a.txt": "y" });
    check(fx);
    result({ move: [{ name: "m", next }] });
    expect(pin("m").code).toBe(0);
    const { m } = read(join(worktree, RECORDS));
    expect(m).toEqual({ ...today(next), plugins: ["p"] });
    land(fx.home, settings(next, true), { m });
    expect(check(fx).line.sources).toMatchObject([{ name: "m", first: true, folders: ["p", "q"] }]);
  });

  test("refuses a result for another plugin of the same commit", () => {
    const next = second();
    const before = [managed(), records()];
    result({ move: [{ name: "m", next, plugin: "p" }] });
    const r = pin("m");
    expect(r.code).toBe(1);
    expect(r.err).toContain("STOPPED: m is not in move of the result at");
    expect([managed(), records()]).toEqual(before);
  });

  test("--held writes nothing for a new source, and ends cleanly", () => {
    const next = second();
    const before = [managed(), records()];
    result({ hold: [{ name: "m", next, plugin: "q" }] });
    rmSync(findingsFiles()[0]);
    expect(pin("--held", "m")).toEqual({ code: 0, err: "", out: "not written: m is new, so there is no old commit to keep\n" });
    expect([managed(), records()]).toEqual(before);
  });

  test("refuses a commit whose manifest has another name", () => {
    const { next: good, upstream } = checked();
    const next = commit(fx.home, upstream, { ".claude-plugin/marketplace.json": JSON.stringify({ name: MINE, plugins: [{ name: "p", source: "./p" }] }) });
    const saved = join(out(), "check.json");
    writeFileSync(saved, readFileSync(saved, "utf8").replaceAll(good, next));
    git(fx.home, read(saved).sources[0].clone, "fetch", "-q", "origin");
    result({ move: [{ name: "m", next }] });
    const before = [managed(), records()];
    const r = pin("m");
    expect(r.code).toBe(1);
    expect(r.err).toBe(`STOPPED: its .claude-plugin/marketplace.json has the name ${MINE}, not m\n`);
    expect([managed(), records()]).toEqual(before);
  });

  test("an official plugin gets only its record", () => {
    const dir = version(fx, OFFICIAL, "lsp", "1.0.0");
    files(dir, { "a.txt": "x" });
    marketplace(fx, OFFICIAL, [{ name: "lsp", source: "./lsp" }]);
    installs(fx, { [`lsp@${OFFICIAL}`]: [{ installPath: dir, version: "1.0.0" }] });
    files(worktree, sourceFiles({}, {}));
    const settings = managed();
    const [{ name, next }] = check(fx).line.sources;
    result({ move: [{ name, next }] });
    expect(pin(name).code).toBe(0);
    expect(managed()).toBe(settings);
    expect(read(join(worktree, RECORDS))).toEqual({ [`${OFFICIAL}/lsp`]: today(next) });
  });
});

describe("pin of an external", () => {
  const curl = (change = "") =>
    stub(
      fx,
      "curl",
      `while [[ $# -gt 1 ]]; do [[ "$1" == -o ]] && to="$2"; shift; done
[[ "$1" =~ ^https://github.com/([^/]+/([^/]+))/archive/([0-9a-f]{40}).tar.gz$ ]] || exit 22
work=$(mktemp -d "$HOME/arch.XXXX"); name="\${BASH_REMATCH[2]}-\${BASH_REMATCH[3]}"
/usr/bin/git -C "$HOME/github/\${BASH_REMATCH[1]}" archive --prefix="$name/" "\${BASH_REMATCH[3]}" | tar -xf - -C "$work"
cd "$work/$name" && { ${change || "true"}; } && cd .. && tar -czf "$to" "$name" && cp "$to" "$HOME/sent.tgz"`,
    );
  const sent = () => createHash("sha256").update(readFileSync(join(fx.home, "sent.tgz"))).digest("hex");
  const dict = (name: string, slug: string, sha: string, sum = "0".repeat(64)) => `{{ $${name} := dict\n     "url" "https://github.com/${slug}/archive/${sha}.tar.gz"\n     "sha256" "${sum}" -}}\n`;
  const HEAD = "{{ $externals := dict -}}\n{{ if $claude -}}\n";
  const ONE = '{{ $_ := set $externals ".claude/skills/one" (dict "from" $ext "dir" "skills/one") -}}\n{{ end -}}\n';
  const LIST = (...names: string[]) =>
    `{{ range list ${names.map((name) => `"${name}"`).join(" ")} -}}\n{{ $_ := set $externals (print ".omp/agent/skills/" .) (dict "from" $ext "dir" (print "skills/" .)) -}}\n{{ end -}}\n`;
  const body = () => readFileSync(join(parent, TEMPLATE), "utf8");
  const page = (name: string) => `---\nname: ${name}\n---\n`;

  const external = (template: (sha: string) => string, change: Record<string, string> = { "skills/one/SKILL.md": "new" }) => {
    const old = publish(fx.home, "o/ext", { "skills/one/SKILL.md": page("one"), "skills/two/SKILL.md": page("two"), "README.md": "x" });
    const next = publish(fx.home, "o/ext", change);
    const text = template(old);
    publish(fx.home, PUBLIC, { [TEMPLATE]: text });
    files(parent, { [TEMPLATE]: text });
    const before = { "o/ext": reviewed(old) };
    land(fx.home, {}, before);
    files(worktree, sourceFiles({}, before));
    check(fx);
    result({ move: [{ name: "o/ext", next }] });
    curl();
    return { old, next, text };
  };

  test("prints the new URL, the checksum and the targets, and writes the template only with --parent", () => {
    const { old, next, text } = external((sha) => dict("ext", "o/ext", sha) + HEAD + ONE);
    const r = pin("o/ext");
    expect({ code: r.code, err: r.err }).toEqual({ code: 0, err: "" });
    expect(r.out).toContain(`https://github.com/o/ext/archive/${next}.tar.gz`);
    expect(r.out).toContain(sent());
    expect(r.out).toContain("~/.claude/skills/one\n");
    expect(body()).toBe(text);
    expect(pin("o/ext", "--parent", parent).code).toBe(0);
    expect(body()).toBe(text.replace(old, next).replace("0".repeat(64), sent()));
    expect(read(join(worktree, RECORDS))["o/ext"]).toEqual(today(next));
  });

  test("moves the second pin of a marketplace with the first", () => {
    const { old, next } = checked();
    const text = dict("ext", "x/m", old) + HEAD + ONE.replaceAll("skills/one\")", "p\")") ;
    publish(fx.home, PUBLIC, { [TEMPLATE]: text });
    files(parent, { [TEMPLATE]: text });
    check(fx);
    result({ move: [{ name: "m", next }] });
    curl();
    expect(pin("m", "--parent", parent)).toMatchObject({ code: 0, err: "" });
    expect(body()).toContain(`/x/m/archive/${next}.tar.gz`);
    expect(managed()).toContain(next);
  });

  test.each([
    ["a changed file", "echo evil >> skills/one/SKILL.md", "skills/one/SKILL.md"],
    ["an extra file", "echo evil > extra.txt", "extra.txt"],
    ["a missing file", "rm skills/one/SKILL.md", "skills/one/SKILL.md"],
    ["a link in place of a file", "ln -sf /etc/passwd skills/one/SKILL.md", "skills/one/SKILL.md"],
  ])("refuses an archive with %s and writes nothing", (_, change, path) => {
    const { text } = external((sha) => dict("ext", "o/ext", sha) + HEAD + ONE);
    const notes = records();
    curl(change);
    const r = pin("o/ext", "--parent", parent);
    expect(r.code).toBe(1);
    expect(r.err).toContain("STOPPED: the archive of o/ext differs from ");
    expect(r.err).toContain(path);
    expect([body(), records()]).toEqual([text, notes]);
  });

  test.each<[string, string[], Record<string, string>, string | undefined]>([
    ["a new skill", ["one", "two"], { "skills/three/SKILL.md": page("three"), "skills/one/SKILL.md": "x" }, "new: three"],
    ["no change of the list", ["one", "two"], { "skills/one/SKILL.md": "x" }, undefined],
    ["an old skill that the list leaves out", ["one"], { "skills/one/SKILL.md": "x" }, undefined],
  ])("%s in a skill list", (_, list, change, why) => {
    const { text } = external((sha) => `${dict("ext", "o/ext", sha)}${HEAD}{{ end -}}\n${LIST(...list)}`, change);
    const r = pin("o/ext", "--parent", parent);
    expect(r.code).toBe(why ? 1 : 0);
    if (!why) return;
    expect(r.err).toContain(why);
    expect(body()).toBe(text);
    writeFileSync(join(parent, TEMPLATE), text.replace('"two"', '"two" "three"'));
    expect(pin("o/ext", "--parent", parent).code).toBe(0);
  });

  test("prints the targets in groups of 20", () => {
    const list = Array.from({ length: 21 }, (_, at) => `s${at}`);
    external((sha) => `${dict("ext", "o/ext", sha)}${HEAD}{{ end -}}\n${LIST(...list)}`, Object.fromEntries(list.map((name) => [`skills/${name}/SKILL.md`, page(name)])));
    const r = pin("o/ext", "--parent", parent);
    expect(r.code).toBe(0);
    expect(r.out).toContain("apply 1 of 2:\n  ~/.omp/agent/skills/s0\n");
    expect(r.out).toContain("apply 2 of 2:\n  ~/.omp/agent/skills/s20\n");
  });

  const loneSkill = (path = "skills/one") => {
    const text = dict("ext", "o/ext", "a".repeat(40)) + HEAD + ONE;
    files(parent, { [TEMPLATE]: text });
    const next = publish(fx.home, "new-owner/my.skills", { "skills/one/SKILL.md": page("one"), "skills/fresh/SKILL.md": page("fresh") });
    files(worktree, sourceFiles({}, {}));
    check(fx, "new-owner/my.skills", "--skill", path);
    result({ move: [{ name: "new-owner/my.skills", next, skill: path }] });
    curl();
    return { text, next };
  };

  test("refuses a result for another skill of the same commit", () => {
    const { text, next } = loneSkill("skills/fresh");
    result({ move: [{ name: "new-owner/my.skills", next, skill: "skills/one" }] });
    const r = pin("new-owner/my.skills", "--parent", parent);
    expect(r.code).toBe(1);
    expect(r.err).toContain("STOPPED: new-owner/my.skills is not in move of the result at");
    expect([body(), records()]).toEqual([text, "{}\n"]);
  });

  test("adds a new lone skill to the template and prints its docs row", () => {
    const { text, next } = loneSkill("skills/fresh");
    const r = pin("new-owner/my.skills", "--parent", parent);
    expect({ code: r.code, err: r.err }).toEqual({ code: 0, err: "" });
    const line = '{{ $_ := set $externals ".claude/skills/fresh" (dict "from" $new_owner_my_skills "dir" "skills/fresh") -}}\n';
    expect(body()).toBe(text.replace(HEAD, `${dict("new_owner_my_skills", "new-owner/my.skills", next, sent())}${HEAD}${line}`));
    expect(r.out).toContain("| [new-owner/my.skills](https://github.com/new-owner/my.skills) | `fresh`, in `~/.claude/skills` | Claude Code |\n");
    expect(r.out).toContain("~/.claude/skills/fresh\n");
    expect(read(join(worktree, RECORDS))).toEqual({ "new-owner/my.skills": today(next) });
    expect(read(join(worktree, MANAGED)).enabledPlugins).toEqual({});
  });

  test.each<[string, () => void, string[]]>([
    ["with no --parent", () => {}, []],
    ["whose name another external has", () => {}, ["--parent"]],
    ["whose name one of our skills has", () => files(worktree, { "skills/fresh/SKILL.md": "ours" }), ["--parent"]],
  ])("refuses a new lone skill %s", (why, prepare, flags) => {
    const { text } = loneSkill(why.includes("another") ? "skills/one" : "skills/fresh");
    prepare();
    const r = pin("new-owner/my.skills", ...flags.flatMap((flag) => [flag, parent]));
    expect(r.code).toBe(1);
    expect(body()).toBe(text);
    expect(records()).toBe("{}\n");
  });
});

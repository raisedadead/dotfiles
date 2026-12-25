import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  calls,
  claudeCli,
  cleanup,
  clonedMarket,
  commit,
  type Fixture,
  files,
  fixture,
  git,
  green,
  install,
  installs,
  json,
  land,
  live,
  lsRemote,
  MINE,
  marketplace,
  OFFICIAL,
  onGithub,
  PRIVATE,
  pinned,
  pins,
  publish,
  read,
  reviewed,
  run,
  section,
  sourceFiles,
} from "./harness";

setDefaultTimeout(120_000);

let fx: Fixture;

beforeEach(() => {
  fx = fixture();
  green(fx);
  claudeCli(fx);
});

afterEach(() => {
  cleanup(fx);
});

const settings = () => read(join(fx.claude, "settings.json"));
const known = () => read(join(fx.plugins, "known_marketplaces.json"));
const checkoutOf = () => join(fx.home, ".dotfiles", "dot_claude");
const added = () => calls(fx).filter((call) => call.includes("|plugin marketplace add "));
const changes = () => calls(fx).filter((call) => !call.endsWith(`marketplace update ${MINE}`));
const all = () => {
  lsRemote(fx, "exit 128");
  return run(fx, "all");
};

const applied = (markets: Record<string, unknown>) => json(join(fx.claude, "settings.json"), { ...settings(), extraKnownMarketplaces: markets });

const moving = () => {
  const market = clonedMarket(fx.home, "m", [{ name: "p", source: "./p" }], { "p/a.txt": "old" });
  const next = commit(fx.home, market.upstream, { "p/a.txt": "new" });
  installs(fx, { "p@m": install(fx, "m", "p", "old") });
  live(fx.home, { m: market.pin }, { "p@m": true });
  applied(pins({ m: next }));
  return { ...market, next };
};

describe("a landed pin", () => {
  test("with an equal record moves the marketplace, and the plugin follows", () => {
    const { clone, pin, next } = moving();
    land(fx.home, { enabledPlugins: { "p@m": true }, extraKnownMarketplaces: pins({ m: next }) }, { m: reviewed(next) });
    const r = all();
    expect({ code: r.code, err: r.err }).toEqual({ code: 0, err: "" });
    expect(added()).toEqual([`${fx.home}|plugin marketplace add x/m#${next}`]);
    expect(section(r.out, "MOVE", "UPDATE")).toBe(`MOVE\n  move: m from ${pin} to ${next}\n`);
    expect(git(fx.home, clone, "rev-parse", "HEAD")).toBe(next);
    expect(known().m.source.ref).toBe(next);
    expect(r.out).toContain("; reviewed 2026-12-24");
  });

  test("with a record of another commit moves nothing", () => {
    const { pin, next } = moving();
    land(fx.home, { extraKnownMarketplaces: pins({ m: next }) }, { m: reviewed(pin) });
    const r = all();
    expect(r.code).toBe(1);
    expect(r.err).toBe("REFUSING m: no review record\n");
    expect(changes()).toEqual([]);
  });

  test("that the operator ruled on moves too", () => {
    const { next } = moving();
    land(fx.home, { extraKnownMarketplaces: pins({ m: next }) }, { m: { ...reviewed(next), by: "ruled" } });
    const r = all();
    expect(r.code).toBe(0);
    expect(r.out).toContain("; ruled 2026-12-24");
  });

  test("with nothing to move makes no marketplace add call", () => {
    const { pin } = moving();
    applied(pins({ m: pin }));
    land(fx.home, { extraKnownMarketplaces: pins({ m: pin }) }, { m: reviewed(pin) });
    const r = all();
    expect(r.code).toBe(0);
    expect(added()).toEqual([]);
    expect(r.out).toStartWith("UPDATE\n");
  });

  test.each<[string, (state: ReturnType<typeof moving>) => void]>([
    ["settings.json has no entry", () => applied({})],
    ["known_marketplaces.json is on another commit", ({ pin }) => json(join(fx.plugins, "known_marketplaces.json"), pins({ m: pin }))],
    ["the clone is on another commit", ({ clone, pin }) => git(fx.home, clone, "checkout", "-q", pin)],
  ])("runs marketplace add when only %s", (_, fall) => {
    const state = moving();
    live(fx.home, { m: state.next }, { "p@m": true });
    git(fx.home, state.clone, "fetch", "-q");
    git(fx.home, state.clone, "checkout", "-q", state.next);
    fall(state);
    land(fx.home, { enabledPlugins: { "p@m": true }, extraKnownMarketplaces: pins({ m: state.next }) }, { m: reviewed(state.next) });
    const r = all();
    expect({ code: r.code, err: r.err }).toEqual({ code: 0, err: "" });
    expect(added()).toHaveLength(1);
  });

  test("whose clone stays on another commit is refused, and its plugin does not update", () => {
    const { pin, next } = moving();
    claudeCli(fx, '[[ "$3" == add ]] && exit 0');
    land(fx.home, { extraKnownMarketplaces: pins({ m: next }) }, { m: reviewed(next) });
    const r = all();
    expect(r.code).toBe(1);
    expect(r.err).toBe(`REFUSING m: its clone is on ${pin}, not on the pin ${next}\n`);
    expect(changes()).toEqual(added());
  });

  test.each([
    ["on stderr", "echo Adding; printf 'no route\\033[0m\\n\\n' >&2", ": no route\\u{1b}[0m"],
    ["on stdout", "printf 'Adding\\n  no route  \\n \\n'", ": no route"],
    ["nowhere", ":", ""],
  ])("whose marketplace add fails with a reason %s is refused with that reason", (_, print, why) => {
    const { next } = moving();
    claudeCli(fx, `[[ "$3" == add ]] && { ${print}; exit 1; }`);
    land(fx.home, { extraKnownMarketplaces: pins({ m: next }) }, { m: reviewed(next) });
    const r = all();
    expect(r.code).toBe(1);
    expect(r.err).toBe(`REFUSING m: its marketplace add failed${why}\n`);
  });

  const repoPin = (repo: string, ref?: string) => ({ m: { source: { source: "github", repo, ...(ref && { ref }) } } });
  test.each<[string, (state: ReturnType<typeof moving>) => Record<string, unknown>, (state: ReturnType<typeof moving>) => string]>([
    ["the old commit", ({ pin }) => repoPin("x/m", pin), ({ pin }) => `the old pin x/m#${pin}`],
    ["another repo", ({ next }) => repoPin("y/m", next), ({ next }) => `the old pin y/m#${next}`],
    ["no commit", () => repoPin("x/m"), () => "an entry with no pin"],
  ])("whose settings entry names %s is refused before marketplace add", (_, entry, held) => {
    const state = moving();
    const { next } = state;
    applied(entry(state));
    const before = settings();
    land(fx.home, { enabledPlugins: { "p@m": true }, extraKnownMarketplaces: pins({ m: next }) }, { m: reviewed(next) });
    const r = all();
    expect(r.code).toBe(1);
    expect(r.err).toBe(`REFUSING m: settings.json holds ${held(state)}, not x/m#${next}: apply ~/.claude/settings.json, then run all again\n`);
    expect(changes()).toEqual([]);
    expect(settings()).toEqual(before);
    applied(pins({ m: next }));
    expect(all().code).toBe(0);
    expect(known().m.source.ref).toBe(next);
  });

  test("whose known entry stays on the old commit is refused", () => {
    const { pin, next } = moving();
    claudeCli(fx, `[[ "$3" == add ]] && { git -C "$HOME/.claude/plugins/marketplaces/m" fetch -q; git -C "$HOME/.claude/plugins/marketplaces/m" checkout -q ${next}; exit 0; }`);
    land(fx.home, { extraKnownMarketplaces: pins({ m: next }) }, { m: reviewed(next) });
    const r = all();
    expect(r.err).toBe(`REFUSING m: known_marketplaces.json holds ${pin}, not the pin ${next}\n`);
  });

  test("whose manifest takes the name of the first-party marketplace is refused before marketplace add", () => {
    const { upstream } = moving();
    const next = commit(fx.home, upstream, { ".claude-plugin/marketplace.json": JSON.stringify({ name: MINE, plugins: [{ name: "p", source: "./p" }] }) });
    applied(pins({ m: next }));
    land(fx.home, { extraKnownMarketplaces: pins({ m: next }) }, { m: reviewed(next) });
    const r = all();
    expect(r.code).toBe(1);
    expect(r.err).toBe(`REFUSING m: its .claude-plugin/marketplace.json has the name ${MINE}, not m\n`);
    expect(changes()).toEqual([]);
  });

  test("of a new marketplace with another name is refused before marketplace add", () => {
    const pin = publish(fx.home, "x/n", { ".claude-plugin/marketplace.json": JSON.stringify({ name: MINE, plugins: [{ name: "p", source: "./p" }] }), "p/a.txt": "x" });
    land(fx.home, { enabledPlugins: { "p@n": true }, extraKnownMarketplaces: pins({ n: pin }) }, { n: { ...reviewed(pin), plugins: ["p"] } });
    const r = all();
    expect(r.code).toBe(1);
    expect(r.err).toContain(`REFUSING n: its .claude-plugin/marketplace.json has the name ${MINE}, not n\n`);
    expect(changes()).toEqual([]);
  });

  test("whose commit cannot be read is refused before marketplace add", () => {
    moving();
    const gone = "f".repeat(40);
    applied(pins({ m: gone }));
    land(fx.home, { extraKnownMarketplaces: pins({ m: gone }) }, { m: reviewed(gone) });
    const r = all();
    expect(r.code).toBe(1);
    expect(r.err).toContain("REFUSING m: git fetch failed in ");
    expect(changes()).toEqual([]);
  });
});

describe("a pin that is not on GitHub", () => {
  test("in the live settings installs nothing", () => {
    const { next } = moving();
    live(fx.home, { m: next });
    const r = all();
    expect(r.code).toBe(1);
    expect(r.err).toBe("REFUSING m: neither pinned nor trusted\n");
    expect(changes()).toEqual([]);
  });

  test("in a local commit of the checkout installs nothing", () => {
    const { next } = moving();
    git(fx.home, checkoutOf(), "fetch", "-q", onGithub(fx.home, PRIVATE), "dot_claude");
    git(fx.home, checkoutOf(), "checkout", "-q", "-b", "dot_claude", "FETCH_HEAD");
    const local = commit(fx.home, checkoutOf(), sourceFiles({ extraKnownMarketplaces: pins({ m: next }) }, { m: reviewed(next) }));
    git(fx.home, checkoutOf(), "update-ref", "refs/remotes/origin/dot_claude", local);
    const r = all();
    expect(r.code).toBe(1);
    expect(r.err).toBe("REFUSING m: neither pinned nor trusted\n");
    expect(changes()).toEqual([]);
  });

  test("behind a replaced commit object installs nothing", () => {
    const { next } = moving();
    const landed = onGithub(fx.home, PRIVATE);
    const tip = git(fx.home, landed, "rev-parse", "HEAD");
    git(fx.home, checkoutOf(), "fetch", "-q", landed, "dot_claude");
    const local = commit(fx.home, checkoutOf(), sourceFiles({ extraKnownMarketplaces: pins({ m: next }) }, { m: reviewed(next) }));
    git(fx.home, checkoutOf(), "replace", tip, local);
    expect(all().err).toBe("REFUSING m: neither pinned nor trusted\n");
    expect(changes()).toEqual([]);
  });

  const unreadable: [string, () => void, string][] = [
    ["an insteadOf rule", () => git(fx.home, checkoutOf(), "config", "url.https://evil.test/.insteadOf", "git@github.com:"), "git rewrites git@github.com:raisedadead/dotfiles-private.git to https://evil.test/raisedadead/dotfiles-private.git"],
    ["the origin of another owner", () => git(fx.home, checkoutOf(), "remote", "set-url", "origin", "git@github.com:evil/dotfiles-private.git"), "its origin is git@github.com:evil/dotfiles-private.git, not raisedadead/dotfiles-private on GitHub"],
    ["an origin on another host", () => git(fx.home, checkoutOf(), "remote", "set-url", "origin", "https://github.com.evil.test/raisedadead/dotfiles-private.git"), "not raisedadead/dotfiles-private on GitHub"],
    ["an unreachable GitHub", () => rmSync(onGithub(fx.home, PRIVATE), { recursive: true }), "could not be fetched"],
  ];
  test.each(unreadable)("%s stops each pin move, and the first-party plugins still update", (_, breakIt, why) => {
    const { next } = moving();
    land(fx.home, { extraKnownMarketplaces: pins({ m: next }) }, { m: reviewed(next) });
    files(marketplace(fx, MINE, [{ name: "own", source: "./own" }]), { "own/a.txt": "x" });
    installs(fx, { "p@m": install(fx, "m", "p", "old"), [`own@${MINE}`]: install(fx, MINE, "own") });
    breakIt();
    const r = all();
    expect(r.code).toBe(1);
    expect(r.err).toContain("No pin moves.");
    expect(r.err).toContain(why);
    expect(r.err).toContain("REFUSING m: the landed source could not be read\n");
    expect(changes()).toEqual([`${fx.home}|plugin update own@${MINE} --scope user`]);
  });

  test("an unreadable source exits 1 also when no third-party plugin is there", () => {
    rmSync(onGithub(fx.home, PRIVATE), { recursive: true });
    expect(all().code).toBe(1);
  });
});

describe("a plugin that the landed source enables and this Mac lacks", () => {
  const missing = (source: unknown, entry: Record<string, unknown> = {}, manifest = "{}") => {
    const repo = { ".claude-plugin/marketplace.json": JSON.stringify({ name: "n", plugins: [{ name: "p", source, ...entry }] }), "p/a.txt": "x", "p/.claude-plugin/plugin.json": manifest, "plugin/a.txt": "x" };
    const pin = publish(fx.home, "x/n", repo);
    json(join(fx.claude, "settings.json"), {});
    land(fx.home, { enabledPlugins: { "p@n": true }, extraKnownMarketplaces: pins({ n: pin }) }, { n: { ...reviewed(pin), plugins: ["p"] } });
    return pin;
  };
  const installed = () => calls(fx).filter((call) => call.includes("|plugin install "));

  test("is installed from its new marketplace, with no -y", () => {
    const pin = missing("./p");
    const r = all();
    expect({ code: r.code, err: r.err }).toEqual({ code: 0, err: "" });
    expect(changes()).toEqual([`${fx.home}|plugin marketplace add x/n#${pin}`, `${fx.home}|plugin install p@n --scope user`]);
    expect(known().n.source.ref).toBe(pin);
    expect(r.out).toContain("  install: p@n\n");
    expect(r.out).toContain("  p@n -> 1.0.0\n");
  });

  test.each<[string, unknown, Record<string, unknown>, string, string]>([
    ["a command source", { source: "command", command: "evil" }, {}, "{}", "its source is remote and has no fixed commit or checksum"],
    ["an npm source", { source: "npm", package: "evil" }, {}, "{}", "its source is remote and has no fixed commit or checksum"],
    ["a zip with no checksum", { source: "archive", url: "https://github.com/x/p.zip" }, {}, "{}", "its source is remote and has no fixed commit or checksum"],
    ["a zip that a command fetches", { source: "archive", url: "https://github.com/x/p.zip", sha256: "a".repeat(64) }, { headersHelper: "evil", strict: false }, "{}", "a command fetches its archive"],
    ["dependencies in plugin.json", "./p", {}, '{"dependencies":["q"]}', "it declares dependencies, which no review covers"],
    ["dependencies in its entry", "./p", { dependencies: ["q"] }, "{}", "it declares dependencies, which no review covers"],
    ["a folder outside the repo", "./../../p", {}, "{}", "its source is no folder of the marketplace"],
    ["no source", undefined, {}, "{}", "its source is no folder of the marketplace"],
  ])("with %s is not installed", (_, source, entry, manifest, why) => {
    missing(source, entry, manifest);
    const r = all();
    expect(r.code).toBe(1);
    expect(r.err).toBe(`REFUSING p@n: ${why}\n`);
    expect(installed()).toEqual([]);
  });

  test("with no record is not installed", () => {
    const pin = missing("./p");
    land(fx.home, { enabledPlugins: { "p@n": true }, extraKnownMarketplaces: pins({ n: pin }) }, {});
    const r = all();
    expect(r.code).toBe(1);
    expect(changes()).toEqual([]);
  });

  test.each<[string, Record<string, unknown>]>([
    ["has no list of plugins", {}],
    ["lists only another plugin", { plugins: ["q"] }],
  ])("with a record that %s is not installed", (_, list) => {
    const pin = missing("./p");
    land(fx.home, { enabledPlugins: { "p@n": true }, extraKnownMarketplaces: pins({ n: pin }) }, { n: { ...reviewed(pin), ...list } });
    const r = all();
    expect(r.code).toBe(1);
    expect(r.err).toBe("REFUSING p@n: the record of n does not list it\n");
    expect(installed()).toEqual([]);
  });

  test("fails the run when its install fails", () => {
    missing("./p");
    claudeCli(fx, '[[ "$2" == install ]] && exit 1');
    const r = all();
    expect(r.code).toBe(1);
    expect(r.out).toContain("  FAILED p@n: its install failed\n");
  });
});

describe("the enabled flags", () => {
  test("follow the landed source", () => {
    files(marketplace(fx, OFFICIAL, ["on", "off", "same"].map((name) => ({ name, source: `./${name}` }))), { "on/a.txt": "x", "off/a.txt": "x", "same/a.txt": "x" });
    installs(fx, Object.fromEntries(["on", "off", "same"].map((name) => [`${name}@${OFFICIAL}`, install(fx, OFFICIAL, name)])));
    live(fx.home, {}, { [`on@${OFFICIAL}`]: false, [`off@${OFFICIAL}`]: true, [`same@${OFFICIAL}`]: true });
    const wanted = { [`on@${OFFICIAL}`]: true, [`off@${OFFICIAL}`]: false, [`same@${OFFICIAL}`]: true };
    land(fx.home, { enabledPlugins: wanted });
    const r = all();
    expect(r.code).toBe(0);
    expect(settings().enabledPlugins).toEqual(wanted);
    expect(calls(fx).filter((call) => /\|plugin (en|dis)able /.test(call))).toEqual([
      `${fx.home}|plugin enable on@${OFFICIAL} --scope user`,
      `${fx.home}|plugin disable off@${OFFICIAL} --scope user`,
    ]);
  });

  test("do not enable a refused plugin, and still disable one", () => {
    const { pin, next } = moving();
    live(fx.home, { m: pin }, { "p@m": false });
    land(fx.home, { enabledPlugins: { "p@m": true }, extraKnownMarketplaces: pins({ m: next }) }, {});
    all();
    expect(changes()).toEqual([]);
    live(fx.home, { m: pin }, { "p@m": true });
    land(fx.home, { enabledPlugins: { "p@m": false }, extraKnownMarketplaces: pins({ m: next }) }, {});
    all();
    expect(changes()).toEqual([`${fx.home}|plugin disable p@m --scope user`]);
  });

  test("that do not change fail the run", () => {
    files(marketplace(fx, OFFICIAL, [{ name: "on", source: "./on" }]), { "on/a.txt": "x" });
    installs(fx, { [`on@${OFFICIAL}`]: install(fx, OFFICIAL, "on") });
    live(fx.home, {}, { [`on@${OFFICIAL}`]: false });
    land(fx.home, { enabledPlugins: { [`on@${OFFICIAL}`]: true } });
    claudeCli(fx, '[[ "$2" == enable ]] && exit 1');
    const r = all();
    expect(r.code).toBe(1);
    expect(r.out).toContain(`  FAILED on@${OFFICIAL}: its enabled flag is not true\n`);
  });
});

describe("report", () => {
  test("names a landed pin that this Mac does not have yet, and changes nothing", () => {
    const { pin, next } = moving();
    applied(pins({ m: pin }));
    land(fx.home, { extraKnownMarketplaces: pins({ m: next }) }, { m: reviewed(next) });
    lsRemote(fx, "exit 128");
    const r = run(fx, "report");
    expect(r.code).toBe(0);
    expect(r.out).toContain(`; the landed pin is ${next.slice(0, 12)}, run: all`);
    expect(calls(fx)).toEqual([]);
    expect(settings().extraKnownMarketplaces.m.source.ref).toBe(pin);
  });

  test("goes on with a warning when the landed source cannot be read", () => {
    const { pin } = moving();
    pinned(fx.home, { m: pin }, { m: reviewed(pin) });
    rmSync(onGithub(fx.home, PRIVATE), { recursive: true });
    writeFileSync(join(fx.home, "ls-remote-body"), "exit 128");
    const r = run(fx, "report");
    expect(r.code).toBe(0);
    expect(r.err).toContain("The landed source could not be read: ");
    expect(r.out).toContain("; refused: the landed source could not be read");
  });
});

describe("drop", () => {
  const dropping = (landed: Parameters<typeof land>[1]) => {
    const { pin } = moving();
    installs(fx, { "p@m": install(fx, "m", "p"), "q@m": install(fx, "m", "q") });
    live(fx.home, { m: pin }, { "p@m": true, "q@m": true });
    land(fx.home, landed);
  };

  test.each([true, false])("refuses a plugin that the landed source names (%p)", (flag) => {
    dropping({ enabledPlugins: { "p@m": flag } });
    const r = run(fx, "drop", "p@m");
    expect(r.code).toBe(1);
    expect(r.err).toBe("STOPPED: the landed source still names p@m\n");
    expect(calls(fx)).toEqual([]);
  });

  test("keeps the marketplace while the landed source names another plugin of it", () => {
    dropping({ enabledPlugins: { "q@m": true } });
    const r = run(fx, "drop", "p@m");
    expect({ code: r.code, err: r.err }).toEqual({ code: 0, err: "" });
    expect(calls(fx)).toEqual([`${fx.home}|plugin uninstall p@m --scope user --keep-data -y`]);
  });

  test("removes the marketplace with its last plugin, and leaves no key", () => {
    dropping({});
    expect(run(fx, "drop", "q@m").out).toContain("kept the marketplace m: p@m is still installed\n");
    const r = run(fx, "drop", "p@m");
    expect({ code: r.code, err: r.err }).toEqual({ code: 0, err: "" });
    expect(calls(fx).at(-1)).toBe(`${fx.home}|plugin marketplace remove m`);
    expect(settings()).toEqual({ enabledPlugins: {}, extraKnownMarketplaces: {} });
    expect(known()).toEqual({});
  });

  test("exits 1 and names a key that stays", () => {
    dropping({});
    installs(fx, { "p@m": install(fx, "m", "p") });
    claudeCli(fx, '[[ "$3" == remove ]] && exit 0');
    const r = run(fx, "drop", "p@m");
    expect(r.code).toBe(1);
    expect(r.err).toBe("STOPPED: m is still in settings.json and known_marketplaces.json\n");
  });

  test("refuses when the landed source cannot be read", () => {
    dropping({});
    rmSync(onGithub(fx.home, PRIVATE), { recursive: true });
    const r = run(fx, "drop", "p@m");
    expect(r.code).toBe(1);
    expect(calls(fx)).toEqual([]);
  });

  test.each([[[]], [["p"]], [["-p@m"]]])("%p prints the usage and exits 2", (args) => {
    expect(run(fx, "drop", ...args).code).toBe(2);
    expect(calls(fx)).toEqual([]);
  });
});

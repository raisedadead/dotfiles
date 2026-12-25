import { afterEach, beforeEach, expect, setDefaultTimeout, test } from "bun:test";
import { chmodSync, mkdirSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, type Fixture, fixture, installs, json, marketplace, run, version } from "./harness";

setDefaultTimeout(120_000);

let fx: Fixture;

beforeEach(() => {
  fx = fixture();
});

afterEach(() => {
  cleanup(fx);
});

const row = (name: string, label: string) => `      ${name.padEnd(12)} ${label}`;
const UNVERIFIED = "CURRENT, unverified — the marketplace names no source to compare against";

const ship = (dir: string, files: Record<string, string>) => {
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(join(dir, name, ".."), { recursive: true });
    writeFileSync(join(dir, name), body);
  }
};

test("report labels each install, skips old cached versions, and changes nothing", () => {
  const current = version(fx, "m", "p", "2.0.0");
  version(fx, "m", "p", "1.0.0");
  ship(current, { "a.txt": "x", "__pycache__/z.pyc": "runtime" });
  const root = marketplace(fx, "m", [{ name: "p", source: "./plugins/p" }]);
  ship(join(root, "plugins", "p"), { "a.txt": "x" });
  const outside = join(fx.home, "elsewhere", "q", "1.0.0");
  mkdirSync(outside, { recursive: true });
  mkdirSync(join(fx.cache, "m", "gone"), { recursive: true });
  installs(fx, {
    "p@m": [{ installPath: current, version: "2.0.0" }],
    "q@m": [{ installPath: outside, version: "1.0.0" }],
    "gone@m": [{ installPath: join(fx.cache, "m", "gone", "3.0.0"), version: "3.0.0" }],
  });

  const r = run(fx, "report");

  expect(r.code).toBe(0);
  expect(r.err).toBe("");
  expect(r.out).toBe(
    [
      "REPORT",
      "  p@m -> 2.0.0",
      row("2.0.0", "CURRENT"),
      "  q@m -> 1.0.0 (install path outside the cache — not managed here)",
      "  gone@m -> 3.0.0",
      "",
    ].join("\n"),
  );
  expect(readdirSync(join(fx.cache, "m", "p")).sort()).toEqual(["1.0.0", "2.0.0"]);
});

test("report gives each scope of a plugin its own install", () => {
  const user = version(fx, "m", "p", "1.0.0");
  const project = version(fx, "m", "p", "2.0.0");
  installs(fx, {
    "p@m": [
      { scope: "user", installPath: user, version: "1.0.0" },
      { scope: "project", projectPath: join(fx.home, "proj"), installPath: project, version: "2.0.0" },
    ],
  });

  const r = run(fx, "report");

  expect(r.code).toBe(0);
  expect(r.err).toBe("");
  expect(r.out).toBe(
    ["REPORT", "  p@m -> 1.0.0", row("1.0.0", UNVERIFIED), "  p@m -> 2.0.0", row("2.0.0", UNVERIFIED), ""].join("\n"),
  );
});

test("report compares each install with what its marketplace ships", () => {
  const sha = "abcdef1234567890abcdef1234567890abcdef12";
  const names = ["short", "stale", "nosha", "same", "diff", "missing", "link", "unread", "gitdir", "nodir", "none", "located", "listed"];
  const dirs = Object.fromEntries(names.map((name) => [name, version(fx, name === "located" ? "dm" : name === "listed" ? "lm" : "m", name, "1.0.0")]));
  const root = marketplace(fx, "m", [
    { name: "short", source: { source: "github", repo: "x/y", sha: "abcdef1" } },
    { name: "stale", source: { source: "github", repo: "x/y", sha: "b".repeat(40) } },
    { name: "nosha", source: { source: "github", repo: "x/y", sha: "c".repeat(40) } },
    ...["same", "diff", "missing", "link", "unread", "gitdir", "nodir"].map((name) => ({ name, source: `./plugins/${name}` })),
  ]);
  const ships = (name: string) => join(root, "plugins", name);
  ship(ships("same"), { "a.txt": "x", "sub/b.txt": "y" });
  ship(dirs.same, { "a.txt": "x", "sub/b.txt": "y", ".DS_Store": "z" });
  ship(ships("diff"), { "a.txt": "new" });
  ship(dirs.diff, { "a.txt": "old" });
  ship(ships("missing"), { "only-shipped.txt": "x" });
  mkdirSync(ships("link"), { recursive: true });
  symlinkSync("target-one", join(ships("link"), "l"));
  symlinkSync("target-two", join(dirs.link, "l"));
  ship(ships("unread"), { "secret.txt": "x" });
  ship(dirs.unread, { "secret.txt": "x" });
  chmodSync(join(ships("unread"), "secret.txt"), 0o000);
  ship(ships("gitdir"), { "a.txt": "x", ".git/config": "c" });
  ship(dirs.gitdir, { "a.txt": "x" });
  const elsewhere = join(fx.home, "dir-market");
  json(join(elsewhere, ".claude-plugin", "marketplace.json"), { plugins: [{ name: "located", source: { sha: "d".repeat(40) } }] });
  json(join(fx.plugins, "known_marketplaces.json"), { dm: { installLocation: elsewhere } });
  json(join(fx.plugins, "marketplaces", "lm", ".claude-plugin", "marketplace.json"), [{ name: "listed", source: { sha: "e".repeat(40) } }]);
  installs(
    fx,
    Object.fromEntries(
      names.map((name) => [
        `${name}@${name === "located" ? "dm" : name === "listed" ? "lm" : "m"}`,
        [{ installPath: dirs[name], version: "1.0.0", ...(name === "nosha" ? {} : { gitCommitSha: name === "stale" || name === "located" || name === "listed" ? "a".repeat(40) : sha }) }],
      ]),
    ),
  );

  const r = run(fx, "report");

  expect(r.code).toBe(0);
  const labels = [
    "CURRENT",
    "CURRENT but STALE — install sha aaaaaaaaaaaa, marketplace pins bbbbbbbbbbbb",
    "CURRENT, unverified — the install record names no commit",
    "CURRENT",
    `CURRENT but STALE — differs from what ${ships("diff")} ships, first at a.txt`,
    `CURRENT but STALE — differs from what ${ships("missing")} ships, first at only-shipped.txt`,
    `CURRENT but STALE — differs from what ${ships("link")} ships, first at l`,
    `CURRENT, unverified — 1 file(s) under ${ships("unread")} could not be read, so the comparison is incomplete`,
    "CURRENT",
    `CURRENT, unverified — ${ships("nodir")} is not a folder`,
    UNVERIFIED,
    "CURRENT but STALE — install sha aaaaaaaaaaaa, marketplace pins dddddddddddd",
    "CURRENT but STALE — install sha aaaaaaaaaaaa, marketplace pins eeeeeeeeeeee",
  ];
  const market = (name: string) => (name === "located" ? "dm" : name === "listed" ? "lm" : "m");
  expect(r.out).toBe(
    [
      "REPORT",
      ...names.flatMap((name, i) => [`  ${name}@${market(name)} -> 1.0.0`, row("1.0.0", labels[i])]),
      "",
    ].join("\n"),
  );
});

test("report skips install records it cannot use and falls back to version or sha for the directory name", () => {
  version(fx, "m", "fallback", "3.0.0");
  version(fx, "m", "shaonly", "cccccccccccc");
  installs(fx, {
    "bad@m": "not a list",
    "obj@m": ["a string"],
    "nover@m": [{}],
    "sep@m": [{ installPath: join(fx.cache, "m", "sep", "1.0.0"), projectPath: "a\nb" }],
    "fallback@m": [{ version: "3.0.0/" }],
    "shaonly@m": [{ gitCommitSha: "c".repeat(40) }],
    "ondisk@m": [{ installPath: join(fx.cache, "m", "ondisk", "9.9.9") }],
  });

  const r = run(fx, "report");

  expect(r.code).toBe(0);
  expect(r.err).toBe(
    [
      "skipping bad@m: entries is not a list",
      "skipping obj@m: install record is not an object",
      "skipping nover@m: no usable install directory name",
      "skipping sep@m: a field holds a separator or newline",
      "",
    ].join("\n"),
  );
  expect(r.out).toBe(
    [
      "REPORT",
      "  fallback@m -> 3.0.0",
      row("3.0.0", UNVERIFIED),
      "  shaonly@m -> cccccccccccc",
      row("cccccccccccc", UNVERIFIED),
      "  ondisk@m -> 9.9.9 (install path outside the cache — not managed here)",
      "",
    ].join("\n"),
  );
});

test("report with no install record prints an empty report", () => {
  const r = run(fx, "report");
  expect(r.code).toBe(0);
  expect(r.err).toBe("");
  expect(r.out).toBe("REPORT\n");
});

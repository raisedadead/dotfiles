import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const SCRIPT = resolve(import.meta.dir, "../../dot_claude/skills/cmd-refresh-plugins/scripts/executable_refresh_plugins.ts");

export type Fixture = { home: string; bin: string; claude: string; plugins: string; cache: string; tmp: string };
export type Result = { code: number | null; out: string; err: string };

export const stub = ({ bin }: Fixture, name: string, body: string): void => {
  writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(join(bin, name), 0o755);
};

export const CLAUDE_LOG = 'printf \'%s|%s\\n\' "$PWD" "$*" >> "$HOME/claude-calls"';

export const fixture = (): Fixture => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "refresh-fx-")));
  const claude = join(home, ".claude");
  const plugins = join(claude, "plugins");
  const fx = { home, bin: join(home, "bin"), claude, plugins, cache: join(plugins, "cache"), tmp: join(home, "tmp") };
  for (const dir of [fx.bin, fx.cache, fx.tmp]) mkdirSync(dir, { recursive: true });
  stub(fx, "claude", `${CLAUDE_LOG}\nexit 0`);
  stub(fx, "gh", 'echo "gh stub" >&2; exit 1');
  return fx;
};

export const cleanup = ({ home }: Fixture): void => {
  rmSync(home, { recursive: true, force: true });
};

export const run = ({ home, bin, tmp }: Fixture, ...args: string[]): Result => {
  const proc = Bun.spawnSync([SCRIPT, ...args], {
    cwd: home,
    env: { PATH: `${bin}:${process.env.PATH ?? ""}`, HOME: home, TMPDIR: tmp },
  });
  return { code: proc.exitCode, out: proc.stdout.toString(), err: proc.stderr.toString() };
};

export const MINE = "raisedadead-plugins";

export const green = (fx: Fixture, verdict = "true"): string => {
  const clone = join(fx.plugins, "marketplaces", MINE);
  mkdirSync(clone, { recursive: true });
  const git = (...args: string[]) =>
    Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", "-C", clone, ...args], { env: { PATH: process.env.PATH ?? "", HOME: fx.home } })
      .stdout.toString()
      .trim();
  git("init", "-q");
  git("commit", "-q", "--allow-empty", "-m", "c");
  stub(fx, "gh", `echo ${verdict}`);
  return git("rev-parse", "HEAD");
};

export const section = (out: string, from: string, to: string): string => out.slice(out.indexOf(`${from}\n`), out.indexOf(`${to}\n`));

export const json = (path: string, data: unknown): void => {
  mkdirSync(resolve(path, ".."), { recursive: true });
  writeFileSync(path, JSON.stringify(data));
};

export const installs = ({ plugins }: Fixture, records: Record<string, unknown>): void =>
  json(join(plugins, "installed_plugins.json"), { version: 2, plugins: records });

export const version = ({ cache }: Fixture, market: string, name: string, ver: string): string => {
  const dir = join(cache, market, name, ver);
  mkdirSync(dir, { recursive: true });
  return dir;
};

export const marketplace = ({ plugins }: Fixture, market: string, entries: unknown): string => {
  const root = join(plugins, "marketplaces", market);
  json(join(root, ".claude-plugin", "marketplace.json"), { name: market, plugins: entries });
  return root;
};

const REAL_GIT = Bun.which("git") ?? "/usr/bin/git";

export const git = (home: string, cwd: string, ...args: string[]): string => {
  const proc = Bun.spawnSync([REAL_GIT, "-c", "user.name=t", "-c", "user.email=t@t", "-C", cwd, ...args], { env: { PATH: process.env.PATH ?? "", HOME: home } });
  if (proc.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${proc.stderr.toString()}`);
  return proc.stdout.toString().trim();
};

export const lsRemote = ({ home, bin }: { home: string; bin: string }, body: string): void => {
  writeFileSync(join(bin, "git"), `#!/usr/bin/env bash\nif [[ "$1" == ls-remote ]]; then\nprintf '%s|%s\\n' "$GIT_TERMINAL_PROMPT" "$*" >> "$HOME/ls-remote-calls"\n${body}\nexit\nfi\nexec ${REAL_GIT} "$@"\n`);
  chmodSync(join(bin, "git"), 0o755);
  writeFileSync(join(home, "ls-remote-calls"), "");
};

export const files = (dir: string, entries: Record<string, string>): void => {
  for (const [name, body] of Object.entries(entries)) {
    mkdirSync(resolve(dir, name, ".."), { recursive: true });
    writeFileSync(join(dir, name), body);
  }
};

export const commit = (home: string, repo: string, entries: Record<string, string>): string => {
  files(repo, entries);
  git(home, repo, "add", "-A", "-f");
  git(home, repo, "commit", "-q", "--allow-empty", "-m", "c");
  return git(home, repo, "rev-parse", "HEAD");
};

export type Clone = { upstream: string; clone: string; pin: string };

export const clonedMarket = (home: string, market: string, plugins: unknown, entries: Record<string, string> = {}): Clone => {
  const upstream = join(home, "upstream", market);
  mkdirSync(upstream, { recursive: true });
  git(home, upstream, "init", "-q", "-b", "main");
  const pin = commit(home, upstream, { ".claude-plugin/marketplace.json": JSON.stringify({ name: market, plugins }), ...entries });
  const clone = join(home, ".claude", "plugins", "marketplaces", market);
  git(home, home, "clone", "-q", upstream, clone);
  return { upstream, clone, pin };
};

export const REVIEWED = ".claude/skills/cmd-refresh-plugins/reviewed.json";

export const pinned = (home: string, pins: Record<string, string>, records: Record<string, unknown> = {}): void => {
  const markets = Object.entries(pins).map(([market, ref]) => [market, { source: { source: "github", repo: `x/${market}`, ref } }]);
  json(join(home, ".claude", "settings.json"), { enabledPlugins: {}, extraKnownMarketplaces: Object.fromEntries(markets) });
  json(join(home, REVIEWED), records);
};

export const seed = (sha: string) => ({ sha, date: "2026-12-24", by: "seed" });

export const calls = ({ home }: Fixture): string[] => {
  try {
    return readFileSync(join(home, "claude-calls"), "utf8").split("\n").filter(Boolean);
  } catch {
    return [];
  }
};

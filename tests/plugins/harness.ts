import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const DOT_CLAUDE = process.env.PLUGINS_DOT_CLAUDE ? resolve(process.env.PLUGINS_DOT_CLAUDE) : resolve(import.meta.dir, "../../dot_claude");
export const SCRIPT = join(DOT_CLAUDE, "skills/cmd-plugins/scripts/executable_plugins.ts");

export type Fixture = { home: string; bin: string; claude: string; plugins: string; cache: string; tmp: string };
export type Result = { code: number | null; out: string; err: string };

const REAL_GIT = Bun.which("git") ?? "/usr/bin/git";

export const PRIVATE = "raisedadead/dotfiles-private";
export const PUBLIC = "raisedadead/dotfiles";
export const RECORDS = ".plugins/reviewed.json";
export const MANAGED = ".settings.managed.json";
export const TEMPLATE = ".chezmoiexternal.toml.tmpl";

export const stub = ({ bin }: { bin: string }, name: string, body: string): void => {
  writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(join(bin, name), 0o755);
};

export const CLAUDE_LOG = 'printf \'%s|%s\\n\' "$PWD" "$*" >> "$HOME/claude-calls"';

export const git = (home: string, cwd: string, ...args: string[]): string => {
  const proc = Bun.spawnSync([REAL_GIT, "-c", "user.name=t", "-c", "user.email=t@t", "-C", cwd, ...args], { env: { PATH: process.env.PATH ?? "", HOME: home } });
  if (proc.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${proc.stderr.toString()}`);
  return proc.stdout.toString().trim();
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

export const onGithub = (home: string, slug: string): string => join(home, "github", slug);

export const publish = (home: string, slug: string, entries: Record<string, string>, branch = "main"): string => {
  const repo = onGithub(home, slug);
  if (!existsSync(repo)) {
    mkdirSync(repo, { recursive: true });
    git(home, repo, "init", "-q", "-b", branch);
  }
  return commit(home, repo, entries);
};

const checkout = (home: string, dir: string, slug: string): void => {
  mkdirSync(dir, { recursive: true });
  git(home, dir, "init", "-q");
  git(home, dir, "remote", "add", "origin", `git@github.com:${slug}.git`);
};

export const pretty = (data: unknown): string => `${JSON.stringify(data, null, 2)}\n`;

export const recordsText = (records: Record<string, unknown>): string => {
  const lines = Object.entries(records).map(([name, record]) => `  "${name}": ${JSON.stringify(record)}`);
  return lines.length > 0 ? `{\n${lines.join(",\n")}\n}\n` : "{}\n";
};

export type Settings = { enabledPlugins: Record<string, boolean>; extraKnownMarketplaces: Record<string, unknown> };

export const sourceFiles = (settings: Partial<Settings>, records: Record<string, unknown> | string = {}): Record<string, string> => ({
  [MANAGED]: pretty({ enabledPlugins: {}, extraKnownMarketplaces: {}, ...settings }),
  [RECORDS]: typeof records === "string" ? records : recordsText(records),
  ".plugins/accepted.md": "# Accepted\n",
});

export const land = (home: string, settings: Partial<Settings>, records: Record<string, unknown> | string = {}): string =>
  publish(home, PRIVATE, sourceFiles(settings, records), "dot_claude");

export const sourceRepos = (home: string, bin: string): void => {
  stub(
    { bin },
    "git",
    `if [[ " $* " == *" --get-url "* ]]; then exec ${REAL_GIT} "$@"; fi
if [[ "$1" == ls-remote && "\${!#}" == HEAD ]]; then
  printf '%s|%s\\n' "$GIT_TERMINAL_PROMPT" "$*" >> "$HOME/ls-remote-calls"
  [[ -f "$HOME/ls-remote-body" ]] || exit 128
  source "$HOME/ls-remote-body"
  exit
fi
args=()
for arg in "$@"; do
  if [[ "$arg" =~ ^(https://github\\.com/|git@github\\.com:)([^/]+/[^/]+)$ ]]; then args+=("$HOME/github/\${BASH_REMATCH[2]%.git}"); else args+=("$arg"); fi
done
exec ${REAL_GIT} "\${args[@]}"`,
  );
  checkout(home, join(home, ".dotfiles"), PUBLIC);
  checkout(home, join(home, ".dotfiles", "dot_claude"), PRIVATE);
  publish(home, PUBLIC, { [TEMPLATE]: "# none\n" });
  land(home, {});
};

export const fixture = (): Fixture => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "plugins-fx-")));
  const claude = join(home, ".claude");
  const plugins = join(claude, "plugins");
  const fx = { home, bin: join(home, "bin"), claude, plugins, cache: join(plugins, "cache"), tmp: join(home, "tmp") };
  for (const dir of [fx.bin, fx.cache, fx.tmp]) mkdirSync(dir, { recursive: true });
  stub(fx, "claude", `${CLAUDE_LOG}\nexit 0`);
  stub(fx, "gh", 'echo "gh stub" >&2; exit 1');
  sourceRepos(home, fx.bin);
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
export const OFFICIAL = "claude-plugins-official";

export const green = (fx: Fixture, verdict = "true"): string => {
  const clone = join(fx.plugins, "marketplaces", MINE);
  mkdirSync(clone, { recursive: true });
  git(fx.home, clone, "init", "-q");
  git(fx.home, clone, "commit", "-q", "--allow-empty", "-m", "c");
  stub(fx, "gh", `echo ${verdict}`);
  return git(fx.home, clone, "rev-parse", "HEAD");
};

export const section = (out: string, from: string, to: string): string => out.slice(out.indexOf(`${from}\n`), out.indexOf(`${to}\n`));

export const json = (path: string, data: unknown): void => {
  mkdirSync(resolve(path, ".."), { recursive: true });
  writeFileSync(path, JSON.stringify(data));
};

export const read = (path: string) => JSON.parse(readFileSync(path, "utf8"));

export const installs = ({ plugins }: Fixture, records: Record<string, unknown>): void =>
  json(join(plugins, "installed_plugins.json"), { version: 2, plugins: records });

export const version = ({ cache }: Fixture, market: string, name: string, ver: string): string => {
  const dir = join(cache, market, name, ver);
  mkdirSync(dir, { recursive: true });
  return dir;
};

export const install = (fx: Fixture, market: string, name: string, body = "x") => {
  const dir = version(fx, market, name, "1.0.0");
  writeFileSync(join(dir, "a.txt"), body);
  return [{ installPath: dir, version: "1.0.0" }];
};

export const marketplace = ({ plugins }: Fixture, market: string, entries: unknown): string => {
  const root = join(plugins, "marketplaces", market);
  json(join(root, ".claude-plugin", "marketplace.json"), { name: market, plugins: entries });
  return root;
};

export const lsRemote = ({ home }: { home: string }, body: string): void => {
  writeFileSync(join(home, "ls-remote-body"), body);
  writeFileSync(join(home, "ls-remote-calls"), "");
};

export type Clone = { upstream: string; clone: string; pin: string };

export const clonedMarket = (home: string, market: string, plugins: unknown, entries: Record<string, string> = {}): Clone => {
  const upstream = onGithub(home, `x/${market}`);
  const pin = publish(home, `x/${market}`, { ".claude-plugin/marketplace.json": JSON.stringify({ name: market, plugins }), ...entries });
  const clone = join(home, ".claude", "plugins", "marketplaces", market);
  git(home, home, "clone", "-q", upstream, clone);
  return { upstream, clone, pin };
};

export const pins = (refs: Record<string, string>) =>
  Object.fromEntries(Object.entries(refs).map(([market, ref]) => [market, { source: { source: "github", repo: `x/${market}`, ref } }]));

export const live = (home: string, refs: Record<string, string>, enabledPlugins: Record<string, boolean> = {}): void => {
  json(join(home, ".claude", "settings.json"), { enabledPlugins, extraKnownMarketplaces: pins(refs) });
  json(join(home, ".claude", "plugins", "known_marketplaces.json"), pins(refs));
};

export const pinned = (home: string, refs: Record<string, string>, records: Record<string, unknown> | string = {}): void => {
  live(home, refs);
  land(home, { extraKnownMarketplaces: pins(refs) }, records);
};

export const seed = (sha: string) => ({ sha, date: "2026-12-24", by: "seed" });
export const reviewed = (sha: string) => ({ sha, date: "2026-12-24", by: "review" });

export const calls = ({ home }: Fixture): string[] => {
  try {
    return readFileSync(join(home, "claude-calls"), "utf8").split("\n").filter(Boolean);
  } catch {
    return [];
  }
};

export const claudeCli = (fx: Fixture, before = ""): void =>
  stub(
    fx,
    "claude",
    `${CLAUDE_LOG}
installed="$HOME/.claude/plugins/installed_plugins.json"
settings="$HOME/.claude/settings.json"
known="$HOME/.claude/plugins/known_marketplaces.json"
rewrite() { local file="$1"; shift; local out; out=$(jq "$@" "$file") && printf '%s\\n' "$out" > "$file"; }
${before}
case "$1 $2 $3" in
"plugin marketplace add")
  repo="\${4%#*}"; ref="\${4##*#}"; name="\${repo#*/}"; clone="$HOME/.claude/plugins/marketplaces/$name"
  source='{source: "github", repo: $p, ref: $r}'
  if ! jq -e --arg n "$name" --arg p "$repo" --arg r "$ref" ".extraKnownMarketplaces[\\$n] | . == null or .source == $source" "$settings" > /dev/null; then
    echo "Failed to add marketplace: Cannot add marketplace \\"$name\\": its source doesn't match its extraKnownMarketplaces entry in user or managed settings; add it from the source that entry lists, or change the entry." >&2
    exit 1
  fi
  [[ -f "$known" ]] || echo '{}' > "$known"
  rewrite "$settings" --arg n "$name" --arg p "$repo" --arg r "$ref" ".extraKnownMarketplaces[\\$n].source = $source"
  rewrite "$known" --arg n "$name" --arg p "$repo" --arg r "$ref" ".[\\$n].source = $source"
  [[ -d "$clone" ]] || git clone -q "https://github.com/$repo" "$clone"
  git -C "$clone" fetch -q origin; git -C "$clone" checkout -q "$ref" ;;
"plugin marketplace remove")
  rewrite "$settings" --arg n "$4" 'del(.extraKnownMarketplaces[$n])'; rewrite "$known" --arg n "$4" 'del(.[$n])' ;;
"plugin uninstall "*)
  rewrite "$installed" --arg k "$3" 'del(.plugins[$k])'; rewrite "$settings" --arg k "$3" 'del(.enabledPlugins[$k])' ;;
"plugin enable "*) rewrite "$settings" --arg k "$3" '.enabledPlugins[$k] = true' ;;
"plugin disable "*) rewrite "$settings" --arg k "$3" '.enabledPlugins[$k] = false' ;;
"plugin install "*)
  dir="$HOME/.claude/plugins/cache/\${3#*@}/\${3%@*}/1.0.0"; mkdir -p "$dir"
  cp -R "$HOME/.claude/plugins/marketplaces/\${3#*@}/\${3%@*}/." "$dir/"
  [[ -f "$installed" ]] || echo '{"plugins":{}}' > "$installed"
  rewrite "$installed" --arg k "$3" --arg d "$dir" '.plugins[$k] = [{scope: "user", installPath: $d, version: "1.0.0"}]'
  rewrite "$settings" --arg k "$3" '.enabledPlugins[$k] = true' ;;
esac
exit 0`,
  );

export type CheckSource = {
  name: string;
  repo: string;
  clone: string;
  pin: string;
  next: string;
  folders: string[];
  first: boolean;
  isNew: boolean;
  enabled: boolean;
  updatesItself: boolean;
  plugins?: string[];
  plugin?: string;
  skill?: string;
  shape: string[];
  review: string;
  findingsFile: string;
};
export type CheckLine = { out: string; accepted: string; sources: CheckSource[]; unread: { name: string; next: string; why: string }[] };

export const OUT = "checked";

export const check = (fx: Fixture, ...args: string[]): Result & { line: CheckLine } => {
  const r = run(fx, "check", ...args, "--out", join(fx.home, OUT));
  return { ...r, line: r.out ? read(join(fx.home, OUT, "check.json")) : { out: "", accepted: "", sources: [], unread: [] } };
};

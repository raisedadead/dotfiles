import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

const RIG_METRICS = resolve(import.meta.dir, "../../exact_dot_bin/executable_rig-metrics");
const UNTIL = "2026-11-12";
const TS = "2026-11-12T10:00:00.000Z";

let home: string;
let ids = 0;

const run = (...args: string[]) => {
  const proc = Bun.spawnSync(["bun", RIG_METRICS, ...args], { env: { PATH: process.env.PATH ?? "", HOME: home } });
  return { code: proc.exitCode, out: proc.stdout.toString(), err: proc.stderr.toString() };
};

const report = (...args: string[]) => {
  const { code, out, err } = run(...args);
  if (code !== 0) throw new Error(`exit ${code}: ${err}`);
  return JSON.parse(out);
};

const put = (path: string, rows: unknown[]) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, rows.map(row => JSON.stringify(row)).join("\n") + "\n");
};

const session = (rows: unknown[], project = "-Users-op-repo", name = `s${++ids}.jsonl`) => put(join(home, ".claude/projects", project, name), rows);

const says = (text: string, extra: Record<string, unknown> = {}) => ({ type: "user", timestamp: TS, origin: { kind: "human" }, message: { role: "user", content: text }, ...extra });

const result = (text: string, isError = true, ts = TS) => ({
  type: "user",
  timestamp: ts,
  message: { role: "user", content: [{ type: "tool_result", tool_use_id: `tu_${++ids}`, is_error: isError, content: [{ type: "text", text }] }] },
});

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rig-metrics-"));
});

afterEach(() => rmSync(home, { recursive: true, force: true }));

test("a short message that opens with a correction counts, and other messages do not", () => {
  session([
    says("No, land it on main."),
    says("STOP GUESSING,"),
    says("Why did you miss the root password issue."),
    says("I do not want a PR for this."),
    says("Now add the test for the parser."),
    says("Please do not stop until the build is green."),
    says(`No. ${"x".repeat(300)}`),
  ]);
  const { total } = report("--until", UNTIL, "7");
  expect(total).toMatchObject({ operatorMessages: 7, corrections: 4, correctionsPer100: 57.1 });
});

test("only the operator's own messages count", () => {
  session([
    says("No, wrong repo."),
    says("<bash-input>git status</bash-input>"),
    says("<task-notification>done</task-notification>"),
    says("This session is being continued from a previous conversation."),
    says("No, not this.", { isMeta: true }),
    says("No, not this.", { isSidechain: true }),
    says("No, not this.", { origin: { kind: "task-notification" } }),
    says("Stop.", { origin: undefined, turnOrigin: "human" }),
    says("Stop.", { origin: undefined, turnOrigin: "human", promptSource: "sdk" }),
  ]);
  session([says("No, wrong.")], "-Users-op-repo", "s/subagents/agent-a1.jsonl");
  session([says("No, wrong.")], "-private-tmp-oneshot-probe");
  session([says("No, wrong.", { cwd: "/private/tmp/rigfx-1" })]);
  const { total } = report("--until", UNTIL, "7");
  expect(total).toMatchObject({ operatorMessages: 2, corrections: 2 });
});

test("a rig refusal counts, and a harness error or a passing result does not", () => {
  session([
    result("<tool_use_error>The rig cannot read a command built at run time.</tool_use_error>"),
    result("This command requires approval"),
    result("Permission to use Bash with command git push has been denied."),
    result("TaskCreated hook feedback: Task name is outside the form"),
    result("<tool_use_error>String to replace not found in file.</tool_use_error>"),
    result("File has been modified since read"),
    result("<tool_use_error>InputValidationError: bad input</tool_use_error>"),
    result("exit 1: tests failed"),
    result("<tool_use_error>looks like one, but passed</tool_use_error>", false),
    result("ok", false),
  ]);
  session([result("A gatherer agent may run only: rg", true), result("<tool_use_error>A gatherer agent may run only: rg</tool_use_error>")], "-Users-op-repo", "s/subagents/agent-a2.jsonl");
  const { total } = report("--until", UNTIL, "7");
  expect(total).toMatchObject({ toolResults: 12, refusals: 5, refusalsPer100: 41.7 });
});

test("a refused call inside a script counts, and a cancelled one does not", () => {
  const denied = (text: string, toolDenialKind: string) => ({ ...result(text), toolDenialKind });
  session([
    denied("A search from the home folder or from / is blocked", "permission-rule"),
    denied("The operator said no", "user-rejected"),
    denied("This command requires approval", "permission-rule"),
    denied("stopped", "cancelled"),
    denied("stopped", "interrupted"),
    result("exit 1: tests failed"),
  ]);
  const { total } = report("--until", UNTIL, "7");
  expect(total).toMatchObject({ toolResults: 6, refusals: 3 });
});

test("the numbers come per ISO week, inside the window only", () => {
  session([
    result("This command requires approval", true, "2026-11-02T10:00:00.000Z"),
    result("ok", false, "2026-11-08T23:59:59.000Z"),
    result("This command requires approval", true, "2026-11-09T00:00:00.000Z"),
    result("This command requires approval", true, "2026-10-01T00:00:00.000Z"),
    result("This command requires approval", true, "2026-11-13T00:00:00.000Z"),
    says("No."),
  ]);
  const { window, weeks } = report("--until", UNTIL, "14");
  expect(window).toEqual({ since: "2026-10-30", until: UNTIL, days: 14 });
  expect(weeks).toEqual([
    { week: "2026-W45", operatorMessages: 0, corrections: 0, toolResults: 2, refusals: 1, correctionsPer100: 0, refusalsPer100: 50 },
    { week: "2026-W46", operatorMessages: 1, corrections: 1, toolResults: 1, refusals: 1, correctionsPer100: 100, refusalsPer100: 100 },
  ]);
});

const ASKS = ".local/state/jev/asks.jsonl";

const putAsks = (rows: unknown[]) => put(join(home, ASKS), rows);

const card = (kind?: string, ts = TS, answer = "ask") => ({ ts, kind, answer, command: "PRIVATE-COMMAND-TEXT", summary: ["PRIVATE-SUMMARY-TEXT"] });

test("a card counts in its area, one case for each area, and the largest area comes first", () => {
  const kinds = {
    land: "land · repo",
    chain: "chain",
    "1password run": "op run --env-file x",
    "1password other": "op read op://x",
    "docker inspect": "docker service inspect web",
    "secret file": "⚠ READS A SECRET FILE: x",
    "env dump": "⚠ SHOWS A SECRET VALUE: env",
    dotfile_apply: "dotfile_apply ~/.zshrc",
    worktree_remove: "worktree_remove x",
    "push, ship and gh": "git push origin x",
    "claude start": "claude --resume",
    "infra and cloud": "kubectl get pods",
    other: "ls",
  };

  putAsks([...Object.values(kinds).map(kind => card(kind)), card()]);
  const { cards } = report("--until", UNTIL, "7");
  expect(cards.total).toBe(14);
  expect(cards.perDay).toBe(2);
  expect(cards.days).toEqual({ "2026-11-12": 14 });
  expect(cards.areas).toEqual(Object.fromEntries(Object.keys(kinds).map(area => [area, area === "other" ? 2 : 1])));
  expect(Object.keys(cards.areas)[0]).toBe("other");
});

test("each pattern of an area matches", () => {
  putAsks([
    card("ship · x"), card("gh pr ready"), card("1PASSWORD item"), card("op item get x"), card("op environment x"), card("op document x"),
    card("docker inspect x"), card("docker config ls"), card("compose config"), card("printenv"), card("helm list"), card("cf zones"), card("terraform plan"),
    card("ansible-playbook x"), card("wrangler deploy"), card("docker ps"), card("wt remove · x"), card("git worktree remove x"), card("home push (2 commits)"),
  ]);
  const { areas } = report("--until", UNTIL, "7").cards;
  expect(areas).toEqual({ "infra and cloud": 6, "1password other": 4, "docker inspect": 3, "push, ship and gh": 3, worktree_remove: 2, "env dump": 1 });
});

test("the first matching area wins", () => {
  putAsks([card("⚠ READS A SECRET FILE: op run x"), card("land · op run x"), card("kubectl exec -- printenv"), card("docker inspect kubectl")]);
  const { areas } = report("--until", UNTIL, "7").cards;
  expect(areas).toEqual({ "1password run": 1, land: 1, "docker inspect": 1, "env dump": 1 });
});

test("only a card inside the window counts, and an answer other than ask does not", () => {
  putAsks([
    card("land", "2026-11-05T23:59:59Z"),
    card("land", "2026-11-06T00:00:00Z"),
    card("land", "2026-11-12T23:59:59Z"),
    card("land", "2026-11-13T00:00:00Z"),
    card("land", TS, "tool"),
    card("land", TS, "closed"),
  ]);
  const { cards } = report("--until", UNTIL, "7");
  expect(cards.total).toBe(2);
  expect(cards.days).toEqual({ "2026-11-06": 1, "2026-11-12": 1 });
  expect(cards.perDay).toBe(0.3);
});

test("a broken line is skipped, and a missing file gives zeros", () => {
  mkdirSync(join(home, ".local/state/jev"), { recursive: true });
  writeFileSync(join(home, ASKS), [JSON.stringify(card("land")), "{not json", "", "null", JSON.stringify(card("chain"))].join("\n") + "\n");
  expect(report("--until", UNTIL, "7").cards).toMatchObject({ total: 2, areas: { land: 1, chain: 1 } });
  rmSync(join(home, ASKS));
  expect(report("--until", UNTIL, "7").cards).toEqual({ total: 0, perDay: 0, days: {}, areas: {} });
});

test("a log that cannot be read is an error, not zero cards", () => {
  rmSync(join(home, ASKS), { force: true });
  mkdirSync(join(home, ASKS), { recursive: true });
  const { code } = run("--until", UNTIL, "7");
  rmSync(join(home, ASKS), { recursive: true });
  expect(code).not.toBe(0);
});

test("no command or summary text reaches the output", () => {
  putAsks([card("land"), card("op run x"), card()]);
  const { out } = run("--until", UNTIL, "7");
  expect(out).not.toContain("PRIVATE-COMMAND-TEXT");
  expect(out).not.toContain("PRIVATE-SUMMARY-TEXT");
});

test("an empty home prints zeros, and a bad argument exits 64 with the usage", () => {
  expect(report("--until", UNTIL).total).toEqual({ operatorMessages: 0, corrections: 0, toolResults: 0, refusals: 0, correctionsPer100: 0, refusalsPer100: 0 });
  for (const args of [["triggers"], ["--until", "soon"], ["7", "8"], ["0"]]) {
    const { code, err } = run(...args);
    expect(code).toBe(64);
    expect(err).toContain("usage: rig-metrics [--until YYYY-MM-DD] [days]");
  }
});

import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { main } from "../../exact_dot_bin/executable_due-reminder";

const MARKER = "[due-reminder]";
const MORNING = new Date(2026, 11, 23, 9, 0);

type Reminder = { id: string; listName: string; isCompleted: boolean; title: string; notes?: string };

let home: string;
let root: string;
let reminders: Reminder[];
let calls: string[][];
let printed: string[];
let broken: string;
let alerts: number;
let alertCode: number;

const put = (path: string, text: string, mode = 0o644) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  chmodSync(path, mode);
};

const openWork = (project: string, ...lines: string[]) => {
  const path = join(root, project, ".scratchpad/OPEN-WORK.md");
  put(path, lines.join("\n") + "\n");

  return path;
};

const rigMetrics = (body: string) => put(join(home, ".bin/rig-metrics"), body);

const remind = (args: string[]) => {
  calls.push(args);

  if (args[0] === broken) return { code: 1, out: "", err: "denied" };

  return { code: 0, out: args[0] === "show" ? JSON.stringify(reminders) : "{}", err: "" };
};

const alert = () => {
  alerts += 1;

  return { code: alertCode, out: "", err: alertCode ? "no display" : "" };
};

const run = (args: string[] = [], now = MORNING) => main(["--root", root, ...args], { now, home, remind, alert, print: line => printed.push(line) });

const writes = () => calls.filter(call => call[0] !== "show");
const flag = (call: string[], name: string) => call[call.indexOf(name) + 1] ?? "";
const notesOf = (call: string[]) => flag(call, "--notes").split("\n");

const own = (id: string, extra: Partial<Reminder> = {}): Reminder => ({ id, listName: "Reminders", isCompleted: false, title: "Open work: 1 due", notes: `alpha O1 Old\n${MARKER}`, ...extra });

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "due-home-"));
  root = mkdtempSync(join(tmpdir(), "due-root-"));
  reminders = [];
  calls = [];
  printed = [];
  broken = "";
  alerts = 0;
  alertCode = 0;
});

afterEach(() => {
  rmSync(home, { recursive: true, force: true });
  rmSync(root, { recursive: true, force: true });
});

test("adds one reminder for the lines due today or earlier", () => {
  openWork(
    "group/alpha",
    "- O1 later A Count the blue widgets · until 2026-12-20",
    "- O2 later H Press the green button · until 2026-12-23",
    "- O3 later A Not yet · until 2026-12-24",
    "- O4 next A Not a later line · until 2026-12-01",
    "- O5 later A No date at all",
  );
  openWork("beta", "- O9 later A Sweep the made-up floor · until 2026-12-01");

  expect(run()).toBe(0);

  expect(writes()).toHaveLength(1);
  const [add] = writes();
  expect(add[0]).toBe("add");
  expect(flag(add, "--list")).toBe("Reminders");
  expect(flag(add, "--title")).toBe("Open work: 3 due");
  expect(flag(add, "--due")).toBe("2026-12-23 09:30");
  expect(flag(add, "--alarm")).toBe("2026-12-23 09:30");
  expect(notesOf(add)).toEqual([
    "beta O9 Sweep the made-up floor (since 2026-12-01)",
    "alpha O1 Count the blue widgets (since 2026-12-20)",
    "alpha O2 Press the green button (since 2026-12-23)",
    MARKER,
  ]);
});

test("after 09:30 the reminder is due five minutes from now", () => {
  openWork("alpha", "- O1 later A Widget · until 2026-12-20");
  run([], new Date(2026, 11, 23, 14, 58));
  expect(flag(writes()[0], "--due")).toBe("2026-12-23 15:03");
  expect(flag(writes()[0], "--alarm")).toBe("2026-12-23 15:03");
});

test("edits its own open reminder and completes a second one, and touches no other", () => {
  openWork("alpha", "- O1 later A Widget · until 2026-12-20");
  reminders = [
    own("AAA", { title: "Renamed by hand" }),
    own("BBB"),
    own("CCC", { notes: "Open work, written by a person" }),
    own("DDD", { notes: `quoted ${MARKER} inside a line` }),
    own("EEE", { listName: "Groceries" }),
    own("FFF", { isCompleted: true }),
  ];

  expect(run()).toBe(0);

  expect(writes().map(call => call.slice(0, 2))).toEqual([["complete", "BBB"], ["edit", "AAA"]]);
  expect(flag(writes()[1], "--title")).toBe("Open work: 1 due");
});

test("with nothing due, adds nothing and completes its own open reminder", () => {
  openWork("alpha", "- O1 later A Widget · until 2027-01-01");
  reminders = [own("AAA"), own("CCC", { notes: "mine" })];

  expect(run()).toBe(0);
  expect(writes().map(call => call.slice(0, 2))).toEqual([["complete", "AAA"]]);

  calls = [];
  reminders = [];
  expect(run()).toBe(0);
  expect(writes()).toEqual([]);
});

test("a dry run prints the reminder and writes nothing", () => {
  const path = openWork("alpha", "- O1 later A Widget · until 2026-12-20", "## Notes", "### O1", "Check: rig-metrics 7");
  rigMetrics("console.log('counted')");

  expect(run(["--dry-run"])).toBe(0);

  expect(writes()).toEqual([]);
  expect(existsSync(join(dirname(path), "checks"))).toBe(false);
  expect(printed.join("\n")).toContain("Open work: 1 due");
  expect(printed.join("\n")).toContain("alpha O1 Widget (since 2026-12-20)");
});

test("runs an allowed check, saves its output beside the list and names the file", () => {
  const path = openWork(
    "alpha",
    "- O1 later A Widget · until 2026-12-20",
    "- O2 later A Gadget · until 2026-12-20",
    "## Notes",
    "### O1",
    "Some history.",
    "Check: rig-metrics 60",
    "### O2",
    "Check: rig-metrics",
    "### O3",
    "Check: rig-metrics 3",
  );

  const before = readFileSync(path, "utf8");

  rigMetrics("console.log(JSON.stringify(process.argv.slice(2)))");

  expect(run()).toBe(0);

  const checks = join(dirname(path), "checks");
  expect(readFileSync(join(checks, "O1-2026-12-23.txt"), "utf8")).toBe('["60"]\n');
  expect(readFileSync(join(checks, "O2-2026-12-23.txt"), "utf8")).toBe("[]\n");
  expect(existsSync(join(checks, "O3-2026-12-23.txt"))).toBe(false);
  expect(notesOf(writes()[0])[0]).toBe(`alpha O1 Widget (since 2026-12-20) · check: ${join(checks, "O1-2026-12-23.txt")}`);
  expect(readFileSync(path, "utf8")).toBe(before);
});

test.each([
  "rig-metrics 0",
  "rig-metrics 61",
  "rig-metrics 07",
  "rig-metrics 7 --until 2026-01-01",
  "rig-metrics 7; touch PWNED",
  "rig-metrics $(touch PWNED)",
  "/tmp/rig-metrics",
  "`rig-metrics`",
  "touch PWNED",
])("does not run the check %p", command => {
  openWork("alpha", "- O1 later A Widget · until 2026-12-20", "## Notes", "### O1", `Check: ${command}`);
  rigMetrics(`require("node:fs").writeFileSync(${JSON.stringify(join(home, "PWNED"))}, "")`);

  expect(run()).toBe(0);

  expect(existsSync(join(home, "PWNED"))).toBe(false);
  expect(notesOf(writes()[0])[0]).toBe("alpha O1 Widget (since 2026-12-20) · check not allowed");
});

test("a failed check is reported as failed, first in the notes", () => {
  const path = openWork("alpha", "- O1 later A Widget · until 2026-12-20", "## Notes", "### O1", "Check: rig-metrics 7");
  rigMetrics("console.error('boom'); process.exit(3)");

  expect(run()).toBe(1);

  const saved = join(dirname(path), "checks/O1-2026-12-23.txt");
  expect(readFileSync(saved, "utf8")).toContain("boom");
  expect(notesOf(writes()[0]).slice(0, 2)).toEqual(["FAILED: 1 check failed", `alpha O1 Widget (since 2026-12-20) · check failed: ${saved}`]);
  expect(flag(writes()[0], "--title")).toBe("FAILED: open work, 1 due");
  expect(alerts).toBe(0);
});

test("names a dated line it cannot parse and a file it cannot read", () => {
  const bad = openWork(
    "alpha",
    "- `later`: the work is not planned yet, until 2026-01-01 or so.",
    "- O1 later A Widget · until 2026-12-20",
    "- O2 later A Bad month · until 2026-13-01",
    "- O3 later X Bad owner · until 2026-12-01",
    "- O4 later A Tail after the date · until 2026-12-01 · more",
    "- O5 later A Short date · until 2026-1-7",
  );

  const locked =openWork("beta", "- O1 later A Widget · until 2026-12-20");

  chmodSync(locked, 0o000);

  expect(run()).toBe(1);

  const notes = notesOf(writes()[0]);
  expect(notes[0]).toBe("FAILED: 5 not read");
  expect(notes).toContain(`not parsed: ${bad} line 3`);
  expect(notes).toContain(`not parsed: ${bad} line 4`);
  expect(notes).toContain(`not parsed: ${bad} line 5`);
  expect(notes).toContain(`not parsed: ${bad} line 6`);
  expect(notes).toContain(`not read: ${locked}`);
  expect(notes.join("\n")).not.toContain("Bad month");
  expect(flag(writes()[0], "--title")).toBe("FAILED: open work, 1 due");
});

test("a reading failure with nothing due still says so in a reminder", () => {
  openWork("alpha", "- O2 later A Bad month · until 2026-13-01");
  reminders = [own("AAA")];

  expect(run()).toBe(1);

  expect(writes().map(call => call[0])).toEqual(["edit"]);
  expect(flag(writes()[0], "--title")).toBe("FAILED: open work, 0 due");
});

test("skips node_modules, _archive, scratch folders and projects that are too deep", () => {
  const line = "- O1 later A Widget · until 2026-12-20";
  openWork("a/b/c/d", line);
  openWork("a/b/c/d/e", line);
  openWork("x/node_modules/pkg", line);
  openWork("x/_archive/old", line);
  openWork("x/.scratchpad/tmp/copy", line);

  run();

  expect(flag(writes()[0], "--title")).toBe("Open work: 1 due");
});

test("a root that does not exist is a reading failure", () => {
  root = join(root, "missing");
  expect(run()).toBe(1);
  expect(notesOf(writes()[0])).toContain(`not read: ${root}`);
});

test("when the open reminders cannot be read, nothing is written", () => {
  openWork("alpha", "- O1 later A Widget · until 2026-12-20");
  broken = "show";

  expect(run()).toBe(1);

  expect(writes()).toEqual([]);
  expect(printed.join("\n")).toContain("remindctl show failed: denied");
});

test("a failed write gives a failed exit", () => {
  openWork("alpha", "- O1 later A Widget · until 2026-12-20");
  broken = "add";

  expect(run()).toBe(1);
  expect(printed.join("\n")).toContain("remindctl add failed: denied");
});

test("a failed complete of a second reminder is said in the one that stays", () => {
  openWork("alpha", "- O1 later A Widget · until 2026-12-20");
  reminders = [own("AAA"), own("BBB")];
  broken = "complete";

  expect(run()).toBe(1);

  expect(notesOf(writes()[1])[0]).toBe("FAILED: 1 remindctl call failed");
  expect(flag(writes()[1], "--title")).toBe("FAILED: open work, 1 due");
});

test.each([
  ["show", true, []],
  ["add", true, []],
  ["edit", true, ["AAA"]],
  ["complete", true, ["AAA", "BBB"]],
  ["complete", false, ["AAA"]],
])("a failed %s raises one notification (something due: %p)", (command, due, ids) => {
  openWork("alpha", `- O1 later A Widget · until ${due ? "2026-12-20" : "2027-01-01"}`);
  reminders = ids.map(id => own(id));
  broken = command;

  expect(run()).toBe(1);

  expect(alerts).toBe(1);
});

test("no notification without a remindctl failure, and none on a dry run", () => {
  openWork("alpha", "- O1 later A Widget · until 2026-12-20");

  expect(run()).toBe(0);

  broken = "show";
  expect(run(["--dry-run"])).toBe(1);
  expect(alerts).toBe(0);
});

test("a notification that fails too is printed and the exit stays 1", () => {
  openWork("alpha", "- O1 later A Widget · until 2026-12-20");
  broken = "add";
  alertCode = 1;

  expect(run()).toBe(1);

  expect(printed.join("\n")).toContain("notification failed: no display");
});

test.each(["- Check: rig-metrics 7", "* Check: rig-metrics 7", "  Check: rig-metrics 7", "  - Check: rig-metrics 7"])("reads the check line %p", line => {
  const path = openWork("alpha", "- O1 later A Widget · until 2026-12-20", "## Notes", "### O1", line);
  rigMetrics("console.log(process.argv[2])");

  expect(run()).toBe(0);

  expect(readFileSync(join(dirname(path), "checks/O1-2026-12-23.txt"), "utf8")).toBe("7\n");
});

test("an indented check still goes through the allowlist", () => {
  openWork("alpha", "- O1 later A Widget · until 2026-12-20", "## Notes", "### O1", "  - Check: touch PWNED");

  expect(run()).toBe(0);

  expect(notesOf(writes()[0])[0]).toBe("alpha O1 Widget (since 2026-12-20) · check not allowed");
});

test("its own reminder stays its own when text is added under the marker", () => {
  openWork("alpha", "- O1 later A Widget · until 2026-12-20");
  reminders = [own("AAA", { notes: `alpha O1 Old\n${MARKER}\nadded by hand` })];

  expect(run()).toBe(0);

  expect(writes().map(call => call.slice(0, 2))).toEqual([["edit", "AAA"]]);
});

test("an unknown argument is refused", () => {
  expect(run(["--force"])).toBe(64);
  expect(calls).toEqual([]);
});

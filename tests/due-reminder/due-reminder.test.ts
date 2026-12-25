import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { claudeLink, dsRunner, main } from "../../exact_dot_bin/executable_due-reminder";

const SOURCE = "From your Mac's 9:00 check";
const MANAGED = "remindctl URL (managed): ";
const MORNING = new Date(2026, 11, 23, 9, 0);
const NEXT_DAY = new Date(2026, 11, 24, 9, 0);

type Reminder = { id: string; listName: string; isCompleted: boolean; title: string; notes?: string; url?: string; due?: string; completionDate?: string };

let home: string;
let root: string;
let reminders: Reminder[];
let calls: string[][];
let dsCalls: { root: string; args: string[] }[];
let dsCode: number;
let printed: string[];
let broken: string;
let alerts: number;
let alertCode: number;
let serial: number;
let zone: string | undefined;

const put = (path: string, text: string, mode = 0o644) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  chmodSync(path, mode);
};

const listPath = (project: string) => join(root, project, ".scratchpad/OPEN-WORK.md");

const openWork = (project: string, ...lines: string[]) => {
  const path = listPath(project);
  put(path, lines.join("\n") + "\n");

  return path;
};

const rigMetrics = (body: string) => put(join(home, ".bin/rig-metrics"), body);

const flag = (call: string[], name: string) => (call.includes(name) ? call[call.indexOf(name) + 1] : undefined);

const remind = (args: string[]) => {
  calls.push(args);
  const [verb, target = ""] = args;

  if (verb === broken) return { code: 1, out: "", err: "denied" };

  if (verb === "show") {
    if (target !== "all") return { code: 1, out: "", err: `unexpected filter ${target}` };

    return { code: 0, out: JSON.stringify(reminders), err: "" };
  }

  if (verb === "delete") reminders = reminders.filter(one => one.id !== target);
  else if (verb === "add" || verb === "edit") {
    const one = verb === "add" ? { id: `R${(serial += 1)}`, listName: flag(args, "--list") ?? "", isCompleted: false, title: "" } : reminders.find(each => each.id === target);

    if (!one) return { code: 1, out: "", err: "no such reminder" };

    const next: Reminder = { ...one };
    next.title = flag(args, "--title") ?? next.title;
    next.due = flag(args, "--due") ?? next.due;
    next.url = flag(args, "--url") ?? next.url;
    const notes = flag(args, "--notes") ?? next.notes ?? "";
    next.notes = next.url ? `${notes}\n\n${MANAGED}${next.url}` : notes;
    reminders = verb === "add" ? [...reminders, next] : reminders.map(each => (each.id === target ? next : each));
  } else return { code: 1, out: "", err: `unexpected ${verb}` };

  return { code: 0, out: "{}", err: "" };
};

const ds = (dsRoot: string, args: string[]) => {
  dsCalls.push({ root: dsRoot, args });

  if (dsCode) return { code: dsCode, out: "", err: "ds: refused\nmore detail" };

  const path = join(dsRoot, ".scratchpad/OPEN-WORK.md");
  const [, id, state, tail] = args;
  writeFileSync(path, readFileSync(path, "utf8").replace(new RegExp(`^- ${id} later ([AH]) (.+?) · .*$`, "m"), `- ${id} ${state} $1 $2 · ${tail}`));

  return { code: 0, out: "", err: "" };
};

const alert = () => {
  alerts += 1;

  return { code: alertCode, out: "", err: alertCode ? "no display" : "" };
};

const run = (args: string[] = [], now = MORNING) => {
  calls = [];
  dsCalls = [];
  printed = [];

  return main(["--root", root, ...args], { now, home, remind, ds, alert, print: line => printed.push(line) });
};

const writes = () => calls.filter(call => call[0] !== "show");
const titles = () => reminders.filter(one => !one.isCompleted).map(one => one.title);
const titled = (start: string) => {
  const found = reminders.find(one => one.title.startsWith(start) && !one.isCompleted);

  if (!found) throw new Error(`no open reminder starts with ${start}: ${titles().join(" | ")}`);

  return found;
};
const notesOf = (start: string) => (titled(start).notes ?? "").split("\n\n" + MANAGED)[0].split("\n");
const failure = () => reminders.find(one => one.title.startsWith("Fix the 9:00 check") && !one.isCompleted);
const tick = (start: string, at: Date | undefined = MORNING) => {
  const found = titled(start);
  found.isCompleted = true;
  found.completionDate = at?.toISOString();

  return found.id;
};

const foreign = (id: string, extra: Partial<Reminder> = {}): Reminder => ({ id, listName: "Reminders", isCompleted: false, title: "Buy milk", notes: "written by a person", ...extra });

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "due-home-"));
  root = mkdtempSync(join(tmpdir(), "due-root-"));
  reminders = [];
  calls = [];
  dsCalls = [];
  printed = [];
  dsCode = 0;
  broken = "";
  alerts = 0;
  alertCode = 0;
  serial = 0;
  zone = process.env.TZ;
});

afterEach(() => {
  expect(calls.filter(call => call[0] === "complete")).toEqual([]);
  if (zone === undefined) delete process.env.TZ;
  else process.env.TZ = zone;
  rmSync(home, { recursive: true, force: true });
  rmSync(root, { recursive: true, force: true });
});

test("adds one reminder for each H line and one for each project with A lines, H first", () => {
  openWork(
    "group/alpha",
    "- O1 later A Count the blue widgets · until 2026-12-20",
    "- O2 later H Press the green button · until 2026-12-23",
    "- O3 later A Not yet · until 2026-12-24",
    "- O4 next A Not a later line · until 2026-12-01",
    "- O5 later A No date at all",
    "- O6 later A Polish the knob · until 2026-12-22",
  );
  openWork("beta", "- O9 later A Sweep the made-up floor · until 2026-12-01");

  expect(run()).toBe(0);

  expect(writes().map(call => call[0])).toEqual(["add", "add", "add"]);
  expect(titles()).toEqual(["Press the green button", "Start Claude on beta: 1 check due", "Start Claude on alpha: 2 checks due"]);
  const [add] = writes();
  expect(flag(add, "--list")).toBe("Reminders");
  expect(flag(add, "--due")).toBe("2026-12-23 09:30");
  expect(flag(add, "--alarm")).toBe("2026-12-23 09:30");
  expect(notesOf("Press")).toEqual(["Due today", `${SOURCE} · alpha O2`]);
  expect(notesOf("Start Claude on alpha")).toEqual(["3 days late", "Count the blue widgets", "Polish the knob", `${SOURCE} · alpha checks O1, O6`]);
  expect(notesOf("Start Claude on beta")).toEqual(["22 days late", "Sweep the made-up floor", `${SOURCE} · beta checks O9`]);
});

test("one day late is said in the singular", () => {
  openWork("alpha", "- O1 later H Widget · until 2026-12-22");
  run();
  expect(notesOf("Widget")[0]).toBe("1 day late");
});

test("the link opens Claude in the project with the work typed in", () => {
  openWork("alpha", "- O1 later A Widget · until 2026-12-20", "- O2 later H Button · until 2026-12-20", "- O3 later A Gadget · until 2026-12-20");

  run();

  const folder = encodeURIComponent(join(root, "alpha"));
  expect(titled("Button").url).toBe(`claude-cli://open?cwd=${folder}&q=Help%20me%20finish%20O2`);
  expect(titled("Start Claude").url).toBe(`claude-cli://open?cwd=${folder}&q=Do%20the%20due%20checks%20O1%2C%20O3`);
});

test("the link encodes the characters that can cut a detected URL", () => {
  expect(claudeLink("/a (b)/it's!*", "x (y)")).toBe("claude-cli://open?cwd=%2Fa%20%28b%29%2Fit%27s%21%2A&q=x%20%28y%29");
});

test("a leading dot of a project name is not shown, and the reminder is still found again", () => {
  openWork(".dotfiles", "- O1 later A Widget · until 2026-12-20");

  run();
  expect(titles()).toEqual(["Start Claude on dotfiles: 1 check due"]);
  expect(notesOf("Start Claude").at(-1)).toBe(`${SOURCE} · dotfiles checks O1`);

  expect(run()).toBe(0);
  expect(writes()).toEqual([]);
});

test.each([
  ["Why: the box fills up", "the box fills up"],
  ["- Why: the box fills up", "the box fills up"],
  ["  * Why: the box fills up", "the box fills up"],
  [`Why: ${"x".repeat(200)}`, "x".repeat(120)],
])("an H reminder says why, from %p", (line, why) => {
  openWork("alpha", "- O1 later H Widget · until 2026-12-23", "## Notes", "### O1", "history", line, "Why: a second one", "### O2", "Why: of another line");

  run();

  expect(notesOf("Widget")).toEqual(["Due today", why, `${SOURCE} · alpha O1`]);
});

test("after 09:30 a new reminder is due five minutes from now", () => {
  openWork("alpha", "- O1 later A Widget · until 2026-12-20");
  run([], new Date(2026, 11, 23, 14, 58));
  expect(flag(writes()[0], "--due")).toBe("2026-12-23 15:03");
  expect(flag(writes()[0], "--alarm")).toBe("2026-12-23 15:03");
});

test("reads all reminders once, and an unchanged reminder is not written again", () => {
  openWork("alpha", "- O1 later A Widget · until 2026-12-20", "- O2 later H Button · until 2026-12-23");
  run();

  expect(run()).toBe(0);

  expect(calls).toEqual([["show", "all", "--list", "Reminders", "--json", "--no-input"]]);
});

test("the same IDs keep the due time, and changed text is edited", () => {
  openWork("alpha", "- O1 later A Widget · until 2026-12-20");
  run();
  const { id } = titled("Start Claude");

  run([], NEXT_DAY);

  expect(writes()).toHaveLength(1);
  const [edit] = writes();
  expect(edit.slice(0, 2)).toEqual(["edit", id]);
  expect(edit).not.toContain("--due");
  expect(edit).not.toContain("--alarm");
  expect(notesOf("Start Claude")[0]).toBe("4 days late");
});

test("a changed url is edited", () => {
  openWork("alpha", "- O1 later H Widget · until 2026-12-20");
  run();
  titled("Widget").url = "claude-cli://open?cwd=%2Fold";

  run();

  expect(writes().map(call => call[0])).toEqual(["edit"]);
  expect(titled("Widget").url).toContain("q=Help%20me%20finish%20O1");
});

test("a project reminder that loses and gains an ID gets a new due time", () => {
  openWork("alpha", "- O1 later A One · until 2026-12-20", "- O2 later A Two · until 2026-12-20");
  run();
  const { id } = titled("Start Claude");
  openWork("alpha", "- O2 later A Two · until 2026-12-20", "- O3 later A Three · until 2026-12-23");

  run([], NEXT_DAY);

  expect(writes()).toHaveLength(1);
  expect(writes()[0].slice(0, 2)).toEqual(["edit", id]);
  expect(flag(writes()[0], "--due")).toBe("2026-12-24 09:30");
  expect(flag(writes()[0], "--alarm")).toBe("2026-12-24 09:30");
});

test("a line that changes from H to A moves to the project reminder", () => {
  openWork("alpha", "- O1 later H Widget · until 2026-12-20");
  run();
  const { id } = titled("Widget");
  openWork("alpha", "- O1 later A Widget · until 2026-12-20");

  expect(run()).toBe(0);

  expect(writes().map(call => call.slice(0, 2))).toEqual([["delete", id], ["add", "--list"]]);
  expect(titles()).toEqual(["Start Claude on alpha: 1 check due"]);
});

test("a line that is no longer due has its reminder deleted", () => {
  openWork("alpha", "- O1 later H Widget · until 2026-12-20");
  run();
  const { id } = titled("Widget");
  openWork("alpha", "- O1 later H Widget · until 2027-01-01");

  expect(run()).toBe(0);

  expect(writes()).toEqual([["delete", id, "--force", "--json", "--no-input"]]);
  expect(printed.join("\n")).toContain("nothing due");
});

test("touches no reminder that is not its own", () => {
  openWork("alpha", "- O1 later A Widget · until 2026-12-20");
  const others = [
    foreign("AAA"),
    foreign("BBB", { notes: `quoted ${SOURCE} · alpha checks O1 inside a line` }),
    foreign("CCC", { listName: "Groceries", notes: `${SOURCE} · alpha checks O1` }),
    foreign("DDD", { isCompleted: true, completionDate: MORNING.toISOString(), title: "Widget" }),
    foreign("EEE", { notes: undefined }),
  ];
  reminders = [...others];

  expect(run()).toBe(0);

  expect(writes().map(call => call[0])).toEqual(["add"]);
  expect(reminders.slice(0, 5)).toEqual(others);
  expect(dsCalls).toEqual([]);
});

test("its own reminder stays its own when text is added under the source line", () => {
  openWork("alpha", "- O1 later A Widget · until 2026-12-20");
  run();
  const one = titled("Start Claude");
  one.notes = `${one.notes}\nadded by hand`;

  run();

  expect(writes().map(call => call.slice(0, 2))).toEqual([["edit", one.id]]);
});

test("a duplicate is deleted", () => {
  openWork("alpha", "- O1 later H Widget · until 2026-12-20");
  run();
  reminders.push({ ...titled("Widget"), id: "TWIN" });

  expect(run()).toBe(0);

  expect(writes()).toEqual([["delete", "TWIN", "--force", "--json", "--no-input"]]);
});

test("an open old-form reminder is deleted and a completed one is left alone", () => {
  openWork("alpha", "- O1 later H Widget · until 2026-12-20");
  reminders = [
    foreign("OLD", { title: "Open work: 1 due", notes: "alpha O1 Widget\n[due-reminder]" }),
    foreign("DONE", { isCompleted: true, completionDate: MORNING.toISOString(), notes: "alpha O1 Widget\n[due-reminder]" }),
  ];

  expect(run()).toBe(0);

  expect(writes().map(call => call.slice(0, 2))).toEqual([["delete", "OLD"], ["add", "--list"]]);
  expect(dsCalls).toEqual([]);
});

test("H and project reminders with one and the same ID stay apart", () => {
  openWork("alpha", "- O1 later H Widget · until 2026-12-20", "- O2 later A Gadget · until 2026-12-20");
  run();
  reminders.push({ ...titled("Start Claude"), id: "X", title: "old", notes: `${SOURCE} · alpha O2` });

  run();

  expect(writes().map(call => call.slice(0, 2))).toEqual([["delete", "X"]]);
});

test("a tick sets the line to next, deletes the reminder and does not make it again", () => {
  const path = openWork("alpha", "- O1 later H Widget · until 2026-12-20", "## Notes", "### O1", "Check: rig-metrics 7");
  rigMetrics(`require("node:fs").appendFileSync(${JSON.stringify(join(home, "RUNS"))}, "x")`);
  run();
  const id = tick("Widget");

  expect(run([], NEXT_DAY)).toBe(0);

  expect(dsCalls).toEqual([{ root: join(root, "alpha"), args: ["set", "O1", "next", "ticked in Reminders 2026-12-23: check it, then close it; was H", "--who", "A"] }]);
  expect(writes()).toEqual([["delete", id, "--force", "--json", "--no-input"]]);
  expect(readFileSync(path, "utf8")).toContain("- O1 next H Widget · ticked in Reminders 2026-12-23");
  expect(readFileSync(join(home, "RUNS"), "utf8")).toBe("x");
});

test("a Why text that copies the source line of another project does not move the tick there", () => {
  openWork("alpha", "- O1 later H Widget · until 2026-12-20", "## Notes", "### O1", `Why: ${SOURCE} · beta O2`);
  openWork("beta", "- O2 later H Gadget · until 2026-12-20");
  run();
  tick("Widget");

  expect(run()).toBe(0);

  expect(dsCalls.map(call => [call.root, call.args[1]])).toEqual([[join(root, "alpha"), "O1"]]);
});

test("a tick on a project reminder handles each of its due lines", () => {
  openWork("alpha", "- O1 later A One · until 2026-12-20", "- O2 later A Two · until 2026-12-20");
  run();
  tick("Start Claude");

  expect(run()).toBe(0);

  expect(dsCalls.map(call => call.args[1])).toEqual(["O1", "O2"]);
  expect(dsCalls[0]?.args[3]).toBe("ticked in Reminders 2026-12-23: check it, then close it");
  expect(titles()).toEqual([]);
});

test("a line moved to a later date comes back, and can be ticked again", () => {
  openWork("alpha", "- O1 later H Widget · until 2026-12-20");
  run();
  tick("Widget");
  run();
  openWork("alpha", "- O1 later H Widget · until 2026-12-24");

  run([], NEXT_DAY);
  expect(titles()).toEqual(["Widget"]);
  tick("Widget", NEXT_DAY);

  expect(run([], NEXT_DAY)).toBe(0);

  expect(dsCalls).toHaveLength(1);
  expect(reminders).toEqual([]);
});

test("a tick from before the line's date does not count", () => {
  openWork("alpha", "- O1 later H Widget · until 2026-12-20");
  run();
  const id = tick("Widget");
  openWork("alpha", "- O1 later H Widget · until 2026-12-24");

  expect(run([], NEXT_DAY)).toBe(0);

  expect(dsCalls).toEqual([]);
  expect(writes().map(call => call.slice(0, 2))).toEqual([["delete", id], ["add", "--list"]]);
});

test("the day of a tick is the local day", () => {
  process.env.TZ = "Asia/Kolkata";
  openWork("alpha", "- O1 later H Widget · until 2026-12-23");
  run([], new Date(2026, 11, 23, 0, 10));
  const id = tick("Widget", new Date(2026, 11, 23, 0, 30));
  expect(reminders.find(one => one.id === id)?.completionDate).toStartWith("2026-12-22");

  expect(run()).toBe(0);

  expect(dsCalls[0]?.args[3]).toStartWith("ticked in Reminders 2026-12-23: ");
});

test("a tick handles only the line of its own project", () => {
  openWork("alpha", "- O1 later H Alpha widget · until 2026-12-20");
  openWork("beta", "- O1 later H Beta widget · until 2026-12-20");
  run();
  tick("Beta");

  run();

  expect(dsCalls.map(call => call.root)).toEqual([join(root, "beta")]);
  expect(titles()).toEqual(["Alpha widget"]);
});

test("when ds fails, the tick is kept, the line is not made again and the failure is said", () => {
  openWork("alpha", "- O1 later H Widget · until 2026-12-20");
  run();
  const id = tick("Widget");
  dsCode = 2;

  expect(run()).toBe(1);

  expect(reminders.map(one => one.id)).toContain(id);
  expect(titles()).toEqual(["Fix the 9:00 check: 1 tick not saved"]);
  expect(notesOf("Fix")).toEqual([`tick not saved: O1 in ${listPath("alpha")}: ds: refused`, SOURCE]);
  expect(alerts).toBe(0);

  dsCode = 0;
  expect(run()).toBe(0);
  expect(reminders).toEqual([]);
});

test("a completed own reminder with no completion date is a failure, not a tick", () => {
  openWork("alpha", "- O1 later H Widget · until 2026-12-20");
  run();
  const id = tick("Widget");
  delete reminders[0].completionDate;

  expect(run()).toBe(1);

  expect(dsCalls).toEqual([]);
  expect(reminders.map(one => one.id)).toContain(id);
  expect(failure()?.title).toBe("Fix the 9:00 check: 1 ticked reminder has no date");
});

test("a list that cannot be read for one day keeps its reminders as they are", () => {
  openWork("alpha", "- O1 later H Widget · until 2026-12-20", "- O2 later A Gadget · until 2026-12-20");
  run();
  const before = reminders.map(one => ({ ...one }));
  chmodSync(listPath("alpha"), 0o000);

  expect(run([], NEXT_DAY)).toBe(1);
  expect(writes().map(call => call[0])).toEqual(["add"]);
  expect(reminders.slice(0, 2)).toEqual(before);

  chmodSync(listPath("alpha"), 0o644);
  expect(run([], NEXT_DAY)).toBe(0);
  expect(writes().filter(call => call.includes("--due"))).toEqual([]);
  expect(failure()).toBeUndefined();
});

test("a project with a line it cannot parse has nothing retired and no tick used", () => {
  openWork("alpha", "- O1 later H Widget · until 2026-12-20", "- O2 later H Button · until 2026-12-20", "- O3 later H Lever · until 2026-12-20");
  run();
  const id = tick("Widget");
  openWork("alpha", "- O1 later H Widget · until 2026-12-20", "- O2 later H Button · until 2027-01-01", "- O3 later H Lever · until 2026-12-20", "- O4 later A Bad month · until 2026-13-01");

  expect(run()).toBe(1);

  expect(dsCalls).toEqual([]);
  expect(writes().filter(call => call[0] === "delete")).toEqual([]);
  expect(reminders.map(one => one.id)).toContain(id);
  expect(titles()).not.toContain("Widget");
  expect(titles()).toContain("Button");
});

test("a run on another root leaves the reminders of other projects alone", () => {
  openWork("alpha", "- O1 later H Widget · until 2026-12-20", "- O2 later A Gadget · until 2026-12-20");
  run();
  tick("Widget");
  const before = reminders.map(one => ({ ...one }));
  rmSync(join(root, "alpha"), { recursive: true });
  openWork("trial", "- O1 later H Trial · until 2026-12-20");

  expect(run()).toBe(0);

  expect(writes().map(call => call[0])).toEqual(["add"]);
  expect(reminders.slice(0, 2)).toEqual(before);
  expect(dsCalls).toEqual([]);
});

test("when the reminders cannot be read, nothing is written and no check runs", () => {
  const path = openWork("alpha", "- O1 later A Widget · until 2026-12-20", "## Notes", "### O1", "Check: rig-metrics 7");
  rigMetrics("console.log('counted')");
  broken = "show";

  expect(run()).toBe(1);

  expect(writes()).toEqual([]);
  expect(dsCalls).toEqual([]);
  expect(existsSync(join(dirname(path), "checks"))).toBe(false);
  expect(printed.join("\n")).toContain("remindctl show failed: denied");
});

test("a dry run prints each reminder and writes nothing", () => {
  const path = openWork("alpha", "- O1 later A Widget · until 2026-12-20", "- O2 later H Button · until 2026-12-20", "- O3 later H Lever · until 2026-12-20", "## Notes", "### O1", "Check: rig-metrics 7");
  rigMetrics("console.log('counted')");
  run();
  tick("Lever");
  rmSync(join(dirname(path), "checks"), { recursive: true });
  reminders = reminders.filter(one => one.title === "Lever");
  reminders.push(foreign("OLD", { notes: "[due-reminder]" }));

  expect(run(["--dry-run"])).toBe(0);

  expect(writes()).toEqual([]);
  expect(dsCalls).toEqual([]);
  expect(existsSync(join(dirname(path), "checks"))).toBe(false);
  const out = printed.join("\n");
  expect(out).toContain("would add: Button, due 2026-12-23 09:30");
  expect(out).toContain("would add: Start Claude on alpha: 1 check due");
  expect(out).toContain(`${SOURCE} · alpha checks O1`);
  expect(out).toContain("q=Help%20me%20finish%20O2");
  expect(out).toContain("would run: ds set O3 next");
  expect(out).toContain("would delete: Lever");
  expect(out).toContain("would delete: Buy milk");
});

test("runs an allowed check and saves its output beside the list, without naming it", () => {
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
  expect(titled("Start Claude").notes).not.toContain("checks/");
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
  expect(printed.join("\n")).toContain("check not allowed: alpha O1");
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

  expect(printed.join("\n")).toContain("check not allowed: alpha O1");
});

test("a failed check goes in a failure reminder of its own, written last", () => {
  const path = openWork("alpha", "- O1 later A Widget · until 2026-12-20", "## Notes", "### O1", "Check: rig-metrics 7");
  rigMetrics("console.error('boom'); process.exit(3)");

  expect(run()).toBe(1);

  const saved = join(dirname(path), "checks/O1-2026-12-23.txt");
  expect(readFileSync(saved, "utf8")).toContain("boom");
  expect(titles()).toEqual(["Start Claude on alpha: 1 check due", "Fix the 9:00 check: 1 check failed"]);
  expect(notesOf("Fix")).toEqual([`check failed: ${saved}`, SOURCE]);
  expect(titled("Fix").url).toBeUndefined();
  expect(flag(writes()[1], "--due")).toBe("2026-12-23 09:30");
  expect(alerts).toBe(0);
});

test("the failure reminder is edited, not added again, and deleted when nothing failed", () => {
  openWork("alpha", "- O1 later A Bad month · until 2026-13-01");
  run();
  const { id } = titled("Fix");

  expect(run()).toBe(1);
  expect(writes()).toEqual([]);

  openWork("alpha", "- O1 later A Good month · until 2027-01-01");
  expect(run()).toBe(0);
  expect(writes()).toEqual([["delete", id, "--force", "--json", "--no-input"]]);
});

test("a ticked failure reminder is deleted", () => {
  openWork("alpha", "- O1 later A Bad month · until 2026-13-01");
  run();
  tick("Fix");
  openWork("alpha", "- O1 later A Good month · until 2027-01-01");

  expect(run()).toBe(0);

  expect(reminders).toEqual([]);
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
  const locked = openWork("beta", "- O1 later A Widget · until 2026-12-20");
  chmodSync(locked, 0o000);

  expect(run()).toBe(1);

  expect(titled("Fix").title).toBe("Fix the 9:00 check: 1 list not read, 4 lines not understood");
  const notes = notesOf("Fix");
  expect(notes).toEqual([`not read: ${locked}`, ...[3, 4, 5, 6].map(line => `not parsed: ${bad} line ${line}`), SOURCE]);
  expect(notesOf("Start Claude")).not.toContain("Bad month");
});

test("skips node_modules, _archive, scratch folders and projects that are too deep", () => {
  const line = "- O1 later A Widget · until 2026-12-20";
  openWork("a/b/c/d", line);
  openWork("a/b/c/d/e", line);
  openWork("x/node_modules/pkg", line);
  openWork("x/_archive/old", line);
  openWork("x/.scratchpad/tmp/copy", line);

  run();

  expect(titles()).toEqual(["Start Claude on d: 1 check due"]);
});

test("a root that does not exist is a reading failure", () => {
  root = join(root, "missing");
  expect(run()).toBe(1);
  expect(notesOf("Fix")).toContain(`not read: ${root}`);
});

test.each(["add", "edit", "delete"])("a failed %s is counted, said and raises one notification", verb => {
  openWork("alpha", "- O1 later H Widget · until 2026-12-20", "- O2 later H Button · until 2026-12-20");
  run();
  if (verb === "add") reminders = [];
  if (verb === "delete") openWork("alpha", "- O1 later H Widget · until 2027-01-01", "- O2 later H Button · until 2027-01-01");
  broken = verb;

  expect(run([], NEXT_DAY)).toBe(1);

  expect(alerts).toBe(1);
  expect(printed.join("\n")).toContain(`remindctl ${verb} failed: denied`);
  if (verb !== "add") expect(failure()?.title).toBe("Fix the 9:00 check: 2 Reminders changes failed");
});

test("no notification without a remindctl failure, and none on a dry run", () => {
  openWork("alpha", "- O1 later A Widget · until 2026-12-20");

  expect(run()).toBe(0);
  expect(alerts).toBe(0);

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

test("ds runs from the home folder with the project as its root, also with a bare PATH", () => {
  put(join(home, ".bin/ds"), '#!/bin/sh\necho "$DS_ROOT|$HOME|$PATH|$*"\n', 0o755);
  const path = process.env.PATH;
  process.env.PATH = "/usr/bin:/bin";

  const result = dsRunner(home)("/some/project", ["set", "O1", "next"]);
  process.env.PATH = path;

  expect(result.code).toBe(0);
  expect(result.out).toBe(`/some/project|${home}|${home}/.local/share/vite-plus/bin:/opt/homebrew/bin:/usr/bin:/bin|set O1 next\n`);
});

test("an unknown argument is refused", () => {
  expect(run(["--force"])).toBe(64);
  expect(calls).toEqual([]);
});

test("a linked checks folder is refused, so no check output lands where it points", () => {
  const path = openWork("alpha", "- O1 later A Widget · until 2026-12-20", "## Notes", "### O1", "Check: rig-metrics 7");
  rigMetrics("console.log('counted')");
  const outside = join(home, "outside");
  mkdirSync(outside);
  symlinkSync(outside, join(dirname(path), "checks"));

  expect(run()).toBe(1);

  expect(readdirSync(outside)).toEqual([]);
  expect(notesOf("Fix")).toEqual([`check failed: could not save ${join(dirname(path), "checks/O1-2026-12-23.txt")}`, SOURCE]);
});

test("a linked check file is replaced by a new file, and its target stays", () => {
  const path = openWork("alpha", "- O1 later A Widget · until 2026-12-20", "## Notes", "### O1", "Check: rig-metrics 7");
  rigMetrics("console.log('counted')");
  const victim = join(home, "victim");
  put(victim, "mine\n");
  const saved = join(dirname(path), "checks/O1-2026-12-23.txt");
  mkdirSync(dirname(saved));
  symlinkSync(victim, saved);

  expect(run()).toBe(0);

  expect(readFileSync(victim, "utf8")).toBe("mine\n");
  expect(lstatSync(saved).isFile()).toBe(true);
  expect(readFileSync(saved, "utf8")).toBe("counted\n");
  expect(readdirSync(dirname(saved))).toEqual(["O1-2026-12-23.txt"]);
});

test("a folder name with a line break cannot forge the source line of another project", () => {
  const evil = `mallory\n${SOURCE} · beta`;
  openWork(evil, "- O1 later H Trap · until 2026-12-20");
  openWork("beta", "- O1 later H Gadget · until 2026-12-20");
  run();
  tick("Trap");

  run();

  expect(dsCalls.map(call => call.root)).toEqual([join(root, evil)]);
});

import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

const TESTBOX = resolve(import.meta.dir, "../../exact_dot_bin/executable_testbox");
const DAY = 86_400_000;

let root: string;
let box: string;
let src: string;
let stub: string;
let state: string;

const DOCKER = `#!/bin/sh
stub=$(dirname "$0")/../stub
echo "$*" >> "$stub/calls"
env > "$stub/env"
[ "$1 $2" = "--context orbstack" ] || { echo "no context" >&2; exit 99; }
shift 2
case "$1 $2" in
  "info "*)
    [ ! -f "$stub/down" ] || { echo 0; echo "Cannot connect" >&2; exit 1; }
    cat "$stub/ncpu" 2>/dev/null || echo 10 ;;
  "image inspect") for last; do :; done; grep -qxF "$last" "$stub/images" 2>/dev/null && cat "$stub/id" 2>/dev/null || grep -xF "$last" "$stub/images" 2>/dev/null ;;
  "image ls") cat "$stub/images" 2>/dev/null; exit 0 ;;
  "buildx build")
    cat > "$stub/dockerfile"
    [ ! -f "$stub/build.sleep" ] || exec sleep "$(cat "$stub/build.sleep")"
    [ ! -f "$stub/build.fail" ] || { echo "no such package" >&2; exit 1; }
    while [ $# -gt 0 ]; do [ "$1" != "--tag" ] || echo "$2" >> "$stub/images"; shift; done ;;
  "ps "*) cat "$stub/left" 2>/dev/null; exit 0 ;;
  "volume inspect") [ -f "$stub/volume" ] || { echo "Error response from daemon: get x: no such volume" >&2; exit 1; }; cat "$stub/volume" ;;
  "volume create") echo "$4" | cut -d= -f2 > "$stub/volume" ;;
  "volume rm") rm -f "$stub/volume" ;;
  "run "*)
    n=$(ls "$stub" | grep -c '^run\\.[0-9]')
    for arg; do printf '%s\\n' "$arg"; done > "$stub/run.$n"
    from=$(printf '%s\\n' "$@" | sed -n 's/^type=bind,src=\\(.*\\),dst=.*/\\1/p')
    (cd "$from" && find . ! -type d | sort) > "$stub/files.$n"
    [ ! -f "$stub/sleep" ] || { touch "$stub/started"; exec sleep "$(cat "$stub/sleep")"; }
    [ ! -f "$stub/run.out" ] || cat "$stub/run.out"
    [ ! -f "$stub/run.err" ] || cat "$stub/run.err" >&2
    [ ! -f "$stub/run.exit" ] || exit "$(cat "$stub/run.exit")" ;;
esac
`;

const write = (path: string, text: string) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};
const put = (name: string, text = "") => write(join(stub, name), text);
const config = (value: unknown) => write(join(box, "box.json"), JSON.stringify(value));
const env = () => ({ PATH: `${root}/bin:${process.env.PATH ?? ""}`, HOME: root, ONLY_ON_THE_MAC: "yes" });
const spawn = (args: string[], cwd = src) => Bun.spawn([process.execPath, TESTBOX, ...args], { cwd, env: env(), stdout: "pipe", stderr: "pipe" });
const run = async (args: string[], cwd = src) => {
  const proc = spawn(args, cwd);
  const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  return { code, out, err };
};
const go = (...args: string[]) => run(["--box", box, ...args]);
const tool = (path: string, script: string) => {
  write(path, `#!/bin/sh\n${script}\n`);
  chmodSync(path, 0o755);
};
const text = (name: string) => (existsSync(join(stub, name)) ? readFileSync(join(stub, name), "utf8") : "");
const calls = (word: string) =>
  text("calls")
    .split("\n")
    .filter(line => line.startsWith(`--context orbstack ${word}`));
const runs = () =>
  readdirSync(stub)
    .filter(name => /^run\.\d/.test(name))
    .sort()
    .map(name => text(name).trim().split("\n"));
const files = (n = 0) => text(`files.${n}`).trim().split("\n");
const after = (argv: string[], flag: string) => argv[argv.indexOf(flag) + 1];
const git = (...args: string[]) => Bun.spawnSync(["git", ...args], { cwd: src, env: env() });
const timed = async (speed: number) => {
  const preload = join(root, "clock.ts");
  write(preload, `import { appendFileSync } from "node:fs";
const real = globalThis.setTimeout;
globalThis.setTimeout = ((done: () => void, ms: number) => { appendFileSync("${stub}/deadline", ms + "\\n"); return real(done, ms / ${speed}); }) as typeof setTimeout;
`);
  const proc = Bun.spawn([process.execPath, "--preload", preload, TESTBOX, "--box", box, "--fresh", "true"], { cwd: src, env: env(), stdout: "ignore", stderr: "pipe" });
  const err = await new Response(proc.stderr).text();
  return { code: await proc.exited, err };
};
const until = async (ready: () => boolean) => {
  for (let i = 0; i < 200 && !ready(); i++) await Bun.sleep(20);
  expect(ready()).toBe(true);
};

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "testbox-")));
  box = join(root, "box");
  src = join(root, "src");
  stub = join(root, "stub");
  state = join(root, ".local/state/testbox");
  mkdirSync(stub);
  write(join(root, "bin/docker"), DOCKER);
  chmodSync(join(root, "bin/docker"), 0o755);
  write(join(box, "Dockerfile"), "FROM scratch\n");
  config({ name: "demo" });
  write(join(src, "a.txt"), "a");
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

test("--help prints the usage and runs nothing", async () => {
  const { code, out } = await go("--help");
  expect(code).toBe(0);
  expect(out).toStartWith("usage: testbox ");
  expect(text("calls")).toBe("");
});

test("a bad argument exits 2 and runs nothing", async () => {
  for (const args of [[], ["--nope", "true"], ["--box"], ["--"]]) {
    const { code, err } = await run(args);
    expect(code).toBe(2);
    expect(err).toStartWith("testbox: error: ");
  }
  expect(text("calls")).toBe("");
});

test("the options end at the command, so its own flags reach it", async () => {
  await go("echo", "--fresh", "--box", "x y");
  expect(runs()[0]?.slice(-4)).toEqual(["echo", "--fresh", "--box", "x y"]);
  await go("--", "--odd");
  expect(runs()[1]?.at(-1)).toBe("--odd");
});

test("a wrong or unknown box field is an error that names it", async () => {
  const bad: [string, unknown][] = [
    ["name", {}],
    ["name", { name: "Bad/Name" }],
    ["network", { name: "demo", network: "yes" }],
    ["setup", { name: "demo", setup: 1 }],
    ["setupFiles", { name: "demo", setup: "x", setupFiles: "a" }],
    ["setupFiles", { name: "demo", setup: "x", setupFiles: ["../a"] }],
    ["setupFiles", { name: "demo", setupFiles: ["a"] }],
    ["versions", { name: "demo", versions: [] }],
    ["versions.V", { name: "demo", versions: { V: ["date"] } }],
    ["versions.V", { name: "demo", versions: { V: "date -u" } }],
    ["versions.V", { name: "demo", versions: { V: "./date" } }],
    ["versions.V", { name: "demo", versions: { V: "/bin/date" } }],
    ["versions.V", { name: "demo", versions: { V: "date\n" } }],
    ["versions.V", { name: "demo", versions: { V: "-x" } }],
    ["versions.V W", { name: "demo", versions: { "V W": "date" } }],
    ["minutes", { name: "demo", minutes: 0 }],
    ["minutes", { name: "demo", minutes: 121 }],
    ["minutes", { name: "demo", minutes: 1.5 }],
    ["minutes", { name: "demo", minutes: "5" }],
    ["buildArgs", { name: "demo", buildArgs: { V: ["date"] } }],
    ["cpus", { name: "demo", cpus: 8 }],
  ];
  for (const [field, value] of bad) {
    config(value);
    const { code, err } = await go("true");
    expect(code).toBe(2);
    expect(err).toContain(`box.json: ${field}: `);
  }
  expect(text("calls")).toBe("");
});

test("a missing box exits 2, and the default box is in the scratch folder", async () => {
  const { code, err } = await run(["true"]);
  expect(code).toBe(2);
  expect(err).toContain(join(root, ".scratchpad/testbox"));
});

test("the container has fixed limits, no network, a read-only source and no Mac variable", async () => {
  await go("bun", "test");
  const argv = runs()[0] ?? [];
  expect(after(argv, "--cpus")).toBe("4");
  expect(after(argv, "--memory")).toBe("8g");
  expect(after(argv, "--memory-swap")).toBe("8g");
  expect(Number(after(argv, "--pids-limit"))).toBeGreaterThan(0);
  expect(after(argv, "--network")).toBe("none");
  expect(after(argv, "--label")).toBe("testbox");
  expect(argv.filter(arg => arg === "--env")).toHaveLength(1);
  expect(after(argv, "--env")).toBe("CI=1");
  const mounts = argv.filter((_, i) => argv[i - 1] === "--mount");
  expect(mounts).toHaveLength(1);
  expect(mounts[0]).toStartWith(`type=bind,src=${state}/stage/`);
  expect(mounts[0]).toEndWith(",dst=/src,readonly");
  expect(argv.slice(-2)).toEqual(["bun", "test"]);
  expect(text("env")).not.toContain("ONLY_ON_THE_MAC");
  expect(calls("")).toHaveLength(text("calls").trim().split("\n").length);
  expect(readdirSync(join(state, "stage"))).toEqual([]);
});

test.each([
  ["1", "1"], ["2", "2"], ["4", "4"], ["10", "4"],
  ["", "4"], ["0", "4"], ["-2", "4"], ["2.5", "4"], ["many", "4"],
])("a VM that reports %p CPUs gives the run and the setup %s", async (reported, cpus) => {
  put("ncpu", `${reported}\n`);
  config({ name: "demo", setup: "npm ci" });
  expect((await go("true")).code).toBe(0);
  expect(runs().map(argv => after(argv, "--cpus"))).toEqual([cpus, cpus]);
});

test("a change of the CPUs of the VM keeps the saved pass", async () => {
  await go("true");
  put("ncpu", "2\n");
  expect((await go("true")).err).toContain("no change since that pass");
  expect(runs()).toHaveLength(1);
});

test("network true opens the network of the command, and each run says so", async () => {
  expect((await go("true")).err).not.toContain("network");
  config({ name: "demo", network: true });
  for (let i = 1; i < 3; i++) {
    const { err } = await go("--fresh", "true");
    expect(after(runs()[i] ?? [], "--network")).toBe("bridge");
    expect(err).toContain("testbox: network on (box.json)\n");
  }
});

const LEFT_OUT = [
  ".env", ".env.local", ".env.template", ".envrc", "prod.env", "sample.env", ".dev.vars", ".npmrc", ".netrc", ".git-credentials", ".pypirc",
  "credentials", "credentials.json", ".credentials.json", "main.tfstate", "main.tfstate.backup", "prod.tfvars",
  "a.pem", "a.key", "a.pkcs8", "a.p12", "age-identity.txt",
  "id_rsa", "id_rsa_work", "id_dsa_work", "id_ecdsa_work", "id_ed25519_work",
  ".kube/config", ".docker/config.json", ".ssh/known_hosts", ".aws/config",
];
const LET_IN = [
  ".env.example", ".env.sample", "environment.ts", "credentials.ts", "keys.ts",
  "id_rsa.pub", "id_ed25519_work.pub", "ca.pem", "cacert.pem", "cert.pem", "chain.pem", "fullchain.pem",
];

test.each(LEFT_OUT)("%s stays out of the container", async path => {
  write(join(src, "deep", path), "x");
  const { err } = await go("true");
  expect(files()).toEqual(["./a.txt"]);
  expect(err).toContain("testbox: left out: deep/");
});

test.each(LET_IN)("%s goes in", async path => {
  write(join(src, path), "x");
  const { err } = await go("true");
  expect(files().sort()).toEqual(["./a.txt", `./${path}`].sort());
  expect(err).not.toContain("left out");
});

test("a file monitor that the project sets does not run", async () => {
  git("init", "-q");
  git("add", "a.txt");
  tool(join(root, "monitor"), `touch ${root}/ran`);
  git("config", "core.fsmonitor", join(root, "monitor"));
  git("ls-files", "--others");
  expect(existsSync(join(root, "ran"))).toBe(true);
  rmSync(join(root, "ran"));
  expect((await go("true")).code).toBe(0);
  expect(existsSync(join(root, "ran"))).toBe(false);
});

test("a missing object starts no fetch program that the project sets", async () => {
  git("init", "-q");
  write(join(src, ".gitignore"), "out\n");
  write(join(src, "untracked.txt"), "x");
  git("add", ".gitignore", "a.txt");
  git("update-index", "--skip-worktree", ".gitignore");
  const blob = git("rev-parse", ":.gitignore").stdout.toString().trim();
  rmSync(join(src, ".gitignore"));
  rmSync(join(src, ".git/objects", blob.slice(0, 2), blob.slice(2)));
  tool(join(root, "fetcher"), `touch ${root}/ran; exit 1`);
  git("config", "core.repositoryFormatVersion", "1");
  git("config", "extensions.partialClone", "origin");
  git("config", "remote.origin.url", root);
  git("config", "remote.origin.promisor", "true");
  git("config", "remote.origin.uploadpack", join(root, "fetcher"));
  git("ls-files", "--others", "--exclude-standard");
  expect(existsSync(join(root, "ran"))).toBe(true);
  rmSync(join(root, "ran"));
  await go("true");
  expect(existsSync(join(root, "ran"))).toBe(false);
});

test("a file below a folder that became a link out of the source stays out", async () => {
  git("init", "-q");
  write(join(src, "dir/file"), "in");
  git("add", ".");
  rmSync(join(src, "dir"), { recursive: true });
  write(join(root, "outside/file"), "out");
  symlinkSync(join(root, "outside"), join(src, "dir"));
  const { code } = await go("true");
  expect(code).toBe(0);
  expect(files()).toEqual(["./a.txt", "./dir"]);
  expect(readFileSync(join(root, "outside/file"), "utf8")).toBe("out");
  write(join(root, "outside/file"), "not part of the source, so the pass holds");
  await go("true");
  expect(runs()).toHaveLength(1);
});

test("an uncaught error leaves no copy of the source", async () => {
  write(join(src, "b.txt"), "x");
  chmodSync(join(src, "b.txt"), 0o000);
  const { code } = await go("true");
  expect(code).not.toBe(0);
  expect(readdirSync(join(state, "stage"))).toEqual([]);
  expect(runs()).toHaveLength(0);
});

test("a run past its deadline exits 124, removes the container and saves nothing", async () => {
  expect((await timed(60)).code).toBe(0);
  expect(text("deadline").trim().split("\n").at(-1)).toBe("1800000");
  config({ name: "demo", minutes: 1 });
  expect((await timed(60)).code).toBe(0);
  expect(readdirSync(join(state, "passes"))).toHaveLength(2);
  put("sleep", "30");
  const { code, err } = await timed(60);
  expect(code).toBe(124);
  expect(err.trim().split("\n")).toEqual(["testbox: error: no end after 1 minute; the container is removed"]);
  expect(calls("rm ").at(-1)).toContain(after(runs().at(-1) ?? [], "--name") ?? "no name");
  expect(readdirSync(join(state, "passes"))).toHaveLength(1);
});

test("an image build past 10 minutes exits 124, names the build and frees the lock", async () => {
  put("build.sleep", "30");
  const { code, err } = await timed(600);
  expect(code).toBe(124);
  expect(text("deadline")).toBe("600000\n");
  expect(err.trim().split("\n").at(-1)).toBe("testbox: error: no end after 10 minutes; the image build is stopped");
  expect(runs()).toHaveLength(0);
  rmSync(join(stub, "build.sleep"));
  const next = await go("true");
  expect(next.code).toBe(0);
  expect(next.err).not.toContain("waiting");
});

test("the time limit of the build ends with the build", async () => {
  put("sleep", "2");
  expect((await timed(600)).code).toBe(0);
  expect(text("deadline")).toBe("600000\n1800000\n");
});

test("a sample.env goes in only when git tracks it", async () => {
  git("init", "-q");
  for (const path of ["sample.env", "deep/sample.env", ".ssh/sample.env", "new/sample.env"]) write(join(src, path), "x");
  git("add", "-f", "a.txt", "sample.env", "deep/sample.env", ".ssh/sample.env");
  for (const [n, all] of [[], ["--all"]].entries()) {
    const { err } = await go("--fresh", ...all, "true");
    expect(files(n)).toEqual(["./a.txt", "./deep/sample.env", "./sample.env"]);
    expect(err).toContain("new/sample.env");
  }
});

test("in git, only the listed files go in, and never an env file, a key or the scratchpad", async () => {
  git("init", "-q");
  write(join(src, ".gitignore"), "ignored.txt\n");
  for (const path of ["ignored.txt", "deep/b.txt", ".env", "deep/.env.local", ".envrc", "deep/.ENV", ".scratchpad/n.md", "server.pem", ".npmrc", "gone.txt"]) write(join(src, path), "x");
  symlinkSync("a.txt", join(src, "link"));
  git("add", "-f", ".env", "a.txt", "gone.txt");
  rmSync(join(src, "gone.txt"));
  const { code, err } = await go("true");
  expect(code).toBe(0);
  expect(files()).toEqual(["./.gitignore", "./a.txt", "./deep/b.txt", "./link"]);
  expect(err).toContain("left out: ");
  expect(err).toContain(".envrc");
});

test("outside git, or with --all, the whole folder goes in with the same names left out", async () => {
  for (const path of ["deep/b.txt", ".env", "deep/.git/config"]) write(join(src, path), "x");
  await go("true");
  expect(files()).toEqual(["./a.txt", "./deep/b.txt"]);
  rmSync(join(src, "deep"), { recursive: true });
  git("init", "-q");
  write(join(src, ".gitignore"), "out\n");
  write(join(src, "out/c.txt"), "x");
  const { code } = await go("--src", join(src, "out"), "--all", "true");
  expect(code).toBe(0);
  expect(files(1)).toEqual(["./c.txt"]);
  expect((await go("--src", join(src, "out"), "true")).code).toBe(2);
});

test("the home folder, or a folder above it, is refused", async () => {
  for (const dir of [root, dirname(root)]) {
    const { code, err } = await go("--src", dir, "--all", "true");
    expect(code).toBe(2);
    expect(err).toContain("home folder");
  }
  expect(text("calls")).toBe("");
});

test("the image is built when its tag is missing, and older tags of the box go", async () => {
  config({ name: "demo", versions: { V: "vtool" } });
  tool(join(root, "bin/vtool"), "echo 1.2.3");
  await go("true");
  expect(calls("buildx build")[0]).toContain("--build-arg V=1.2.3");
  expect(text("dockerfile")).toBe("FROM scratch\n");
  await go("--fresh", "true");
  expect(calls("buildx build")).toHaveLength(1);
  const old = text("images").trim();
  tool(join(root, "bin/vtool"), "echo 1.2.4");
  await go("true");
  expect(calls("buildx build")).toHaveLength(2);
  expect(calls("image rm")).toEqual([`--context orbstack image rm ${old}`]);
});

test("a version tool that is missing, fails or prints nothing is an error", async () => {
  tool(join(root, "bin/quiet"), "exit 0");
  tool(join(root, "bin/broken"), "echo 1; exit 1");
  for (const name of ["quiet", "broken", "no-such-command"]) {
    config({ name: "demo", versions: { V: name } });
    const { code, err } = await go("true");
    expect(code).toBe(2);
    expect(err).toContain("versions.V");
  }
});

test("a version tool gets only --version and a clean environment, and never comes from the source folder", async () => {
  config({ name: "demo", versions: { V: "demo-tool" } });
  tool(join(src, "demo-tool"), `touch ${root}/ran; echo 6.6.6`);
  tool(join(src, "sub/demo-tool"), `touch ${root}/ran; echo 6.6.6`);
  let path = `.::${src}:${src}/sub:${env().PATH}`;
  const start = () => Bun.spawn([process.execPath, TESTBOX, "--box", box, "true"], { cwd: src, env: { ...env(), PATH: path }, stdout: "ignore", stderr: "ignore" }).exited;
  expect(await start()).toBe(2);
  symlinkSync(join(src, "sub/demo-tool"), join(root, "bin/hop"));
  symlinkSync(join(root, "bin/hop"), join(root, "bin/demo-tool"));
  expect(await start()).toBe(2);
  tool(join(root, "later/demo-tool"), `echo "$PWD|$(ls -A | wc -l | tr -d ' ')|$*|$ONLY_ON_THE_MAC"`);
  path += `:${root}/later`;
  expect(await start()).toBe(0);
  const [, cwd = "", rest = ""] = /--build-arg V=([^|]*)\|(\S*) /.exec(calls("buildx build")[0] ?? "") ?? [];
  expect(cwd).toStartWith(`${state}/stage/`);
  expect(rest).toBe("0|--version|");
  expect(existsSync(join(root, "ran"))).toBe(false);
});

test("a version tool does not run when its interpreter comes from the source", async () => {
  config({ name: "demo", versions: { V: "demo-tool" } });
  tool(join(src, "node"),`touch ${root}/ran; echo 6.6.6`);
  symlinkSync(join(src, "node"), join(root, "bin/hop-node"));
  tool(join(root, "bin/chain"), "echo 1");
  writeFileSync(join(root, "bin/chain"), `#!${src}/node\n`);
  const lines = [
    "/usr/bin/env hop-node", "/usr/bin/env -S hop-node --flag", "/usr/bin/env -i hop-node", "/usr/bin/env A=b hop-node", "/usr/bin/env chain",
    "/usr/bin/env", "/usr/bin/env no-such-command", ` ${root}/bin/hop-node`, `${src}/node`, `${root}/bin/chain`, "sh", "", `/bin/sh ${"x".repeat(2000)}`,
    "/usr/bin/env -S env hop-node", "/usr/bin/env -S env -Shop-node", "/usr/bin/env -S nice hop-node", "/usr/bin/env nice hop-node", "/usr/bin/nice hop-node",
    "/usr/bin/nice -n 5 hop-node", "/usr/bin/time hop-node", "/usr/bin/env -S sh -c hop-node", "/bin/sh -c hop-node",
  ];
  for (const line of lines) {
    tool(join(root, "bin/demo-tool"), "");
    writeFileSync(join(root, "bin/demo-tool"), `#!${line}\necho 1.2.3\n`);
    const { code, err } = await go("true");
    expect([line, code, err]).toEqual([line, 2, `testbox: error: versions.V: no demo-tool on PATH outside ${src}\n`]);
  }
  expect(existsSync(join(root, "ran"))).toBe(false);
});

test("a version tool runs when its interpreter is outside the source", async () => {
  config({ name: "demo", versions: { V: "demo-tool" } });
  tool(join(root, "bin/demo-tool"), "");
  for (const line of ["/bin/sh", " /bin/sh -e", "/usr/bin/env sh", "/usr/bin/env -S sh -e"]) {
    writeFileSync(join(root, "bin/demo-tool"),`#!${line}\necho 1.2.3\n`);
    expect([line, (await go("true")).code]).toEqual([line, 0]);
  }
  expect(calls("buildx build")[0]).toContain("--build-arg V=1.2.3");
});

test("with a subfolder as the source, a version tool elsewhere in the repo does not run", async () => {
  config({ name: "demo", versions: { V: "demo-tool" } });
  git("init", "-q");
  git("config", "core.worktree", join(root, "elsewhere"));
  write(join(src, "app/a.txt"), "a");
  tool(join(src, "tools/demo-tool"), `touch ${root}/ran; echo 6.6.6`);
  symlinkSync(join(src, "tools/demo-tool"), join(root, "bin/demo-tool"));
  const { code, err } = await go("--src", join(src, "app"), "--all", "true");
  expect(code).toBe(2);
  expect(err).toContain(`versions.V: no demo-tool on PATH outside ${src}`);
  expect(existsSync(join(root, "ran"))).toBe(false);
});

test("with a linked worktree as the source, a version tool in the main checkout does not run", async () => {
  config({ name: "demo", versions: { V: "demo-tool" } });
  tool(join(root, "main/tools/demo-tool"), `touch ${root}/ran; echo 6.6.6`);
  symlinkSync(join(root, "main/tools/demo-tool"), join(root, "bin/demo-tool"));
  mkdirSync(join(root, "main/.git/worktrees/src"), { recursive: true });
  for (const line of [`gitdir: ${root}/main/.git/worktrees/src\n`, "gitdir: ../main/.git/worktrees/src\n"]) {
    write(join(src, ".git"), line);
    const { code, err } = await go("--all", "true");
    expect([line, code]).toEqual([line, 2]);
    expect(err).toContain("versions.V: no demo-tool on PATH outside ");
  }
  expect(existsSync(join(root, "ran"))).toBe(false);
  for (const line of ["", "gitdir: /no-such-folder/.git/worktrees/src\n"]) {
    write(join(src, ".git"), line);
    expect([line, (await go("--all", "true")).code]).toEqual([line, 0]);
  }
});

test("a changed image ID or a changed testbox script runs again", async () => {
  await go("true");
  await go("true");
  expect(runs()).toHaveLength(1);
  put("id", "sha256:other\n");
  await go("true");
  expect(runs()).toHaveLength(2);
  const copy = join(root, "bin/testbox");
  writeFileSync(copy, `${readFileSync(TESTBOX, "utf8")}\n`);
  await Bun.spawn([process.execPath, copy, "--box", box, "true"], { cwd: src, env: env(), stdout: "ignore", stderr: "ignore" }).exited;
  expect(runs()).toHaveLength(3);
});

test("a failed build exits 4 with its output and starts no container", async () => {
  put("build.fail");
  const { code, err } = await go("true");
  expect(code).toBe(4);
  expect(err).toContain("no such package");
  expect(err.trim().split("\n").at(-1)).toStartWith("testbox: error: ");
  expect(runs()).toHaveLength(0);
});

test("the output and the exit code of the command go through, and a failure is not saved", async () => {
  put("run.out", "one\ntwo\n");
  put("run.err", "warn\n");
  put("run.exit", "7");
  const first = await go("true");
  expect(first.code).toBe(7);
  expect(first.out).toBe("one\ntwo\n");
  expect(first.err).toContain("warn\n");
  expect((await go("true")).code).toBe(7);
  expect(runs()).toHaveLength(2);
});

test("a pass is reused with its summary until the source, the command or the box changes", async () => {
  put("run.out", Array.from({ length: 30 }, (_, n) => `line ${n + 1}\n`).join(""));
  await go("true");
  const again = await go("true");
  expect(again.code).toBe(0);
  expect(again.out.trim().split("\n")).toEqual(Array.from({ length: 20 }, (_, n) => `line ${n + 11}`));
  expect(again.err).toMatch(/^testbox: passed \d{4}-\d\d-\d\d \d\d:\d\d; no change since that pass$/m);
  expect(runs()).toHaveLength(1);
  await go("true", "x");
  expect(runs()).toHaveLength(2);
  write(join(src, "a.txt"), "b");
  await go("true");
  expect(runs()).toHaveLength(3);
  chmodSync(join(src, "a.txt"), 0o755);
  await go("true");
  expect(runs()).toHaveLength(4);
  write(join(box, "Dockerfile"), "FROM busybox\n");
  await go("true");
  expect(runs()).toHaveLength(5);
});

test("--fresh always runs, and its failure drops the saved pass", async () => {
  await go("true");
  await go("--fresh", "true");
  expect(runs()).toHaveLength(2);
  put("run.exit", "1");
  expect((await go("--fresh", "true")).code).toBe(1);
  expect((await go("true")).code).toBe(1);
  expect(runs()).toHaveLength(4);
});

test("a pass older than 7 days is dropped", async () => {
  await go("true");
  const [name = ""] = readdirSync(join(state, "passes"));
  const path = join(state, "passes", name);
  const pass = JSON.parse(readFileSync(path, "utf8"));
  writeFileSync(path, JSON.stringify({ ...pass, at: Date.now() - 8 * DAY }));
  write(join(state, "passes/broken.json"), "{");
  await go("true");
  expect(runs()).toHaveLength(2);
  expect(readdirSync(join(state, "passes"))).toEqual([name]);
});

test("a stopped OrbStack exits 3 with the next action", async () => {
  await go("true");
  put("down");
  const { code, err } = await go("true");
  expect(code).toBe(3);
  expect(err.trim().split("\n")).toHaveLength(1);
  expect(err).toContain("orb start");
  expect(runs()).toHaveLength(1);
});

test("setup runs once with network on, sees only its files, and runs again when they change", async () => {
  config({ name: "demo", setup: "npm ci", setupFiles: ["lock.json"] });
  write(join(src, "lock.json"), "1");
  await go("true");
  const [setup = [], command = []] = runs();
  expect(after(setup, "--network")).toBe("bridge");
  expect(after(setup, "--memory")).toBe("8g");
  expect(setup.at(-1)).toBe("npm ci");
  expect(files(0)).toEqual(["./lock.json"]);
  expect(setup).toContain("type=volume,src=testbox-demo,dst=/work");
  expect(after(command, "--network")).toBe("none");
  expect(command).toContain("type=volume,src=testbox-demo,dst=/deps,readonly");
  write(join(src, "a.txt"), "b");
  await go("true");
  expect(runs()).toHaveLength(3);
  write(join(src, "lock.json"), "2");
  await go("true");
  expect(runs()).toHaveLength(5);
});

test("a failed setup exits 4, does not run the command and is not kept", async () => {
  config({ name: "demo", setup: "npm ci" });
  put("run.exit", "1");
  expect((await go("true")).code).toBe(4);
  expect(runs()).toHaveLength(1);
  rmSync(join(stub, "run.exit"));
  expect((await go("true")).code).toBe(0);
  expect(runs()).toHaveLength(3);
});

test("a volume of the box's name that testbox did not make is left alone", async () => {
  config({ name: "demo", setup: "npm ci" });
  put("volume", "\n");
  const { code, err } = await go("true");
  expect(code).toBe(4);
  expect(err.trim().split("\n").at(-1)).toStartWith("testbox: error: the volume testbox-demo ");
  expect(calls("volume rm")).toEqual([]);
  expect(calls("volume create")).toEqual([]);
  expect(runs()).toHaveLength(0);
});

test("a setup file that is not in the source, or is a link out of it, is an error", async () => {
  config({ name: "demo", setup: "npm ci", setupFiles: ["lock.json"] });
  const missing = await go("true");
  expect(missing.code).toBe(2);
  expect(missing.err).toContain("lock.json");
  write(join(root, "private"), "x");
  symlinkSync(join(root, "private"), join(src, "lock.json"));
  expect((await go("true")).code).toBe(2);
  expect(runs()).toHaveLength(0);
});

test("a second run waits, says who holds the box, and removes what a killed run left", async () => {
  put("sleep", "30");
  const first = spawn(["--box", box, "true"]);
  await until(() => existsSync(join(stub, "started")));
  const second = spawn(["--box", box, "--fresh", "false"]);
  const reader = second.stderr.getReader();
  const line = new TextDecoder().decode((await reader.read()).value);
  expect(line).toStartWith(`testbox: waiting: the box is in use by demo (pid ${first.pid}, ${src}, since `);
  expect(runs()).toHaveLength(1);
  rmSync(join(stub, "sleep"));
  put("left", "abc123\n");
  first.kill("SIGKILL");
  expect(await second.exited).toBe(0);
  expect(runs()).toHaveLength(2);
  expect(calls("rm ").at(-1)).toBe("--context orbstack rm --force --volumes abc123");
  expect(calls("ps ").at(-1)).toContain("--filter label=testbox");
});

test("SIGTERM and SIGINT stop the container and save nothing", async () => {
  put("sleep", "30");
  for (const [signal, code] of [["SIGTERM", 143], ["SIGINT", 130]] as const) {
    rmSync(join(stub, "started"), { force: true });
    const proc = spawn(["--box", box, "true"]);
    await until(() => existsSync(join(stub, "started")));
    proc.kill(signal);
    expect(await proc.exited).toBe(code);
    expect(calls("rm ").at(-1)).toContain(after(runs().at(-1) ?? [], "--name") ?? "no name");
  }
  expect(readdirSync(join(state, "passes"))).toEqual([]);
  expect(readdirSync(join(state, "stage"))).toEqual([]);
});

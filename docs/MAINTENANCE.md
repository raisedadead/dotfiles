# Maintenance checks

This page lists the checks to run after a change to the Claude Code rig or the shared configuration.

Diagnose only. Do not apply, repair, update or commit during a check. Report each failure in one line. Use disposable fixtures for a check that writes files or sends keys.

## Choose checks for your change

`maint-check [<base>]` reads this table: it matches each path changed since `<base>` against the `Paths` globs, runs the checks that a script can judge, and prints the others as `BY HAND`.

| Change                                                                                                           | Paths                                                                                                                                                                                                                               | Checks                                                                  |
| ---------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Documentation                                                                                                    | `docs/**` `*.md` `.mdformat.toml` `symlink_dot_prettierignore`                                                                                                                                                                      | Local links, code blocks, preserved constraints, and `git diff --check` |
| Shared deployment or Git hooks                                                                                   | `.githooks/**` `.chezmoi.toml.tmpl` `.chezmoiremove` `.gitmodules` `.gitignore` `.gitleaks*` `run_*` `**/encrypted_*` `private_dot_*` `private_dot_*/**` `dot_claude/.git*` `dot_claude/.githooks/**` `dot_1password/**`            | S1 to S3; M15 and M16                                                   |
| Claude rig mod or hook rules                                                                                     | `dot_claude/mods/**` `dot_claude/hooks/**` `dot_config/testbox/**`                                                                                                                                                                  | M1, M4, S1, S2                                                          |
| Claude rig text: kernel, rules, skills, styles                                                                   | `dot_claude/*.md` `dot_claude/{rules,shared,skills,output-styles,agents,themes,fixtures}/**` `dot_claude/keybindings.json` `dot_agents/**`                                                                                          | M1, S1, S2                                                              |
| Claude validator or formatter registry                                                                           | `dot_claude/mods/rig/src/{validators,formatters}.*`                                                                                                                                                                                 | M4                                                                      |
| Claude plugin or MCP server                                                                                      | `dot_claude/.settings.managed.json` `dot_claude/modify_settings.json` `modify_private_dot_claude.json` `tests/modify-claude-json/**`                                                                                                | M1 to M3, then `bun test ./tests/modify-claude-json`                    |
| Doctor or bootstrap                                                                                              | `exact_dot_bin/executable_chezmoi-claude-*` `exact_dot_bin/executable_claude-flag-audit.sh` `tests/doctor/**`                                                                                                                       | M1, then `bun test ./tests/doctor`                                      |
| Oh My Pi private source                                                                                          | `dot_omp` `dot_omp/**`                                                                                                                                                                                                              | S2, O1 and O2 as applicable                                             |
| Oh My Pi preferences merge and deployment                                                                        | `.chezmoiignore` `dot_omp` `dot_omp/private_agent/{.config.managed.yml,modify_private_config.yml}` `dot_omp/test/config.test.ts`                                                                                                    | O3                                                                      |
| Oh My Pi delivery policy and supervisor guard                                                                    | `dot_omp` `dot_omp/private_agent/private_RULES.md` `dot_omp/private_agent/private_supervisor.md` `dot_omp/private_agent/private_extensions/{private_supervisor,private_todo-reminder}.ts` `dot_omp/test/guard.test.ts`              | O2, O4                                                                  |
| Oh My Pi Rex integration                                                                                         | `dot_omp` `dot_omp/private_agent/private_extensions/private_rex/**` `dot_omp/test/rex-*.test.ts` `dot_config/exact_zsh/rex.zsh`                                                                                                     | O5                                                                      |
| Pi config                                                                                                        | `dot_pi` `dot_pi/**`                                                                                                                                                                                                                | S2                                                                      |
| Shell, terminal, editor, or desktop                                                                              | `dot_zshenv` `dot_bash*` `dot_nanorc` `dot_gitconfig` `empty_dot_hushlogin` `dot_config/**` `Library/**` `tests/switcher/**`                                                                                                        | T1 to T13 that apply                                                    |
| Rex config, helpers, or app settings                                                                             | `dot_config/rex/**` `tests/rex/**` `run_*rex*`                                                                                                                                                                                      | R1                                                                      |
| Rig metrics `rig-metrics`                                                                                        | `exact_dot_bin/executable_rig-metrics` `tests/rig-metrics/**`                                                                                                                                                                       | G1                                                                      |
| Job scripts `ci-wait`, `rig-worktree`, `rig-verify`, `testbox`, `maint-check`, `chezmoi-preview`, `scratch-path` | `exact_dot_bin/executable_{ci-wait,rig-worktree,rig-verify,testbox,maint-check,chezmoi-preview,scratch-path}` `tests/{ci-wait,rig-worktree,rig-verify,testbox,maint-check,chezmoi-preview,scratch-path}/**` `dot_config/testbox/**` | G2                                                                      |
| Another `~/.bin` script                                                                                          | `exact_dot_bin/**` `tests/**`                                                                                                                                                                                                       | S1, and the script's own tests                                          |
| Pane watch skill `cmd-watch-pane`                                                                                | `dot_claude/skills/cmd-watch-pane/**` `tests/monitor-pane/**`                                                                                                                                                                       | `bun test ./tests/monitor-pane`, then R1                                |
| `install.sh`, `.chezmoiignore`, or an external                                                                   | `install.sh` `.chezmoiignore` `.chezmoiexternal.toml.tmpl`                                                                                                                                                                          | X1                                                                      |

## Shared deployment

### S1: Source and target drift

```sh
chezmoi status
```

Run `chezmoi-preview <target>` for each named path. It skips the diff of a private path.

Expected: An empty status.

### S2: Private submodules

```sh
git submodule status
```

Expected: No leading `+` or `-`. `core.hooksPath` of each submodule is `.githooks`. `push.recurseSubmodules` is `on-demand`, `submodule.recurse` is `false`, `status.submoduleSummary` is `true`, and the update setting of each managed submodule is `merge`.

### S3: Deployment boundary

```sh
~/.bin/chezmoi-fixture-check.sh
```

Expected: Exit 0.

### O1: Oh My Pi preferences

Run after an Oh My Pi upgrade or a managed preference change. On macOS, run from the dotfiles source with the private `dot_omp` submodule initialized:

```sh
command -v omp
omp --version
omp config path
chezmoi status ~/.omp/agent/config.yml
```

Expected: `omp` resolves to the Homebrew install. The default profile settings directory is `~/.omp/agent`. There is no target drift after the intended source is applied. Do not print the live config to diagnose drift.

Compare the managed keys with the installed version's settings:

```sh
managed=$(yq -o=json '.' dot_omp/private_agent/.config.managed.yml 2>/dev/null) &&
  schema=$(omp config list --json 2>/dev/null) &&
  printf '%s\n' "$schema" | jq -Rser --argjson managed "$managed" '
    def nonempty_object: type == "object" and length > 0;
    (try fromjson catch null) as $schema
    | def unsupported($path):
        ($path | join(".")) as $key
        | if $schema | has($key) then
            if type == "object" and $schema[$key].type != "record" then $key else empty end
          elif nonempty_object then
            to_entries[] | .key as $part | .value | unsupported($path + [$part])
          else $key end;
    if ($managed | nonempty_object | not) then error("Expected a nonempty managed settings mapping")
    elif ($schema | (nonempty_object and all(.[]; type == "object" and (.type | type == "string" and length > 0))) | not)
    then error("Expected a nonempty OMP settings schema")
    else [$managed | unsupported([])]
      | if length == 0 then "OK: managed OMP keys" else error("Unsupported managed keys: " + join(", ")) end
    end
  '
```

Expected: `OK: managed OMP keys`. The check recognizes declared `record` settings as single object-valued keys. It checks the record's setting name, not its members or values. Failures do not print setting values. When changing managed settings or the merge template, preview a fresh and an existing target in a disposable destination. The fresh config contains only managed keys. The existing config retains unrelated keys, including siblings of managed keys.

Before recommending a sign-in or model picker change, run `omp config get disabledProviders` and `omp config get enabledModels` in the intended profile and project. Check that both effective settings permit the provider and model; a hidden model does not by itself indicate missing credentials.

Start `omp --no-session` in a trusted folder. Check the default model, prompt, and terminal scrollback. Oh My Pi uses Alt+L to redraw when the terminal passes it through. Rex uses Alt+L to move pane focus; that binding is not an Oh My Pi failure. Check the Advisor is off and incomplete-todo reminders are hidden in the transcript, not removed from the agent or the `/todo` panel. Check plugins and MCP only when their configuration changes. To check a local model or sign-in change with a short prompt, use no private context and obtain approval for the provider call first.

### O2: Oh My Pi supervisor and workers

After an Oh My Pi upgrade, run discovery and guard smoke checks. After a supervisor or worker change, preview only the named targets and run the affected cases. Use the installed OMP version in a disposable profile for discovery and a credential-free interactive replay for enforcement. Treat sprint, dispatch, pause and resume as separate behavioral rehearsals, not evidence that the installed guard enforces its tool limits.

- **Discovery and routing:** Check which worker definitions win in the intended project and profile. Match a spawned worker's role, resolved model and thinking level to its run record, not its label. [OMP 19.8.6](https://github.com/can1357/oh-my-pi/releases/tag/v19.8.6) caps ordinary child effort at the parent's resolved level, with exceptions for a model's minimum supported effort and operator tags with an explicit level.
- **Atuin:** Before a lookup, verify the winning MCP definition and its transport resolve to the intended trusted local Atuin in that project and profile. A familiar tool name is not evidence of a local server. If routing is uncertain, do not query private history.
- **Guard:** Confirm interactive main gets the supervisor prompt, then attempt one prohibited fixture write and check both denial and unchanged bytes. An assigned Sol worker can perform the in-scope change; independent `verify` can read the result but cannot write or execute. Check headless main separately; it does not get the interactive guard.
- **Delivery policy:** In an isolated credential-free replay, confirm the shared rules reach both main and Sol, and only main gets the supervisor prompt. Separately review sample decisions without Git or GitHub writes: one job worktree and a coherent signed commit; a verified personal, nonfork, no-CI local fast-forward with current independent PASS; fork, nonpersonal, CI or PR-required routing; unknown CI, stale review, dirty default checkout, and a consequential hook outside approval. Apply, push, and PR creation remain separate decisions. Prompt delivery does not prove those decisions are enforced.
- **Sprint and dispatch:** Seed two independent ready items and a third behind a required gate. Confirm distinct owners actually overlap, the dependent item does not start early, and a verified result updates only its own item. Check an unresolved old todo survives in the register before any list replacement; without confirmed preservation the list must remain intact.
- **Pause and resume:** Block the remaining goal on one approval. Check paused mode, no automatic goal continuation or false completion, and one operator request even if reminders recur. Resume the exact session without replay, then confirm the session identity, guard and current ownership before any dispatch. Include an unknown-effect fixture: no retry unless authorized after reconciliation.

Expected: Deployment, discovery and replay results are reported separately. A fresh-profile pass, a policy acknowledgement or a roster label does not prove enforcement in an existing session. Verify that session separately using [safe activation](README.md#supervisor-and-workers). For timed work, verify both wake and result delivery or use a manual resume.

### O3: OMP source preferences merge

Run from the parent root. This tests the merge with disposable settings, not the installed profile.

```sh
if [ ! -f dot_omp/test/config.test.ts ]; then
  echo "Unavailable: dot_omp/test/config.test.ts (private OMP source required)" >&2
  exit 1
fi
cd dot_omp && env -i PATH="$PATH" bun --no-env-file --config=/dev/null --no-install test ./test/config.test.ts
```

Expected: Exit 0.

### O4: OMP source supervisor guard

Run from the parent root. This checks guard behavior in a source harness, not enforcement by the installed OMP or an existing session.

```sh
if [ ! -f dot_omp/test/guard.test.ts ]; then
  echo "Unavailable: dot_omp/test/guard.test.ts (private OMP source required)" >&2
  exit 1
fi
cd dot_omp && env -i PATH="$PATH" bun --no-env-file --config=/dev/null --no-install test ./test/guard.test.ts
```

Expected: Exit 0.

### O5: OMP Rex integration

Run from the parent root. The tests need `HOME` to find the scratch folder.

```sh
if [ ! -f dot_omp/test/rex-workflow.test.ts ]; then
  echo "Unavailable: dot_omp/test/rex-workflow.test.ts (private OMP source required)" >&2
  exit 1
fi
cd dot_omp && env -i HOME="$HOME" PATH="$PATH" bun --no-env-file --config=/dev/null --no-install test ./test/rex-*.test.ts
```

Expected: Exit 0.

For deployment, copy the named source files, the parent `.chezmoiignore`, and the private OMP manifest (the macOS gate) into an isolated chezmoi source. Use an empty disposable home, config, state, and cache; exclude scripts. Apply the named parent directories nonrecursively, including the exact `.omp/agent/extensions/rex/` directory, before applying named files on a clean destination. Verify the seven exact leaves are byte-identical to source, mode `0600`, within that `0700` directory. Confirm extra and nested files, docs, and tests are excluded. If testing foreground handoff, verify `.config/zsh/rex.zsh` maps to the managed shell source unchanged; syntax-check it and `.zshrc`, then check the wrapper is present only with its Rex and receipt prerequisites. This does not launch a child or connect to Rex.

For runtime evidence, use a disposable OMP profile and isolated local Rex fixture: check operator-only ingress, target and cancellation boundaries, the 30-minute attended watch limit, and an actual foreground receipt through the 15-minute handoff path. Do not substitute a shell-gate check for a verified command result. Review [operator activation](README.md#rex-in-omp) separately; an isolated install or runtime replay does not prove a live session is using these files.

### X1: Linux sandbox

Commit the change first. Set `b` to the branch. For a branch in a worktree, set `w` to the worktree path.

```sh
b=main w=~/.dotfiles
docker run --rm -v ~/.dotfiles:/src:ro -v "$w/tests/sandbox:/probe:ro" \
  -e CODESPACES=true ubuntu:24.04 bash /probe/check.sh "$b"
```

Expected: `0 failed`.

## Terminal stack

Give each tmux probe a unique `-L` or `-S`. Read the parse output: tmux can exit 0 with an error in it.

### T1

```sh
ghostty +validate-config
```

Expected: No configuration error.

### T2

```sh
for f in ~/.zshenv ~/.config/zsh/.zshenv ~/.config/zsh/.zprofile ~/.config/zsh/.zshrc ~/.config/zsh/*.zsh; do zsh -n "$f" || exit; done
```

Expected: Exit 0.

### T3

```sh
whence -p node brew zsh
```

Run it in bare, interactive, login and `env -i` zsh.

Expected: fnm node and Homebrew come before the system copies.

### T4

```sh
zsh -ic 'print -l $fpath'
```

Expected: No duplicate in fpath. Ctrl+R is Atuin, Ctrl+T is the file widget, Ctrl+G is Atuin threads, Ctrl+F is mdr.

### T5

In a new shell, type `chezmoi re-add ~/.config/zsh/<Tab>`. Press Ctrl+T in a temporary Git fixture with hidden, ignored and binary entries. Press `<C-g>`.

Expected: The picker lists dotfiles. The default view respects ignores. `<C-g>` shows ignored paths.

### T6

```sh
git -C "$ZPLUGDIR/<repo-name>" rev-parse HEAD
```

Expected: The result matches the `plugins.lock` revision.

### T7

```sh
shellcheck <changed tmux Bash scripts>
```

Expected: No new diagnostic.

### T8

```sh
tmux list-clients -F '#{client_termname}: #{client_termfeatures}'; tmux show -g extended-keys
```

Expected: Client features agree with [ARCHI.md](ARCHI.md#terminal-stack).

### T9

Press `C-Space` then `h/j/k/l` across panes. Press Ctrl+Shift+W/E/A/S in shell and editor.

Expected: The correct consumer gets each key. Shell Ctrl+Shift+W deletes to line start.

### T10

After a change to the switcher, run:

```sh
cd ~/.dotfiles && bun test ./tests/switcher
```

Expected: All tests pass.

### T11

```sh
nvim --headless '+checkhealth' +qa
```

Expected: No failure in an enabled editor integration. Health can report missing tools for disabled Snacks modules and unused providers. Each `nvim-pack-lock.json` revision matches the corresponding installed package.

### T12

Save Markdown with two trailing spaces and Lua with trailing spaces.

Expected: The Markdown hard break stays. Lua trailing spaces are trimmed.

### T13

```sh
/usr/bin/time -p zsh -ic exit
```

Expected: The median matches the same-machine baseline.

## Rex

### R1

```sh
rex config check ~/.dotfiles/dot_config/rex/init.lua --json
tests/rex/sandbox.sh
tests/rex/gate.sh
shellcheck dot_config/rex/bin/executable_rex-{ask,open,popup} tests/rex/*.sh tests/rex/cases/*.sh
```

In a worktree with no `dot_claude` submodule, run `sandbox.sh` with `SANDBOX_DOT_CLAUDE=~/.dotfiles/dot_claude`.

Expected: No diagnostics. Both test scripts end with `all passed`. shellcheck exits 0.

## Rig metrics

### G1: Rig metrics

```sh
cd ~/.dotfiles && bun test ./tests/rig-metrics && rig-metrics 7 >/dev/null
```

Expected: Exit 0.

### G2: Job scripts

```sh
cd ~/.dotfiles && bun test ./tests/ci-wait ./tests/rig-worktree ./tests/rig-verify ./tests/testbox ./tests/maint-check ./tests/chezmoi-preview ./tests/scratch-path
```

Expected: Exit 0.

## Claude Code

### M1

```sh
~/.bin/chezmoi-claude-doctor
```

After a change to the doctor, run `cd ~/.dotfiles && bun test ./tests/doctor`. For a `WARN: agent addition:` line, remove the item or add its `<kind> <name>` line to [agent-additions.txt](agent-additions.txt). For a `regenerated dot_claude/skills/rex/SKILL.md` line, read the diff in `dot_claude`, commit it there, bump the gitlink, then run `home apply ~/.claude/skills/rex`. For a `session-start hook differs` line, compare Rex's new hook with ours in `dot_claude/.settings.managed.json` and update ours; keep its gate and `--feature-session-naming=false`.

Expected: Exit 0. No `WARN:`, `ORPHAN:` or `LINT:` line.

### M2

```sh
claude plugin list
```

Expected: The expected plugins are enabled. Doctor check `[warn 1/7]` shows no first-party drift.

### M3

```sh
claude mcp list
```

Expected: Configured servers connect. No scope conflict.

### M4

```sh
rig-verify ~/.dotfiles/dot_claude/mods/rig
```

`rig-verify` runs `bun build.ts`, `claude plugin test dist`, `claude plugin validate dist` and `bun check-launcher.ts` in the mod folder. It stops at the first failure.

The test step runs in a container, through `testbox` and the box in `~/.config/testbox/rig`. The other steps run on the Mac. `testbox` limits the container to 4 CPUs and 8 GiB. To test a changed box before you deploy it, set `RIG_VERIFY_BOX` to its folder.

A full run takes about 1 minute. `testbox` runs one container at a time for all sessions, and a queued run waits for the one before it. Start `rig-verify` in the background, or with a time limit of 10 minutes. When nothing changed since a pass, `rig-verify` starts no container and names the saved pass on the first line. To run the tests again, add `--fresh`. If the `FAIL` line says that Docker does not answer, run `orb start`.

For a worktree of `dot_claude`, give the `mods/rig` folder of the worktree. After a change to the parity corpus, the rig shell reader or `shfmt`, add `--shfmt`: it first runs `bun record-shfmt.ts`, which builds the mod and records the `shfmt` trees, then runs the chain.

While you edit, run `rig-verify --changed` with the mod folder. It runs only the test files of the files that changed since `origin/dot_claude`: `tests/<stem>.test.ts` and `tests/<stem>.*.test.ts` for a changed `src/<stem>.ts` or `src/<stem>/`, and a changed test file itself. The rebuilt `hooks/register.js` does not count. When a source file has no test file but another file selected tests, a line `not covered: <file>` names it. When no file selected tests, the full chain runs. Any other change, no changed file, no base or `--shfmt` also runs the full chain. A last line `changed: <reason>; ran the full suite` says why. The selection goes by file name only, so a test file named after another subject does not run: `tab.test.ts` for `src/work.ts`, or `agentrow.test.ts` for `src/statusline.ts`. Run the full chain, without `--changed`, once before review.

Expected: Exit 0. The first line is `OK:` with the test count, or `PARTIAL:` with the count of a `--changed` run. Each step prints `ok <step>`. A failed step prints `FAIL <step>:` with its last useful line, and the script exits 1. A failed test step then prints each failing test, at most 10, with up to 8 of its error lines. When `testbox` itself fails, the last 40 lines of its log follow instead. A stopped run prints `STOPPED <step>` and exits 129 (hangup), 130 (interrupt) or 143 (terminate). A wrong argument prints the usage and exits 2. With `--shfmt`, a last line `TREES: <paths> to commit` names the new trees; commit them because the suite passed.

### M6

```sh
rtk hook check 'ls -la'; rtk hook check 'git status'
```

Expected: `rtk ls -la`, then `No rewrite for: git status`.

The hook `~/.claude/hooks/rtk-rewrite` writes nothing in the permission mode `auto`:

```sh
bun ~/.dotfiles/dot_claude/mods/rig/check-launcher.ts ~/.claude/hooks/rtk-rewrite
```

Expected: `LAUNCHER: OK 3 rows`. A `FAIL` line names the row: `auto` mode must write nothing, and each other mode must rewrite `ls -la`.

### M7

```sh
command -v actionlint shellcheck hadolint ruff go staticcheck gofmt shfmt mdformat
```

Expected: All resolve.

### M12

```sh
bash "$(jq -r '.plugins["whetstone@raisedadead-plugins"][0].installPath' ~/.claude/plugins/installed_plugins.json)/bin/claim-check" AGENTS.md docs/README.md docs/ARCHI.md docs/MAINTENANCE.md
```

Expected: Exit 0 and `CLAIMS: CLEAN`.

### M15

In a throwaway super and sub repository pair with both hooks on `core.hooksPath`, run in the sub: `commit`, `commit --amend`, `commit --amend --date=2001-02-03`.

Expected: The super tip reads `chore(sub): bump to <sha>`. After each amend, the super has one bump commit with the new sha, the super author and the super date.

### M16

Feed `.githooks/pre-push` a stdin ref line whose sha records a pushed submodule commit. Then feed one whose gitlink is on no submodule remote.

Expected: Exit 0, then exit 1 with the submodule, the gitlink and the push command.

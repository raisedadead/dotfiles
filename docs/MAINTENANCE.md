# Maintenance checks

This page lists the checks to run after a change to a rig or the shared configuration.

Diagnose only: do not apply, repair, update or commit during a check, unless the check says so. Report each failure in one line. Use a disposable fixture for a check that writes files or sends keys.

Run a command that has a relative path from the root of the checkout that holds the change.

## Choose checks for your change

`maint-check [<base>]` reads this table: it matches each path changed since `<base>` against the `Paths` globs, runs the checks in its `RUN_IT` list, and prints the others as `BY HAND`. Each check that it runs gets `PASS`, `FAIL` or `READ`. `READ` is not a pass: compare the printed output with the expected text.

| Change                                                                                                           | Paths                                                                                                                                                                                                                                                                                | Checks                                                                   |
| ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| Documentation                                                                                                    | `docs/**` `*.md` `.mdformat.toml` `symlink_dot_prettierignore`                                                                                                                                                                                                                       | M12, `git diff --check`, local links, code blocks, preserved constraints |
| Shared deployment or Git hooks                                                                                   | `.githooks/**` `.chezmoi.toml.tmpl` `.chezmoiremove` `.gitmodules` `.gitignore` `.gitleaks*` `run_*` `**/encrypted_*` `private_dot_*` `private_dot_*/**` `dot_claude/.git*` `dot_claude/.githooks/**` `dot_1password/**`                                                             | S1 to S3; M15 and M16                                                    |
| Claude rig mod or hook rules                                                                                     | `dot_claude/mods/**` `dot_claude/hooks/**` `dot_config/testbox/**`                                                                                                                                                                                                                   | M1, M4, M6, S1, S2                                                       |
| Claude rig text: kernel, rules, skills, styles                                                                   | `dot_claude/*.md` `dot_claude/{rules,shared,skills,output-styles,agents,themes,fixtures}/**` `dot_claude/keybindings.json` `dot_agents/**`                                                                                                                                           | M1, S1, S2                                                               |
| Claude validator or formatter registry                                                                           | `dot_claude/mods/rig/src/{validators,formatters}.*`                                                                                                                                                                                                                                  | M4                                                                       |
| Claude plugin or MCP server                                                                                      | `dot_claude/.settings.managed.json` `dot_claude/modify_settings.json` `modify_private_dot_claude.json` `tests/modify-claude-json/**` `tests/modify-settings/**`                                                                                                                      | M1 to M3, `bun test ./tests/modify-claude-json ./tests/modify-settings`  |
| Doctor or bootstrap                                                                                              | `exact_dot_bin/executable_chezmoi-claude-*` `exact_dot_bin/executable_claude-flag-audit.sh` `tests/doctor/**`                                                                                                                                                                        | M1, then `bun test ./tests/doctor`                                       |
| Oh My Pi private source                                                                                          | `dot_omp` `dot_omp/**`                                                                                                                                                                                                                                                               | S2, O1 and O2 as applicable                                              |
| Oh My Pi preferences merge and deployment                                                                        | `.chezmoiignore` `dot_omp` `dot_omp/private_agent/{.config.managed.yml,modify_private_config.yml,private_RULES.md.tmpl}` `dot_omp/test/config.test.ts` `dot_claude/shared/GIT.md`                                                                                                    | O3                                                                       |
| Oh My Pi delivery policy and supervisor guard                                                                    | `dot_omp` `dot_omp/private_agent/private_RULES.md.tmpl` `dot_claude/shared/GIT.md` `dot_omp/private_agent/private_supervisor.md` `dot_omp/private_agent/private_extensions/{private_supervisor,private_todo-reminder,private_git-guard}.ts` `dot_omp/test/{guard,git-guard}.test.ts` | O2, O4                                                                   |
| Oh My Pi Rex integration                                                                                         | `dot_omp` `dot_omp/private_agent/private_extensions/private_rex/**` `dot_omp/test/rex-*.test.ts` `dot_config/exact_zsh/rex.zsh`                                                                                                                                                      | O5                                                                       |
| Pi config                                                                                                        | `dot_pi` `dot_pi/**` `dot_claude/shared/{CORE,GIT}.md`                                                                                                                                                                                                                               | S2, then `bun test ./dot_pi/test`                                        |
| Shell, terminal, editor, or desktop                                                                              | `dot_zshenv` `dot_bash*` `dot_nanorc` `dot_gitconfig` `empty_dot_hushlogin` `dot_config/**` `Library/**` `tests/switcher/**`                                                                                                                                                         | T1 to T13 that apply                                                     |
| Rex config, helpers, or app settings                                                                             | `dot_config/rex/**` `tests/rex/**` `run_*rex*`                                                                                                                                                                                                                                       | R1                                                                       |
| Rig metrics `rig-metrics`                                                                                        | `exact_dot_bin/executable_rig-metrics` `tests/rig-metrics/**`                                                                                                                                                                                                                        | G1                                                                       |
| Job scripts `ci-wait`, `rig-worktree`, `rig-verify`, `testbox`, `maint-check`, `chezmoi-preview`, `scratch-path` | `exact_dot_bin/executable_{ci-wait,rig-worktree,rig-verify,testbox,maint-check,chezmoi-preview,scratch-path}` `tests/{ci-wait,rig-worktree,rig-verify,testbox,maint-check,chezmoi-preview,scratch-path}/**` `dot_config/testbox/**`                                                  | G2                                                                       |
| Another `~/.bin` script                                                                                          | `exact_dot_bin/**` `tests/**`                                                                                                                                                                                                                                                        | S1, and the script's own tests                                           |
| Pane watch skill `cmd-watch`                                                                                     | `dot_claude/skills/cmd-watch/**` `tests/monitor-pane/**`                                                                                                                                                                                                                             | `bun test ./tests/monitor-pane`, then R1                                 |
| Plugin skill `cmd-plugins`. In a worktree, set `PLUGINS_DOT_CLAUDE` to the `dot_claude` worktree                 | `dot_claude/skills/cmd-plugins/**` `dot_claude/workflows/plugin-check.js` `dot_claude/.plugins/**` `tests/plugins/**`                                                                                                                                                                | `bun test ./tests/plugins`                                               |
| Rig review skill `cmd-rig-reboot`. In a worktree, set `PLUGINS_DOT_CLAUDE` to the `dot_claude` worktree          | `dot_claude/skills/cmd-rig-reboot/**` `dot_claude/workflows/rig-reboot.js` `dot_claude/agents/rig-*.md` `tests/rig-reboot/**`                                                                                                                                                        | `bun test ./tests/rig-reboot`                                            |
| `install.sh`, `.chezmoiignore`, or an external                                                                   | `install.sh` `.chezmoiignore` `.chezmoiexternal.toml.tmpl`                                                                                                                                                                                                                           | X1                                                                       |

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

Run after an Oh My Pi upgrade or a change to a managed preference. Run from the parent root, with the private `dot_omp` submodule checked out.

```sh
command -v omp
omp --version
omp config path
chezmoi status ~/.omp/agent/config.yml
```

Expected: `omp` resolves to the Homebrew install. The settings folder is `~/.omp/agent`. After an apply of the source, no drift shows. Do not print the live config to find drift.

Check that the installed version knows each managed key:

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

Expected: `OK: managed OMP keys`. A failure names each unsupported key and prints no value. For a `record` setting, the check covers the name only, not the members.

Start `omp --no-session` in a trusted folder. Check the default model, the prompt and the scrollback. Check that the Advisor is off and that the transcript hides the todo reminders. In Rex, Alt+L moves the pane focus and does not redraw Oh My Pi.

Before you change a sign-in or the model picker, run `omp config get disabledProviders` and `omp config get enabledModels` in the same profile and project. A hidden model does not prove that credentials are missing. Ask the operator before a test prompt to a provider, and put no private text in it.

### O2: Oh My Pi supervisor and workers

After an Oh My Pi upgrade, run the routing and guard checks. After a change to the supervisor or a worker, preview only the named targets and run the cases that the change affects. Use a disposable profile and a replay with no credentials.

- **Routing:** Check which worker definition wins in the project and profile. Compare the role, the model and the thinking level with the run record, not with the label.
- **Atuin:** Check that the MCP definition that wins is the trusted local Atuin. A familiar tool name does not prove it. If you are not sure, do not query private history.
- **Guard:** Check that interactive main gets the supervisor prompt. Try one prohibited write to a fixture. Expect a denial and the same bytes. A Sol worker can make the change. A `verify` worker can read it but cannot write or run a command. Headless main gets no supervisor guard, but the Git guard (`git-guard.ts`) still applies to it.
- **Delivery policy:** Check that the shared rules, with the Git policy in them, reach main and Sol, and that only main gets the supervisor prompt. Then review sample decisions with no Git or GitHub write: a personal repository with CI, a fork, an unknown owner, a change after the review and a dirty default checkout.
- **Sprint:** Give two independent ready items and a third that waits for a gate. The two run at the same time under different owners, and the third does not start early. The todo list is replaced only when the register holds each unfinished item.
- **Pause and resume:** Block the goal on one approval. The goal pauses, does not continue on its own and makes one request to the operator. After a resume of the same session, check its identity and guard before a dispatch. An action with an unknown effect gets no retry.

Expected: The report gives deployment, routing and replay results separately. A pass in a fresh profile, or a prompt that arrived, does not prove that an existing session enforces the guard. Check that session on its own with [safe activation](README.md#supervisor-and-workers).

### O3: OMP source preferences merge

Run from the parent root. This tests the source, not the installed profile.

```sh
if [ ! -f dot_omp/test/config.test.ts ]; then
  echo "Unavailable: dot_omp/test/config.test.ts (private OMP source required)" >&2
  exit 1
fi
cd dot_omp && env -i PATH="$PATH" bun --no-env-file --config=/dev/null --no-install test ./test/config.test.ts
```

Expected: Exit 0.

### O4: OMP source supervisor guard

Run from the parent root. This tests the source, not an installed or running OMP.

```sh
if [ ! -f dot_omp/test/guard.test.ts ]; then
  echo "Unavailable: dot_omp/test/guard.test.ts (private OMP source required)" >&2
  exit 1
fi
cd dot_omp && env -i PATH="$PATH" bun --no-env-file --config=/dev/null --no-install test ./test/guard.test.ts ./test/git-guard.test.ts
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

Before a deploy, copy the source files, the parent `.chezmoiignore` and the private OMP manifest into an isolated chezmoi source. Use an empty home, config, state and cache, and exclude scripts. Apply `.omp` and each folder below it, down to `.omp/agent/extensions/rex/`, with `--recursive=false`. Then apply the files. The six files match the source with mode `0600`, in a folder with mode `0700` and no other file.

For runtime evidence, use a disposable profile and a local Rex fixture. Check that only operator input starts a control, and check the target, the cancel, the watch limit of 30 minutes and a real receipt from a handoff. A replay does not prove that a live session uses these files: see [Rex in OMP](README.md#rex-in-omp).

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

Expected: The Vite+ `node` shim and Homebrew come before the system copies.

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
bun test ./tests/switcher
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

In a worktree, give `rex config check` the absolute path of the `init.lua` of that worktree. The rig refuses a relative path or a variable there.

In a worktree with no `dot_claude` submodule, run `sandbox.sh` with `SANDBOX_DOT_CLAUDE=~/.dotfiles/dot_claude`.

Expected: No diagnostics. Both test scripts end with `all passed`. shellcheck exits 0.

## Rig metrics

### G1: Rig metrics

```sh
bun test ./tests/rig-metrics && rig-metrics 7 >/dev/null
```

Expected: Exit 0.

### G2: Job scripts

```sh
bun test ./tests/ci-wait ./tests/rig-worktree ./tests/rig-verify ./tests/testbox ./tests/maint-check ./tests/chezmoi-preview ./tests/scratch-path
```

Expected: Exit 0.

## Claude Code

### M1

```sh
~/.bin/chezmoi-claude-doctor
```

After a change to the doctor, run `bun test ./tests/doctor`. For a `WARN: agent addition:` line, remove the item or add its `<kind> <name>` line to [agent-additions.txt](agent-additions.txt). This check can write one source file: when the Rex stub is out of date, the doctor replaces `dot_claude/skills/rex/SKILL.md` and prints a `regenerated` line with the next steps. Report that line. Commit the file only when the operator asks. For a `session-start hook differs` line, update our hook in `dot_claude/.settings.managed.json`, and keep its gate and `--feature-session-naming=false`.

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

This builds, tests and validates the rig mod and checks the launcher. It stops at the first failure. For a worktree of `dot_claude`, give the `mods/rig` folder of the worktree.

The tests run in a container, one run at a time for all sessions, so a run can wait for another. Start `rig-verify` in the background, or with a time limit of 10 minutes. If Docker does not answer, run `orb start`.

- When nothing changed since a pass, `rig-verify` names the saved pass and runs no test. To run the tests again, add `--fresh`.
- After a change to the parity corpus, the rig shell reader or `shfmt`, add `--shfmt`. When the run passes, commit the files on the `TREES:` line.
- To test a changed box before you deploy it, set `RIG_VERIFY_BOX` to its folder.
- While you edit, add `--changed`. It selects tests by file name only: `tests/<stem>.test.ts` and `tests/<stem>.*.test.ts` for `src/<stem>.ts`. It does not run a test with another name. Run the full chain once before review.

Expected: Exit 0. The first line is `OK:`, or `PARTIAL:` for a `--changed` run. A failure prints `FAIL <step>:` and exits 1.

### M6

```sh
rtk hook check 'ls -la'; rtk hook check 'git status'
```

Expected: `rtk ls -la`, then `No rewrite for: git status`.

The hook `~/.claude/hooks/rtk-rewrite` writes nothing in the permission mode `auto`, and nothing for a call from a Code Mode script:

```sh
bun ~/.dotfiles/dot_claude/mods/rig/check-launcher.ts ~/.claude/hooks/rtk-rewrite
```

Expected: `LAUNCHER: OK 6 rows`. A `FAIL` line names the row that is wrong.

### M12

```sh
bash "$(jq -r '.plugins["whetstone@raisedadead-plugins"][0].installPath' ~/.claude/plugins/installed_plugins.json)/bin/claim-check" AGENTS.md docs/README.md docs/ARCHI.md docs/MAINTENANCE.md docs/SKILLS.md
```

Expected: Exit 0 and `CLAIMS: CLEAN`.

### M15

In a throwaway super and sub repository pair with both hooks on `core.hooksPath`, run in the sub: `commit`, `commit --amend`, `commit --amend --date=2001-02-03`.

Expected: The super tip reads `chore(sub): bump to <sha>`. After each amend, the super has one bump commit with the new sha, the super author and the super date.

### M16

Feed `.githooks/pre-push` a stdin ref line whose sha records a pushed submodule commit. Then feed one whose gitlink is on no submodule remote.

Expected: Exit 0, then exit 1 with the submodule, the gitlink and the push command.

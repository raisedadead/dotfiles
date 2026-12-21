# Install and daily use

This document covers the install steps and the daily chezmoi commands.

The **source** is the configuration in `~/.dotfiles`. A **target** is the installed file under `$HOME`. To **capture** a change is to copy it from the target into the source. chezmoi captures a change only when you run a capture command.

The private sources `dot_claude/`, `dot_omp/` and `dot_pi/` deploy to `~/.claude`, `~/.omp` and `~/.pi`, respectively.

```mermaid
flowchart LR
    S["Source<br/>~/.dotfiles"] -->|"chezmoi apply"| T["Target<br/>file under $HOME"]
    T -->|"chezmoi re-add<br/>(capture, only when you run it)"| S
```

## Install or recover a machine

```mermaid
flowchart TD
    A["1. Install Homebrew and 1Password<br/>enable the SSH agent"] --> B["2. Restore the age identity<br/>~/.config/chezmoi/age-identity.txt, mode 600"]
    B --> C["3. brew install chezmoi git fnm"]
    C --> D["chezmoi init --source ~/.dotfiles ..."]
    D --> E["~/.dotfiles/install.sh"]
```

1. Install Homebrew and 1Password. Enable the 1Password SSH agent.

1. Restore the age identity from 1Password to `~/.config/chezmoi/age-identity.txt`. Set its mode to `600`.

1. Initialize and install the dotfiles:

   ```sh
   brew install chezmoi git fnm
   chezmoi init --source ~/.dotfiles git@github.com:raisedadead/dotfiles.git
   ~/.dotfiles/install.sh
   ```

- Keep `--source ~/.dotfiles` on `chezmoi init`.
- The submodules clone over SSH. Test the SSH agent first: `ssh -T git@github.com`.

### Linux sandbox

To use this repository in a Codespace, select it as the dotfiles repository. On Linux, `install.sh` applies only the shell, git, editor and tmux configuration. It installs no tools and clones no private submodule. Run the [sandbox check](MAINTENANCE.md#x1-linux-sandbox).

### Rex

1. Install `Rex.app` in `/Applications`. The `rex` command is the link `~/.bin/rex` into this app.
1. Run `chezmoi apply`. Restart the Rex server once, with no work running.
1. Run the [Rex checks](MAINTENANCE.md#rex).

Rex does not read its config again when a file changes. After you apply a Rex config file, load it:

```sh
chezmoi apply ~/.config/rex
rex config check && rex config reload
```

If the reload fails, the server keeps the keys of the last good load. Correct the source, then apply and load it again.

## Daily loop

```sh
nvim ~/.config/zsh/.zshrc              # 1. edit the target
chezmoi status                          # 2. see what differs from source
chezmoi diff ~/.config/zsh/.zshrc       # 3. optional: read the change
chezmoi re-add ~/.config/zsh/.zshrc     # 4. capture it into source
git -C ~/.dotfiles add dot_config/exact_zsh/dot_zshrc
git -C ~/.dotfiles commit -m "feat(zsh): ..."
```

No output from `chezmoi status` means no drift.

```mermaid
flowchart LR
    e["1. edit the target"] --> s["2. chezmoi status"]
    s --> d["3. chezmoi diff<br/>optional"]
    d --> r["4. chezmoi re-add"]
    r --> g["git add + commit<br/>in ~/.dotfiles"]
```

Run `chezmoi apply` in a terminal, not in an agent shell. Without a terminal, chezmoi exits 1 with `could not open a new TTY`.

## A file under `~/.claude`

The full loop is [ARCHI.md "Deployment and capture"](ARCHI.md#deployment-and-capture). After an edit in place:

```sh
chezmoi re-add ~/.claude/CLAUDE.md
git -C ~/.dotfiles/dot_claude add CLAUDE.md
git -C ~/.dotfiles/dot_claude commit -m "feat(claude): ..."
```

`settings.json` is a modify script, and `re-add` skips it. Edit the managed keys in `dot_claude/.settings.managed.json`. To remove a key, add its path to the removed list in `dot_claude/modify_settings.json`. Then run `chezmoi apply ~/.claude/settings.json`.

## Oh My Pi

The macOS Brewfile installs `omp`. Upgrade it in the normal Homebrew update, or run `brew upgrade can1357/tap/omp` to target it alone. Read the [release notes](https://github.com/can1357/oh-my-pi/releases) before an upgrade. Afterward, run [O1](MAINTENANCE.md#o1-oh-my-pi-preferences) for preferences and the [O2](MAINTENANCE.md#o2-oh-my-pi-supervisor-and-workers) discovery and guard smoke in a disposable profile. Keep binary upgrades separate from plugin or model changes.

For settings, OMP uses its normal defaults on a fresh machine except for the preferences in `dot_omp/private_agent/.config.managed.yml`. chezmoi merges those keys into `~/.omp/agent/config.yml` and leaves other settings in place.

```mermaid
flowchart LR
    M[".config.managed.yml<br/>dot_omp/private_agent"] -->|"modify_private_config.yml merges managed keys"| L["~/.omp/agent/config.yml"]
    O["Other live settings"] -.->|"left in place"| L
```

To keep a preference changed in `/settings`, copy just that key and value into `.config.managed.yml`. `chezmoi re-add` skips the modify template; don't capture the entire live file. Edit the manifest, commit in `dot_omp/`, and apply the named target:

```sh
home apply ~/.omp/agent/config.yml
```

Removing a key from the manifest stops managing it; it does not remove the live key. If you want the default back for a key the installed OMP still supports, reset just that key in OMP after removing it from the manifest. Do not replace the live file to retire a preference. Keep global model routing, credentials, setup and consent flags local. Sign in separately on each machine.

### Supervisor and workers

The private source manages the interactive supervisor prompt and tool guard, four worker definitions, shared workspace rules, the Atuin MCP configuration and lookup extension, and the todo reminder presenter. The supervisor guard applies to interactive main sessions, not headless runs; it also limits tools for the read-only workers. See [ownership and worker roles](ARCHI.md#oh-my-pi). Apply only the files you intend to change, not the entire profile. For example, to update the supervisor prompt and guard together:

```sh
home apply ~/.omp/agent/supervisor.md ~/.omp/agent/extensions/supervisor.ts
```

For delivery-policy changes, preview the named `~/.omp/agent/RULES.md` and `~/.omp/agent/supervisor.md` together. For worker changes, name individual files under `~/.omp/agent/agents/`. For MCP changes, name `~/.omp/agent/mcp.json` and apply the lookup extension separately if it changed. Before querying private history, use [O2](MAINTENANCE.md#o2-oh-my-pi-supervisor-and-workers) to verify that the intended local Atuin server wins in the current project and profile.

A bound supervisor rereads `supervisor.md` before the next ordinary user turn, so applying that file can change guidance in a session that is already open. Apply at an operator-managed idle boundary with affected sessions quiesced, or only after the operator explicitly accepts that exposure. A prompt update does not activate a missing extension or replace loaded extension code. Do not rely on `/reload` or compaction for that.

Never force a restart or open a second copy. With operator approval, pause the goal, turn off the loop, and drain or hand off dependent jobs before quitting normally. Record owners, next authorized actions and any effects with unknown outcomes. From the same folder and profile, run `omp --resume <exact-session-id>` without a prompt. Do not use `--restore` or `/restart` for this handoff: they can continue interrupted workers or replay an interrupted turn. Before dispatching again, verify the session and its guard ([O2](MAINTENANCE.md#o2-oh-my-pi-supervisor-and-workers)), then reconcile the register, restored todos and actual job and target state. If an effect is uncertain, check the same target and input without writing; if still unknown, report it and do not retry.

### OMP delivery

An implementation job you authorize while present gets one job worktree. Sol makes signed, selective functional commits without a separate prompt for each commit: one coherent tested change, including its relevant tests, with no unrelated edits. After focused checks and independent review, Sol can fast-forward locally from the clean default-branch checkout only when the intended base permits direct landing and the repository is verified personal, not a fork, and has no CI. If it's a fork, not personal, has CI, or requires a PR, Sol prepares a title-only PR locally instead. Uncertainty holds direct landing. Apply, push, and PR creation are separate decisions; the operator also owns PR merges and any broader deployment.

### Rex in OMP

The native integration is for the main interactive OMP session on macOS. To stage or install it, preview only the named `~/.omp/agent/extensions/rex/{index,client,names,tabs,events,observe,receipt}.ts` files and any changed supervisor or worker guidance. Foreground handoff also needs the optional managed `~/.config/zsh/rex.zsh` wrapper, `/opt/homebrew/bin/bun`, and a fresh interactive Rex zsh outside tmux. Rex controls need a trusted local Rex CLI and server; scoped vendor workflows use the installed Rex skill.

A command run through `omp-run` does not get `BUN_*`, `JSC_*`, `DYLD_*`, `LD_*`, `SSLKEYLOGFILE`, or the `NODE_*` variables that [rex.zsh](../dot_config/exact_zsh/rex.zsh) unsets, and it gets `DO_NOT_TRACK=1`. To set one for the command, use `omp-run -- env NAME=value command`.

Use [O5](MAINTENANCE.md#o5-omp-rex-integration) for the isolated install first. The operator applies only the named targets. If `~/.omp/agent/extensions/rex/` is absent, include creation of that exact private directory in the approval scope; apply the directory with `--recursive=false` before applying its seven files and verify its resulting mode is `0700`. On rollback, remove only the approved trial files and remove the new directory only if empty; preserve unrelated contents.

Start a fresh main OMP TUI for a fresh trial. To continue an existing conversation instead, restart OMP and use the exact-session resume above. Verify the intended supervisor and guard in that process; `/rex help` in a verified local Rex pane checks command discovery, not watch or foreground handoff behavior.

### Long runs

Use `/goal` directly for a supervised milestone with observable acceptance criteria. The interactive guard does not let main create a goal on your behalf, as `/guided-goal` expects. For example:

```text
/goal Deliver the next approved milestone. Read the project register and reconcile current owners and prerequisites. Track only the executable sprint in /todo. Start independent ready work together and record verified results as they land. Complete only when the milestone's acceptance checks pass. If progress on the goal is blocked, pause and report the next authorized step.
```

The project's existing private `OPEN-WORK.md` is the durable register for open work, dependencies, approvals and resume triggers. The session todo is a short checklist for the current sprint: ready or owned work and its within-sprint dependencies, not every open item. Update items by their exact labels at verified transitions. Before replacing a stale list, inspect it (`todo` with `view`) and have the register's authorized owner confirm that deferred, paused and blocked work and its next triggers are preserved. `init` replaces the whole list and resets statuses; if preservation is unconfirmed, leave it intact. A saved session can restore its last todo snapshot on the selected branch; a new session builds a sprint from current evidence, not a copy of the backlog.

Dispatch independent ready work with native `task`, giving each outcome one owner. Reuse an existing owner rather than spawning a duplicate. A batch declaration or spawn receipt is not proof that jobs ran concurrently; check actual job state or overlapping run intervals. A worker result is not verification: check the result and advance only its dependents. Keep other authorized lanes moving when a dependency or approval blocks one lane.

Complete a goal only when its stated gate passes. If no authorized work or owned job can advance it, pause rather than mark it complete, and keep unresolved items open. Report once what passed, what is still running or blocked, whether automatic goal continuation is off, and the exact operator action or event that would unblock it. Use one channel per pending decision or approval; reminders do not renew requests or grant permission. After the operator uses `/goal resume`, recheck readiness before assigning work.

`todo.eager` controls checklist creation. When set, `todo.remindersMax` limits stop-time reminders per prompt; mid-run nudges remain separate and back off based on successful work-tool results, not elapsed time. The managed presenter hides incomplete-todo reminders in the interactive transcript without removing the agent's reminders or the `/todo` panel. Update verified progress when it happens, not at the end or merely to quiet a reminder. Stop detection is separate from todo, goal mode and the disabled Advisor.

A future time does not wake a session by itself. For timed work, confirm both wake and delivery to the intended destination or name the earliest useful check and arrange a manual resume.

Only the operator enables `/loop`, for attended, bounded, read-only observation. Start with loop mode off and do not use reset mode. For a local status file with a line `complete` as its finish signal:

```text
/loop 5 --until 'grep -qx complete ./status.txt' Read ./status.txt and report material changes only. Do not write or rerun anything.
```

The inline prompt runs first. Before each automatic repeat, `--until` stops on exit 0; the count caps automatic repeats, not the initial read. Report the result once at the gate or cap. If another pass would be unsafe, stop work and tell the operator once to disable the loop with bare `/loop`.

## Which command?

```mermaid
flowchart TD
    Q{"What do you need?"}
    Q -->|"Undo a target edit"| A["chezmoi diff target, then chezmoi apply target<br/>operator: home apply target"]
    Q -->|"Keep a target edit"| B{"Plain or encrypted file?"}
    B -->|"yes"| B1["chezmoi re-add target"]
    B -->|"template, modify script, external"| B2["chezmoi edit --apply target<br/>chezmoi merge target, three-way, for a template"]
    Q -->|"Track a new file"| C{"Kind of file?"}
    C -->|"plain"| C1["chezmoi add target"]
    C -->|"secret"| C2["chezmoi add --encrypt target"]
    C -->|"private rig file"| C3["chezmoi source-path target,<br/>then commit in the owning submodule"]
    Q -->|"Push"| D["operator: home push"]
```

## Restore a target from source

Run `chezmoi diff <target>`, then `chezmoi apply <target>`. The operator runs `home apply <target>`.

## Track a new file

- Plain file: `chezmoi add <target>`.
- Secret file: `chezmoi add --encrypt <target>`. The source entry is `encrypted_...age`.
- Private rig file: run `chezmoi source-path <target>`, then commit in the owning submodule.

## Files that need a source edit

`re-add` skips templates, modify scripts and externals. Edit the source, then apply it:

```sh
chezmoi edit --apply <target>     # opens the source file, applies on exit
chezmoi merge <target>            # three-way merge for a template
```

## Git and private submodules

```sh
git -C ~/.dotfiles status    # lists pending submodule commits
home push                    # pushes submodules, then the parent
```

The operator runs `home push`. `home <args>` runs `chezmoi <args>`. The hook details are in [ARCHI.md](ARCHI.md#private-submodules).

## Checks

[MAINTENANCE.md](MAINTENANCE.md) holds the probes. Run `chezmoi status`, then the checks for the component that you changed. To scan for secrets, run `gitleaks git . --redact --exit-code 1`.

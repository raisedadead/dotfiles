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

The macOS Brewfile installs `omp`. Upgrade it in the normal Homebrew update, or run `brew upgrade can1357/tap/omp` to target it alone. Read the [release notes](https://github.com/can1357/oh-my-pi/releases) before an upgrade and run [O1](MAINTENANCE.md#o1-oh-my-pi-preferences) afterward. Keep binary upgrades separate from plugin or model changes.

On a fresh machine OMP uses its normal defaults except for the preferences in `dot_omp/private_agent/.config.managed.yml`. chezmoi merges those keys into `~/.omp/agent/config.yml` and leaves other settings in place.

```mermaid
flowchart LR
    M[".config.managed.yml<br/>dot_omp/private_agent"] -->|"modify_private_config.yml merges managed keys"| L["~/.omp/agent/config.yml"]
    O["Other live settings"] -.->|"left in place"| L
```

To keep a preference changed in `/settings`, copy just that key and value into `.config.managed.yml`. `chezmoi re-add` skips the modify template; don't capture the entire live file. Edit the manifest, commit in `dot_omp/`, and apply the named target:

```sh
home apply ~/.omp/agent/config.yml
```

Removing a key from the manifest stops managing it; it does not remove the live key. Reset a supported key in OMP if you want the default back. Keep global model routing, credentials, setup and consent flags local. Sign in separately on each machine.

### Supervisor and workers

The private source manages the interactive supervisor and four worker definitions. Apply only the files you intend to change, not the entire profile. For example, to update the supervisor prompt and extension together:

```sh
home apply ~/.omp/agent/supervisor.md ~/.omp/agent/extensions/supervisor.ts
```

For worker changes, name the individual files under `~/.omp/agent/agents/`. Applying files installs them; it does not prove an open session is using them. A bound supervisor reads a prompt edit on the next ordinary user turn. Do not rely on `/reload` or compaction to load a missing guard or replace loaded extension code.

Never force a restart. If a running session needs a fresh process, checkpoint and hand off any in-flight work first. With operator approval, at an idle boundary with no dependent jobs, active goal or loop, quit normally. From the same folder and profile, run `omp --resume <exact-session-id>` without a prompt. Verify that the intended session resumed and that its guard is active separately from installation; see [O2](MAINTENANCE.md#o2-oh-my-pi-supervisor-and-workers).

### Long runs

Use `/goal` for a supervised project with a finish line. For example:

```text
/goal Load the project's open tasks into /todo. Complete and verify each ready, authorized task. Update the project tracker after each result. Skip blocked items. When nothing else is ready, report the next decision and stop.
```

Keep the project tracker authoritative. `/todo` belongs to the session; a fresh session needs to load the tracker again. The managed preferences make OMP create a todo list on the first message. They also keep the reminders coming on long runs, at gaps that double each time. A small model checks for premature text-only stops. The preferences don't start a goal or grant access.

Incomplete-todo reminders are hidden in the interactive transcript by default. The separate `/todo` panel and the reminders sent to the agent are unchanged. The Advisor is off.

A future time does not wake a session by itself. For a timed check, verify both that the wake reaches the intended session and that the result reaches its intended destination. If either is unverified, arrange a manual resume instead.

Only the operator enables `/loop`, and only for bounded, read-only observation with a completion gate and a repetition cap. Do not use it for unattended automation, resets or repeated side effects. For example:

```text
/loop 5 Read the local status report. The gate is a status of complete. Do not modify or rerun anything.
```

At the gate, when the budget is spent, or if another pass would be unsafe, stop work and tell the operator once to stop the loop. A bare `/loop` turns it off.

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

# Install and daily use

This page covers the install steps, the daily chezmoi commands and the daily use of Oh My Pi.

The **source** is the configuration in `~/.dotfiles`. A **target** is the installed file under `$HOME`. To **capture** a change is to copy it from the target into the source. chezmoi captures a change only when you run a capture command.

## Install or recover a machine

1. Install Homebrew and 1Password. Enable the 1Password SSH agent.

1. Restore the age identity from 1Password to `~/.config/chezmoi/age-identity.txt`. Set its mode to `600`.

1. The submodules clone over SSH. Test the SSH agent: `ssh -T git@github.com`.

1. Initialize and install the dotfiles. Keep `--source ~/.dotfiles`:

   ```sh
   brew install chezmoi git
   chezmoi init --source ~/.dotfiles git@github.com:raisedadead/dotfiles.git
   ~/.dotfiles/install.sh
   ```

### Linux sandbox

To use this repository in a Codespace, select it as the dotfiles repository. On Linux, `install.sh` installs chezmoi when it is missing, then applies the configuration that [.chezmoiignore](../.chezmoiignore) allows there, mainly for the shell, git, the editor and tmux. It installs no other program and clones no private submodule. Run the [sandbox check](MAINTENANCE.md#x1-linux-sandbox).

### Rex

1. Install `Rex.app` in `/Applications`. The link `~/.bin/rex` points into this app.
1. Run `chezmoi apply`. Restart the Rex server once, with no work running.
1. Run the [Rex checks](MAINTENANCE.md#rex).

Rex does not read its config again when a file changes. After you apply a Rex config file, load it:

```sh
chezmoi apply ~/.config/rex ~/rex-config-check.sh ~/rex-defaults.sh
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

Run `chezmoi apply` in a terminal, not in an agent shell. Without a terminal, chezmoi exits 1 with `could not open a new TTY`.

## A file under `~/.claude`

This is the full rig. See [Full and lean setups](ARCHI.md#full-and-lean-setups).

The full loop is [ARCHI.md "Deployment and capture"](ARCHI.md#deployment-and-capture). After an edit in place:

```sh
chezmoi re-add ~/.claude/CLAUDE.md
git -C ~/.dotfiles/dot_claude add CLAUDE.md
git -C ~/.dotfiles/dot_claude commit -m "feat(claude): ..."
```

`settings.json` is a modify script, and `re-add` skips it. Edit the managed keys in `dot_claude/.settings.managed.json`. To remove a key, add its path to the removed list in `dot_claude/modify_settings.json`. Then run `chezmoi apply ~/.claude/settings.json`.

## Oh My Pi

The macOS Brewfile installs `omp`. To upgrade it alone, run `brew upgrade can1357/tap/omp`. After an upgrade, run [O1](MAINTENANCE.md#o1-oh-my-pi-preferences) and [O2](MAINTENANCE.md#o2-oh-my-pi-supervisor-and-workers) in a disposable profile. Do not change plugins or models in the same step.

`dot_omp/private_agent/.config.managed.yml` holds the managed settings. chezmoi merges them into `~/.omp/agent/config.yml` and keeps the other settings. To keep a setting that you changed in `/settings`:

1. Copy only that key into `.config.managed.yml`. `chezmoi re-add` does not capture it, because the source of `config.yml` is a modify template.
1. Commit in `dot_omp/`.
1. Run `home apply ~/.omp/agent/config.yml`.

A key that you remove from the manifest stays in the live config. Do not replace the live file. To remove a key, see "Change, verify, retire" in [dot_omp/RIG.md](../dot_omp/RIG.md) (private).

Keep model routing, credentials and consent flags local. Sign in on each machine.

### Supervisor and workers

Apply only the files that you want to change, not the whole profile. For example:

```sh
home apply ~/.omp/agent/supervisor.md ~/.omp/agent/extensions/supervisor.ts
```

An open supervisor reads `supervisor.md` again before the next user turn. Apply it only when the affected sessions are idle, or accept that their guidance changes.

A new prompt does not load a missing extension or replace loaded extension code. `/reload` and compaction do not do it either: restart OMP. Do not force a restart or open a second copy. To restart safely:

1. Pause the goal and turn off the loop.
1. Let the jobs end, or hand them off. Record each owner, the next step and each effect that you are not sure of.
1. Quit OMP normally.
1. In the same folder and profile, run `omp --resume <exact-session-id>` with no prompt. Do not use `--restore` or `/restart`: they can continue interrupted work.
1. Check the session and its guard with [O2](MAINTENANCE.md#o2-oh-my-pi-supervisor-and-workers).
1. Compare the register and the todos with the real state of the jobs. If an effect is not sure, check it without a write, and do not retry it.

### Rex in OMP

Do the isolated install of [O5](MAINTENANCE.md#o5-omp-rex-integration) first. The operator applies the named files of `~/.omp/agent/extensions/rex/`. If this folder is absent, apply it with `--recursive=false` before its files, and check that its mode is `0700`. To roll back, remove only the trial files. Remove the folder only if it is empty.

To load the files, start a new main OMP session, or restart OMP as above. `/rex help` lists the controls.

The extension names the OMP session, not the Rex tab or the Rex session. `/rex pin <work label>` names the session after that work, and `/rex unpin` gives back the name from the topic or the start time. A name that you typed stays. "Session names" in [dot_omp/RIG.md](../dot_omp/RIG.md) (private) holds the rules.

A handoff needs `omp-run` from [rex.zsh](../dot_config/exact_zsh/rex.zsh). It exists only in a new Rex shell outside tmux, with `/opt/homebrew/bin/bun` and the deployed `receipt.ts`.

A command run through `omp-run` does not get `BUN_*`, `JSC_*`, `DYLD_*`, `LD_*`, `SSLKEYLOGFILE`, or the `NODE_*` variables that `rex.zsh` unsets. It gets `DO_NOT_TRACK=1`. To set one for the command, use `omp-run -- env NAME=value command`.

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

An agent pushes what it lands. For other commits, the operator runs `home push`. `home <args>` runs `chezmoi <args>`. The hook details are in [ARCHI.md](ARCHI.md#private-submodules).

## Checks

Run `maint-check`: it selects the [checks](MAINTENANCE.md) for what you changed. After a commit on `main`, run `maint-check origin/main`. To scan for secrets, run `gitleaks git . --redact --exit-code 1`.

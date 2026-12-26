# How this setup works

This page says who owns what, the load order and the limits. Read versions and lists from the source files.

- [README.md](README.md): install steps and daily commands.
- [MAINTENANCE.md](MAINTENANCE.md): the checks. Its first table selects the checks for a change.
- [SKILLS.md](SKILLS.md): the order in which skills compose.
- [dot_claude/RIG.md](../dot_claude/RIG.md) (private): the internals of the rig.

## Deployment and capture

The source is `~/.dotfiles`. Nothing captures a target on its own.

1. **Change the source.** This is the default. It is the only way for a template, a modify script, an external or a symlink entry.
   1. Edit the file under `~/.dotfiles` and run its checks.
   1. Commit in the repository that owns it. For a commit in the main checkout of a submodule, a hook commits the gitlink bump in `~/.dotfiles`. After you land from a worktree, commit the bump yourself.
   1. Apply that one target. In a Claude Code session, use `mcp__rig__dotfile_apply <target>`. In a terminal, use `chezmoi apply <target>`.
   1. Run `chezmoi status`. A named apply does not run a `run_*` script, so each script that your change starts stays listed with `R`. Apply it by its name, for example `~/rex-config-check.sh`, until your change leaves no line.
1. **Capture a target changed in place** (by you, an installer or an app).
   1. Read `chezmoi status` and the target diff. An agent shows the diff and asks before it edits a target.
   1. Validate the target with its own tool.
   1. Run `chezmoi re-add <target>`, read the source diff and commit.
1. **Push.** An agent pushes what it lands. For other commits, the operator runs `home push`. It does not reach a repository outside `~/.dotfiles`.

A bare `chezmoi re-add` captures every modified target, including an installer or runtime write. If `chezmoi status` lists a change you did not make, capture one target at a time. Revert the rest with `chezmoi apply <target>`. Do not delete the chezmoi state to resolve drift.

| Kind                                                                                 | Source                                                                                                                                                                  | Change it                                           |
| ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| File, plain or encrypted                                                             | `dot_`, `private_`, `encrypted_` entries                                                                                                                                | Edit the target and `re-add`                        |
| Template                                                                             | `*.tmpl`                                                                                                                                                                | Edit the source. `re-add` skips it                  |
| Modify script                                                                        | `modify_*`: `modify_private_dot_claude.json`, `dot_claude/modify_settings.json`, `dot_omp/private_agent/modify_private_config.yml`, `dot_pi/agent/modify_settings.json` | Edit the source. It merges into the existing target |
| External                                                                             | [.chezmoiexternal.toml.tmpl](../.chezmoiexternal.toml.tmpl)                                                                                                             | Change the pinned revision or checksum              |
| `README.md`, `AGENTS.md`, `CLAUDE.md`, `docs/`, `tests/`, `install.sh`, `.githooks/` | Repository files                                                                                                                                                        | Edit the source. Not deployed                       |

`exact_dot_bin`, `dot_config/exact_zsh` and `dot_config/exact_git` own their target directories:

- Apply removes an entry there that the source does not hold. Keep generated state elsewhere, such as `~/.zfunc` or `$XDG_CACHE_HOME/zsh`.
- A `re-add` of one file there also captures new siblings. A `re-add` of the directory also removes the source entries of deleted files. Inspect the directory before a capture and the source diff after it.

Outside an exact directory, a removed source entry leaves the target in place. Remove that orphan yourself.

[.chezmoiignore](../.chezmoiignore) controls deployment. Git ignores do not: an untracked source file deploys. Do not track authentication, trust records, sessions, databases, logs, caches, installed plugins or app skills, except the Rex stub (see [Oh My Pi](#oh-my-pi)).

Test a shell startup change with an isolated destination and state file first. A broken `.zshrc` affects every new shell.

### Private submodules

`dot_claude/`, `dot_omp/` and `dot_pi/` are git submodules of `raisedadead/dotfiles-private`, on separate branches named for their source directories. An agent changes only its own directory. `dot_claude/` needs an explicit request from the operator, also for Claude Code. So does the directory of another agent. A request for a rule of how to work is such a request for the three directories, for the text of that rule only, not for a hook, a guard or an extension of Oh My Pi or Pi.

| Agent       | Source        | Manual              | Installs to |
| ----------- | ------------- | ------------------- | ----------- |
| Claude Code | `dot_claude/` | `dot_claude/RIG.md` | `~/.claude` |
| Oh My Pi    | `dot_omp/`    | `dot_omp/RIG.md`    | `~/.omp`    |
| Pi          | `dot_pi/`     | `dot_pi/RIG.md`     | `~/.pi`     |

An agent edits the source, not the installed copy. For the steps, see the manual, [Deployment and capture](#deployment-and-capture) and, for Oh My Pi, [daily use](README.md#oh-my-pi).

The three rigs compare as follows. Each path is in the source directory of its agent.

| Part          | Claude Code                                      | Oh My Pi                                                             | Pi                          |
| ------------- | ------------------------------------------------ | -------------------------------------------------------------------- | --------------------------- |
| Kernel        | `CLAUDE.md`                                      | `private_agent/private_AGENTS.md` and `private_RULES.md.tmpl`        | `agent/AGENTS.md.tmpl`      |
| Guard         | `mods/rig/`                                      | `private_agent/private_extensions/private_{supervisor,git-guard}.ts` | `agent/extensions/gate.ts`  |
| Git policy    | Import of `~/.agents/GIT.md`                     | Copy in `private_RULES.md.tmpl`                                      | Copy in the kernel          |
| Lands through | `mcp__rig__land`                                 | The Git steps in `private_RULES.md.tmpl`                             | The Git steps in the kernel |
| Workers       | `general-purpose` builds, Whetstone agents check | `scout`, `sol`, `verify`, `luna`, `terra`                            | None                        |

- The [global Git ignore list](../dot_config/exact_git/ignore) skips each file named `AGENTS.md` or `CLAUDE.md`. Git does not commit such a file in a private directory unless its `.gitignore` allows it. A name such as `AGENTS.md.tmpl` is not on the list.
- A commit in the main checkout of a submodule runs `.githooks/post-commit`. The hook commits the gitlink in `~/.dotfiles` as `chore(<dir>): bump to <sha>`. A commit in a linked worktree and a fast-forward make no bump. If the last parent commit is an unpushed bump of the same directory, the hook amends it.
- The hook makes no commit when the parent is in the middle of a merge, a rebase, a cherry-pick or a revert.
- `.githooks/pre-commit` runs `gitleaks` and stops the commit on a finding.
- The parent `.githooks/pre-push` stops a push when a gitlink commit is on no remote, or when it cannot check it.
- [S2](MAINTENANCE.md#s2-private-submodules) lists the Git settings that the submodules need.

To add a private directory, run `dotfiles-privatize.sh <dir>`. Without `--push`, it prints the remaining commands.

## Terminal stack

| Layer       | Source                                                                                | Owns                                                  |
| ----------- | ------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Desktop     | [AeroSpace](../dot_config/aerospace/aerospace.toml)                                   | Desktop shortcuts, read before the terminal           |
| Terminal    | [Ghostty](../dot_config/ghostty/config.ghostty)                                       | Rendering, native selection, scrollback, key rewrites |
| Multiplexer | [tmux](../dot_config/tmux/tmux.conf), [keybindings](../dot_config/tmux/keybinds.conf) | Sessions, panes, popups, `C-Space` prefix bindings    |
| Shell       | [zsh](../dot_config/exact_zsh/dot_zshrc)                                              | Emacs editing, completions, history                   |
| Editor      | [Neovim](../dot_config/nvim/)                                                         | Local Lua config and explicit packages                |
| Editor, GUI | [Zed](../dot_config/zed/keymap.json)                                                  | Vim mode                                              |

tmux has no root binding, so every Alt key reaches zsh and Neovim. Its additions are behind the `C-Space` prefix. Before you assign a key, check `ghostty +list-keybinds`, `tmux list-keys -T prefix` and `bindkey`.

Ghostty rewrites Ctrl+Shift+W/E/A/S, and the pane receives `M-C-w/e/a/s`. zsh binds these keys. Neovim maps them back to Ctrl+W/E/A/S ([keymaps.lua](../dot_config/nvim/lua/config/keymaps.lua)).

tmux adds client `extkeys` when Ghostty answers XTVERSION. Without that answer, for example over SSH or in nested tmux, the client stays in legacy mode. Check the client features, not only `extended-keys`.

The side of Ghostty and tmux and the side of Rex share no code. A similar feature has its own implementation on each side.

Keep the Ghostty shell-integration feature `path` enabled. Mouse drag selects in tmux. Shift+drag selects in the terminal.

### zsh startup and PATH

- `~/.zshenv` sets `ZDOTDIR`. `.zprofile` sets PATH again after macOS `path_helper`.
- [path.zsh](../dot_config/exact_zsh/path.zsh) prepends in order, so the last prepend wins. Vite+ manages Node. Its `env` file puts the Vite+ shims first in zsh and interactive bash. `path.zsh` also prepends the shim directory, so the shims stay above Homebrew after `.zprofile` in a login shell. `vp env setup` creates the `env` file, and [install.sh](../install.sh) runs it on a new Mac. A GUI process reads no shell startup file and needs its own PATH.
- Keep the `.zshrc` order. fzf-tab loads after compinit and before highlighting and autosuggestions. Atuin loads after fzf and owns Ctrl+R.
- Ctrl+T stays with fzf, because `bind_ai_resume` is `false` in the Atuin config. Ctrl+G at the prompt opens the Atuin threads. Ctrl+G inside the Ctrl+T picker adds the files that Git ignores.
- `plugins.lock` pins each plugin. `zsh-plugin-update` records new pins. Capture the lock after it.
- After you upgrade gh, op, wrangler or cf, run `update-completions`.
- `.zshrc` and `.bashrc` load the worktrunk wrapper. Do not run `wt config shell install`, because it writes the deployed files. An agent shell does not load the wrapper, so `wt switch` cannot change its directory there.
- Keep `DIRENV_LOG_FORMAT` exported above the direnv hook.
- After an Oh My Posh update, test that Ctrl+L clears the screen and redraws the prompt.

### tmux and pickers

- A tmux test server needs a unique `-L` or `-S` on every command, including subprocesses. See [MAINTENANCE.md](MAINTENANCE.md#terminal-stack).
- A tmux reload does not clear a removed binding or option. Unbind or unset it, or restart the server.
- Each `run-shell` binding of a script calls [run.sh](../dot_config/tmux/scripts/executable_run.sh). A `display-popup` that shows a prompt calls its script directly, because `run.sh` sends the output to a log. `run.sh` logs to `$XDG_STATE_HOME/tmux/<name>.log` and always exits 0 with empty stdout. Without it, a `run-shell` that writes to stdout puts the pane in view mode.
- Add `-b` to `run-shell` only when the child opens a menu or a popup. Quote each format that becomes a shell word with `#{q:...}`.
- Give each binding a `-N` note: [keys](../exact_dot_bin/executable_keys) shows it. Use IDs for menu targets.
- State the fzf options at each popup call. An inherited `FZF_DEFAULT_OPTS` can change height or truncation.
- The [switcher](../dot_config/tmux/scripts/executable_switcher) is a Bun script, so `bun` must be on the tmux server `PATH`. [input-lib.sh](../dot_config/tmux/scripts/input-lib.sh) needs Homebrew Bash.
- [reader.sh](../dot_config/tmux/scripts/executable_reader.sh) and [mdr](../exact_dot_bin/executable_mdr) share actions but keep separate fzf bindings. Update both together.

### Neovim

Neovim 0.12+ loads [lua/config](../dot_config/nvim/lua/config/) directly. `vim.pack` installs the revisions in [nvim-pack-lock.json](../dot_config/nvim/nvim-pack-lock.json). To update:

1. Run `:lua vim.pack.update()` and review the updates.
1. Run `:write` to accept them.
1. Run `chezmoi re-add ~/.config/nvim/nvim-pack-lock.json`.

The config installs no formatter and no language server. [formatting.lua](../dot_config/nvim/lua/config/formatting.lua) uses the formatters on `PATH`.

In a Rex pane, [session.lua](../dot_config/nvim/lua/config/session.lua) saves a session for each folder, so a Rex restart resumes Neovim. Rex trusts only the sessions in `~/.local/state/nvim/sessions` ([init.lua](../dot_config/rex/init.lua)).

### Rex

[dot_config/rex](../dot_config/rex/) holds the Rex config. [init.lua](../dot_config/rex/init.lua) loads `lib.lua`, then one Lua module for each feature.

Rex and Ghostty with tmux are both daily terminals. Each Rex path in a shared file is behind one gate: `[[ $TERM_PROGRAM == rex && -n $REX_BLOCK && -z $TMUX ]]`. The switcher bookmarks file, `$XDG_STATE_HOME/switcher/bookmarks`, is shared data. Each side reads and writes it with its own code.

- **Keys:** [keys.lua](../dot_config/rex/keys.lua) holds the Alt layer, and `Alt+?` lists it. `keys` does not list Rex keys. Rex has no leader key: the command palette has the actions with no key.
- **Popups:** [side.lua](../dot_config/rex/side.lua) holds the git popup, the reader popup and the scratch drawer. A tab has its own popups, and a session has one drawer. The key on a focused popup minimizes it, and a minimized popup keeps running.
- **Apps:** `Alt+D`, or **Toggle Dossiers** in the command palette, opens `~/.cargo/bin/rex-dossiers` in a float over the tab, with the size and place of the git popup. `Alt+M`, or **Toggle Activity Map**, does the same for `~/.cargo/bin/rex-map` ([apps.lua](../dot_config/rex/apps.lua)). A tab has at most one of each. The key on the focused float closes the app and gives the focus and the zoom back, and on a float that is not focused it focuses it. A jump with `s` closes the float. An app starts with no shell, with a `PATH` that adds `~/.bin` and `~/.local/bin`. After a Rex restart, the key or **Resume After Restart** replaces or closes the bare shell that Rex restores in its place. A stopped or background job of that shell ends with it.
- **Run Beside:** in zsh, `beside <command>` runs a command in a split right of the pane. To use a pipe, give one quoted word: `beside 'make | tee log'`.
- **File tree:** **Open File Tree** in the command palette shows [rextree](https://github.com/travelingflwr/rex-tree) beside the Claude Code of the pane ([rextree.lua](../dot_config/rex/rextree.lua)). The [external](../.chezmoiexternal.toml.tmpl) pins its version, so do not use `rextree update`. Do not open it on a repo that you do not trust: it prints file names with no filter for control characters.
- **Pickers:** [pickers.lua](../dot_config/rex/pickers.lua) runs each command with `lib.run` from [lib.lua](../dot_config/rex/lib.lua). It sets a fixed `PATH` that starts with `/opt/homebrew/bin`, because the Rex server has the launchd `PATH`.
- **Command reports:** zsh reports a command that runs `REX_STATUS_MIN` seconds or more (default 15). The skip lists are the `REX_STATUS_*` arrays in [rex.zsh](../dot_config/exact_zsh/rex.zsh).
- **ssh tint:** the `ssh` function in `rex.zsh` tints the pane while ssh runs, red for a host in `REX_SSH_TINTS`. It uses OSC 11, because the Rex method `set_theme` applies only for the client that owns the pane. `command ssh` gets no tint.
- **Agent Here** starts Claude Code in a new pane. After a Rex restart, Rex resumes the Claude Code session itself.
- **Apply:** [run_onchange_before_rex-config-check.sh.tmpl](../run_onchange_before_rex-config-check.sh.tmpl) stops the apply when `rex config check` finds an error. To load a change, see [README.md](README.md#rex).
- **App settings:** [run_onchange_after_rex-defaults.sh.tmpl](../run_onchange_after_rex-defaults.sh.tmpl) writes a setting only when the app has no value, so a change in Settings stays. It turns **Autobalance splits** off, because that setting ignores the size that an action gives a new pane. It merges [custom-themes.json](../dot_config/rex/themes/custom-themes.json) by id and never deletes a theme.
- **Live server:** the rig guard lets an agent type into another pane only by its full ID, `-b block:<uuid>`, and never into its own pane. For a test, use a `-S` sandbox server under `/tmp`. `REX_SERVER` that does not answer makes `rex` use the live server. An explicit `-S` fails instead.

[R1](MAINTENANCE.md#r1) holds the checks. [sandbox.sh](../tests/rex/sandbox.sh) starts its own server, and [rex-guard.sh](../tests/rex/rex-guard.sh) refuses another one. Put the checks for one feature in `tests/rex/cases/<feature>.sh`.

## Desktop

AeroSpace and SketchyBar share workspace names across `aerospace.toml`, `sketchybar/lua/items/spaces.lua` and the bracket in `sketchybarrc`. Update the three together. A GUI-launched rule script needs absolute executable paths.

Workspaces 2 and 5 tile side by side. The others use the accordion default. AeroSpace has no layout setting for one workspace, so the workspace rules and `ctrl-alt-shift-r` set the root of workspaces 2 and 5. Change the rules and the binding together.

Keep `outer.bottom` in `aerospace.toml` a single number, because `aeroplace` reads it with a line match. After a change to the height or offset of the bar, run `sketchybar --query bar` and check the screen before you change it.

Keep `background.height` and `corner_radius` the same in the bracket in `sketchybarrc`, `lua/items/front_app.lua` and `lua/items/widgets.lua`.

## Claude Code

Claude Code owns its own kernel and runtime, separate from the Oh My Pi rig. [dot_claude/RIG.md](../dot_claude/RIG.md) describes how the rig behaves.

| Source                                                                              | Owns                                                                         |
| ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| [dot_claude/.settings.managed.json](../dot_claude/.settings.managed.json)           | Hook wiring, plugins, MCP declarations, settings                             |
| [mods/rig](../dot_claude/mods/rig/), [RIG.md](../dot_claude/RIG.md)                 | Rig mod: hooks, gates, guard, write approval, checks, open items, statusline |
| [dot_claude/CLAUDE.md](../dot_claude/CLAUDE.md), [rules](../dot_claude/rules/)      | Kernel and path-scoped instructions                                          |
| [shared](../dot_claude/shared/)                                                     | The pages that agents share                                                  |
| [skills](../dot_claude/skills/)                                                     | Reusable work; the helper agents ship in the whetstone plugin                |
| [rtk config.toml](../Library/private_Application%20Support/private_rtk/config.toml) | RTK filters and hook exclusions                                              |

[MAINTENANCE.md](MAINTENANCE.md#choose-checks-for-your-change) selects the checks for a change. The guard matches command text. It is not a sealed boundary.

### Full and lean setups

The lean rig is on trial until 2026-12-30. Until then it is not in chezmoi: `~/.claude-lean` is its own local Git repository, and each commit is a version. The backup branch is not made yet.

- Claude Code has two setups, each with its own start command: `claude` starts the full rig in `~/.claude`, and `lean` starts the lean rig in `~/.claude-lean` (`CLAUDE_CONFIG_DIR`). A session stays in the setup that started it. A backup branch will keep the setup from before the split.
- Only Claude Code gets a lean setup. Oh My Pi and Pi are light already and stay light. They get the same rules of how to work, as text in the [shared pages](#shared-agent-pages), and no new hook, guard or extension that enforces them. When a rule clashes with what one of them does now, tell the operator before you change it.
- Code Mode is dropped for now and has no alias. It may return.
- A part returns to the lean rig only after the operator misses it twice, or once after real harm, with their yes each time.

### Skills

A first-party skill is a folder in `dot_claude/skills/<name>/`. A plugin skill comes with its plugin. The two others are the [vendor skills](SKILLS.md#vendor-skills).

In the frontmatter, `disallowed-tools` removes a tool. `allowed-tools` does not (anthropics/claude-code#37683). Keep the trigger phrases disjoint across skills.

### Project instructions

In this repository, `CLAUDE.md` is a symlink to `AGENTS.md`.

### Shared agent pages

`dot_agents/` links four pages into `~/.agents/`. Their text is in the private `dot_claude/shared/`, so this public repository holds only the links.

- `CORE.md`: the tenets, then how to work with the operator. Claude Code and the main agent of Oh My Pi read all of it. Pi gets only the first section, "Tenets", the second, "Mine to decide", and the last, "Words". The helpers of Oh My Pi do not load it; `WORKSPACE.md` sends them to "Words".
- `GIT.md`: the Git policy for commits, checks, review, landing and approval. Claude Code imports it. chezmoi copies it into the page of Pi and into `RULES.md` of Oh My Pi, which its helpers also read.
- `JOB.md`: the job steps that `rig-worktree` prints.
- `WORKSPACE.md`: the scratch folder, the open-work list and the handoff format, read by Claude Code, Oh My Pi and Pi.

The skill `rig-copy` holds the rules for a text that a person must act on away from the chat, such as a reminder or an alert. Its source is `dot_claude/skills/rig-copy/`. Claude Code reads it from `~/.claude/skills`. Oh My Pi and Pi read it, and the [Rex stub](SKILLS.md#vendor-skills) `rex`, through links in their own skill folders, `~/.omp/agent/skills/` and `~/.pi/agent/skills/`, which `dot_omp` and `dot_pi` hold. Each link points to the copy in `~/.claude/skills`, so the doctor's refresh of the Rex stub covers it. Oh My Pi reads `web-guidance` and `chrome-extensions` through the same kind of link: see [Outside skills](#outside-skills).

Do not link either skill into `~/.agents/skills`: Codex and Antigravity read that folder. `rex skill setup --agent codex` writes its own `~/.agents/skills/rex` there. [.chezmoiremove](../.chezmoiremove) names that path, so the next full apply asks before it removes Rex's file, and without a terminal that apply fails.

Codex and Antigravity stay in this repository with their own files and follow its structure. They inherit no rule, skill, server or guard from Claude Code, Oh My Pi or Pi.

A rule of how to work holds for the three agents, as text ([Full and lean setups](#full-and-lean-setups)). To add or change one:

1. Write it once, in the shared page that all the agents that need it read. The list above says who reads each page: only `GIT.md`, `WORKSPACE.md` and the "Tenets", "Mine to decide" and "Words" of `CORE.md` reach Pi, and only `GIT.md` is copied into the page of the Oh My Pi helpers.
1. When no shared page reaches an agent, write the rule on the page of that agent too, in the same change.
1. Search the three agent directories, `docs/` and the first-party plugins for text that says otherwise, and correct it.
1. Apply each changed page, so that the next session of each agent reads it.

A rule about the tool, step or guard of one agent is on the page of that agent: `dot_claude/CLAUDE.md`, the files in `dot_omp/private_agent/`, or `dot_pi/agent/AGENTS.md.tmpl`. To change a shared page, another agent proposes the text, and the operator decides, unless the operator asked for that rule (see [Private submodules](#private-submodules)). After a change to `GIT.md`, also apply `~/.omp/agent/RULES.md` and `~/.pi/agent/AGENTS.md`. After a change to the "Tenets", "Mine to decide" or "Words" of `CORE.md`, also apply `~/.pi/agent/AGENTS.md`.

Do not add `~/.agents/AGENTS.md`: Oh My Pi loads that path by itself.

### Workspace

Each project has one workspace: `<repo>/.scratchpad/` of the main checkout when Git ignores it, else `~/.scratchpad/`. A linked worktree uses the workspace of its main checkout. A submodule is its own project. `~/.agents/WORKSPACE.md` lists what the folder holds.

### Worktrees and RTK

A session starts in the main checkout and works in `wt` worktrees by full path. `~/.agents/JOB.md` says when the agent asks the operator to type `/cd <worktree>`. The branch form is `<type>/cc-<first 6 of session ID>-<topic>`. `dot_claude/RIG.md`, "Land a job", holds the steps back to the default branch.

Do not use `EnterWorktree`: after it, Claude Code refuses an edit to the main checkout. It also refuses a typed `!` command `git -C ~/<path>` (anthropics/claude-code#88550). In such a session, use `"$HOME/<path>"`.

`dot_config/worktrunk/private_config.toml` keeps the worktree after a merge and excludes `.scratchpad/` from `wt step copy-ignored`.

`~/.claude/hooks/rtk-rewrite` is the only RTK command writer. In the permission mode `auto` it writes nothing, because auto mode can deny a call that a hook rewrote. It also writes nothing for a call that a Code Mode script makes, because the script needs the full output. `git`, `rg` and `grep` are excluded from the rewrite. For `git`, the reason is that the worktree check refuses a rewritten command (rtk-ai/rtk#3864).

### Plugins and MCP

- First-party plugin source is `~/DEV/rd/claude-code-plugins`. Resolve a deployed file from `installPath` in `~/.claude/plugins/installed_plugins.json`.
- The skill `cmd-plugins` updates and installs plugins and [outside skills](#outside-skills). `dot_claude/.plugins/` holds its review records and the findings that the operator accepted. chezmoi deploys nothing from that folder. The skill takes each pin from the `dot_claude` commit on GitHub, so a pin change works only after it lands and `~/.claude/settings.json` is applied. `dot_claude/workflows/plugin-check.js` is its check workflow.
- A plugin hook runs outside the rig mod. Read the manifest and the hook registrations before you enable a plugin. To stop its hooks, disable the plugin in `enabledPlugins`.
- The worktrunk plugin approves `EnterWorktree` outside the rig guard. This gap stays open. The hook audit of October rated it low, because the approval holds only for a worktree at the path that worktrunk itself makes. No reason of the operator is on record.
- `mcpServers` in `dot_claude/.settings.managed.json` is canonical. [modify_private_dot_claude.json](../modify_private_dot_claude.json) merges that key into `~/.claude.json` and keeps the other state.
- A server that only some projects use, such as `sentry`, is not in that key. Add it in each such project with `claude mcp add --scope local --transport http <name> <url>`. That entry stays in `~/.claude.json`, on this machine only.
- Claude Code, Oh My Pi and Pi each declare `atuin` and `superlogical`, the Rex documentation and feedback server, and each needs its own sign-in to `superlogical`. The source holds these three files and the [Antigravity](#antigravity-cli) file, which declares only `atuin`. The entries of Codex and OpenCode are local.
- To find MCP drift, run `chezmoi-claude-doctor` and read check 4. Do not use `chezmoi diff ~/.claude.json`. To test the connections, run `claude mcp list`.

### Rig review

The skill `cmd-rig-reboot` in `dot_claude` reviews the work of all agents. The operator starts it. Its workflow is `dot_claude/workflows/rig-reboot.js`. Each agent of the workflow has one of three types in `dot_claude/agents/`:

| Agent file       | Tools                                | Work                                                  |
| ---------------- | ------------------------------------ | ----------------------------------------------------- |
| `rig-reader.md`  | `ToolSearch`, the Atuin thread tools | Reads the sessions                                    |
| `rig-checker.md` | `Read`, `Grep`, `Glob`               | Reads local setup files, judges and checks file facts |
| `rig-web.md`     | `WebFetch`, `WebSearch`              | Reads and checks vendor pages                         |

The skill runs only in `.scratchpad/rig-reboot` of this repository. The `cwd_filter` in [the Atuin config](../dot_config/atuin/config.toml) names that folder, so Atuin keeps no shell history there, and no input or output of a tool call. It still keeps prompts and what an agent writes. After a change to the filter, restart the Atuin daemon. Claude Code keeps the records of each run under `~/.claude/projects`; the skill asks before it deletes them. `runs.md` in the run folder holds each change, its prediction, its check date and the time it went live.

### Rig metrics

[rig-metrics](../exact_dot_bin/executable_rig-metrics) `[--until YYYY-MM-DD] [days]` reads the transcripts under `~/.claude/projects`, prints JSON and writes nothing. For each ISO week of the window (30 days by default) and in total, it prints:

- `correctionsPer100`: operator corrections for each 100 operator messages. The `CORRECTION` pattern in the script lists the correction words.
- `refusalsPer100`: rig refusals for each 100 tool results. A refusal is a failed tool result that a hook, the guard or the permission layer wrote.

The `cards` object counts the lines of `~/.local/state/jev/asks.jsonl` with the answer `ask`, by day and by area. The script never reads the `command` and `summary` fields of that file. Check: [G1](MAINTENANCE.md#g1-rig-metrics).

### Due reminder

[due-reminder](../exact_dot_bin/executable_due-reminder) `[--dry-run] [--root <dir>]...` keeps reminders in the list `Reminders` for the dated open-work lines that are due. The launchd job [local.due-reminder](../Library/LaunchAgents/local.due-reminder.plist.tmpl) runs it at 09:00 and writes `~/Library/Logs/local.due-reminder.log`.

- It reads each `.scratchpad/OPEN-WORK.md` under `~/.dotfiles` and `~/DEV`, to a depth of four folders. The script does not write these files. After a tick, `ds` changes one line.
- A line is due when it has the form `- O<N> later <A|H> <title> · until <YYYY-MM-DD>` and the date is today or earlier.
- Each due `H` line has its own reminder. Its title is the title of the line.
- The due `A` lines of a project share one reminder, `Start Claude on <project>: <n> checks due`. The project name is the folder name without a leading dot. A line break or other control character in it shows as `?`.
- The notes say how late the work is. For an `H` line, they then give the first `Why:` text under `### O<N>`, at most 120 characters. For a project, they give the title of each line. The last line is the source: `From your Mac's 9:00 check · <project> <ID>`, or `From your Mac's 9:00 check · <project> checks <ID>, <ID>`. The script finds its own reminders by this line.
- The link of a reminder is a `claude-cli://` URL. It opens Claude Code in the project, with a short request typed and not sent. `remindctl` also shows it as the last line of the notes.
- A tick means that you handled the work. At the next run, each line of that reminder that is still `later` and due gets `ds set <ID> next "ticked in Reminders <date>: check it, then close it" --who A`. For an `H` line, the text ends with `; was H`. Then the script deletes the reminder. A tick before the date of the line does not count. If `ds` fails, the ticked reminder stays and the next run tries again.
- The script never completes a reminder. It deletes its own reminders that are not necessary, only for a project that it read with no problem.
- A line `Check: <command>` under `### O<N>` in `## Notes` names a check. The line can have a list marker or an indent. The only allowed command is `rig-metrics`, with an optional number of days from 1 to 60. The script saves the output in `.scratchpad/checks/`. It writes a new file and renames it into place. It does not write into a `checks` folder that is a link.
- A new reminder, or one with other IDs, is due at 09:30, or in 5 minutes after that time. With the same IDs, the due time and the alarm do not change.
- Exit 1 means that a list, a line, a check, a tick or a `remindctl` call failed. A reminder `Fix the 9:00 check: <what failed>` then gives the paths. The script deletes it when nothing fails.
- If the script cannot read the reminders, it writes nothing. If a `remindctl` call fails, a macOS notification also tells you to read the log. Exit 64 means a wrong argument.
- `--dry-run` writes nothing, and prints each change that a run would make.
- Known gap: the source line is the only proof that a reminder is from the script. A person who can write to the list `Reminders` can make a tick, so do not share that list. Two projects with the same folder name share their reminders.

The script needs `/opt/homebrew/bin/remindctl`, access to Reminders, `~/.bin/ds` and the dossier plugin. To start the job after the first apply, run `launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/local.due-reminder.plist`. Check: `bun test ./tests/due-reminder`.

### Job scripts

Seven bun scripts in `~/.bin` do the mechanical steps of a job. Exit 0 is done. Exit 1 is a failure, or a found change for `chezmoi-preview`. Exit 2 means that the script could not do its work. `ci-wait` and `testbox` have more codes: see their `--help`.

- [ci-wait](../exact_dot_bin/executable_ci-wait) waits for the CI runs of a pushed commit. The session starts it with `run_in_background`.
- [rig-worktree](../exact_dot_bin/executable_rig-worktree) makes the worktree of a job and prints the steps of `~/.agents/JOB.md`.
- [rig-verify](../exact_dot_bin/executable_rig-verify) runs the [M4](MAINTENANCE.md#m4) chain of the rig mod.
- [testbox](../exact_dot_bin/executable_testbox) runs a command on a copy of the current folder, in an OrbStack container. The box of the rig is `dot_config/testbox/rig`. Locks and saved passes are in `~/.local/state/testbox`.
  - Known gap: a read-only helper can write a `box.json` in the scratch folder, and that file can open the network for the run or the setup. testbox prints `network on` or `setup: ...` but does not stop; files with a secret name stay out, so what could leave is private source.
  - Files with a secret name stay out of the container. testbox prints the first five names and the number of the rest. `.env.example`, `.env.sample`, `id_*.pub` and the public certificates `ca.pem`, `cacert.pem`, `cert.pem`, `chain.pem` and `fullchain.pem` go in. A `sample.env` goes in only when Git tracks it.
- [maint-check](../exact_dot_bin/executable_maint-check) `[<base>]` runs the checks for the paths changed since `<base>` (default `main`), submodules included. The exit code does not count a `READ` result. See [Choose checks](MAINTENANCE.md#choose-checks-for-your-change).
- [chezmoi-preview](../exact_dot_bin/executable_chezmoi-preview) `<target>...` prints the source path, status and diff of each target, and never applies. It does not show the diff of a private, encrypted or secret path.
- [scratch-path](../exact_dot_bin/executable_scratch-path) prints the [workspace](#workspace) of the current folder. It follows `scratchPlace` in `dot_claude/mods/rig/src/scratch.ts`: change the two together.

Check: [G2](MAINTENANCE.md#g2-job-scripts).

## Oh My Pi

[dot_omp/RIG.md](../dot_omp/RIG.md) (private) describes the prompts, the guard, the workers and the Rex integration. [README.md](README.md#oh-my-pi) holds the daily steps.

- "Git steps in omp" in `dot_omp/private_agent/private_RULES.md.tmpl` says how Oh My Pi does the steps of the [Git policy](#shared-agent-pages). If `dot_claude/shared/GIT.md` or `.config.managed.yml` is absent, chezmoi ignores all of `.omp` and fetches no outside skill for it.
- Homebrew owns the `omp` binary.
- `dot_omp/private_agent/.config.managed.yml` owns the managed settings. `modify_private_config.yml` merges them into `~/.omp/agent/config.yml` on macOS and keeps the other settings.
- Model routing, credentials, consent state, sessions and installed plugins stay local. None of `.omp`, `agent` and `skills` is an exact directory, so a skill that you add to `~/.omp/agent/skills` by hand stays there.

[Outside skills](#outside-skills) says where the skills that are not ours come from.

## Pi

[dot_pi/RIG.md](../dot_pi/RIG.md) (private) lists the managed files and describes the gate. "Git steps in Pi" in `dot_pi/agent/AGENTS.md.tmpl` says how Pi does the steps of the [Git policy](#shared-agent-pages).

If `CORE.md` or `GIT.md` is absent from `dot_claude/shared/`, chezmoi ignores all of `.pi`, also the gate `gate.ts`. To deploy a new file, allow its path in [.chezmoiignore](../.chezmoiignore). Keep an old path there until [.chezmoiremove](../.chezmoiremove) has removed it, because chezmoi does not remove an ignored path.

## Outside skills

The skills of other authors that the agents read are [externals](../.chezmoiexternal.toml.tmpl), on macOS only. Each has a fixed commit and a sha256 checksum of the GitHub archive. The Claude Code plugins pin their own copies.

| Source                                                                                  | What lands                                        | Who reads it                                               |
| --------------------------------------------------------------------------------------- | ------------------------------------------------- | ---------------------------------------------------------- |
| [emilkowalski/skills](https://github.com/emilkowalski/skills)                           | The design skills                                 | Oh My Pi. Claude Code has the plugin `emil`                |
| [Leonxlnx/taste-skill](https://github.com/Leonxlnx/taste-skill)                         | `skills`, in `~/.local/share/taste-skill`         | Oh My Pi and Pi. Claude Code has the plugin `taste-skill`  |
| [GoogleChrome/modern-web-guidance](https://github.com/GoogleChrome/modern-web-guidance) | `chrome-extensions`, in `~/.claude/skills`        | Claude Code, and Oh My Pi through links                    |
| The same repository                                                                     | `guides`, in `~/.local/share/modern-web-guidance` | Claude Code and Oh My Pi, through our skill `web-guidance` |

Our skill `web-guidance` is in `dot_claude/skills/web-guidance/`. The `SKILL.md` of Google for `modern-web-guidance` goes to no agent, because it runs `npx` and sends data to Google. `dot_omp` holds the links of Oh My Pi.

Oh My Pi and Pi read the two taste skills, `design-taste-frontend` and `taste-copywriting`, from the download folder itself. A setting names the folder: `skills.customDirectories` in Oh My Pi, and `skills` in Pi. The apply keeps the folders that you added to either list. Do not link a taste skill into a skill folder: through a link, some of its scripts print nothing and exit 0. chezmoi ignores the `.taste-skill` folders that the scripts write there, so an apply keeps them. A taste skill contacts outside sites when it builds a page.

To move a pin:

1. In Claude Code, run the skill `cmd-plugins`. It gets the reviews, and its `pin` mode compares the archive with the commit and writes the commit and the checksum here. When a Claude Code plugin comes from the same repository, it moves both pins together.
1. If `pin` stops because a skill is new or gone, change the list there and in [.chezmoiignore](../.chezmoiignore). For a gone skill, also add its path to [.chezmoiremove](../.chezmoiremove). Then run `pin` again.

GitHub builds an archive on request, so its checksum can change for the same commit. chezmoi then stops with a checksum error before it changes a file. Compare the files in the new archive with that commit before you write a new checksum.

`ego-browser` is the accepted exception, with no pin and no review: the [ego lite](#ego-lite) app rewrites it and has no off switch.

## Antigravity CLI

`agy` is the terminal agent of Google Antigravity. Homebrew owns the binary (cask `antigravity-cli`) and turns off its self-update. To upgrade it, run `brew upgrade --cask antigravity-cli`, not `agy update`.

It is outside the rig, as [Shared agent pages](#shared-agent-pages) says, and the rule to keep the three agents consistent does not cover it. To keep it so, do not put or link a shared page where `agy` loads rules: an `AGENTS.md` or a `GEMINI.md` in `~/.gemini` or `~/.gemini/config`, the folder `~/.gemini/config/rules/`, or the `rules/` folder of a plugin.

- `private_dot_gemini/private_config/private_mcp_config.json` owns the MCP servers, on macOS only. `agy mcp` and `atuin setup` write the target. Capture such a change with `chezmoi re-add ~/.gemini/config/mcp_config.json`, and read the source diff before the commit. Do not capture a server that has a token in `env`, `headers` or `args`: this repository is public.
- `~/.gemini/antigravity-cli/settings.json` stays local, because `agy` keeps its trusted folders there. The sign-in is in the macOS keychain. Conversations, logs and caches also stay local.
- `agy` loads the `AGENTS.md` of the repository that it runs in, and the skills in `~/.agents/skills`.

## ego lite

ego lite is the browser that an agent and the operator use together. Homebrew installs the app (cask `ego-lite`), and the app updates itself. Agents use it through the `ego-browser` command. [Test browsers](#test-browsers) names the rule.

The app writes these items when it starts, and it has no setting to stop this ([citrolabs/ego-lite#428](https://github.com/citrolabs/ego-lite/issues/428)). It replaces other content at the skill paths, so do not put your own skill there. The source does not hold these items.

- The `ego-browser` skill for Claude Code (`~/.claude/skills`), for Oh My Pi and Pi (`~/.agents/skills`), for Hermes and for Antigravity.
- `~/.codex/rules/default.rules`: Codex runs `ego-browser` with no ask.
- `~/.local/bin/ego-browser` and `~/.local/share/ego`: the command and its links into the app.
- One PATH line in `~/.zshrc`. zsh does not read this file, because `ZDOTDIR` is `~/.config/zsh`.
- `~/Library/LaunchAgents/com.citrolabs.*.plist`: the updater.

[agent-additions.txt](agent-additions.txt) approves the Claude skill and the whole Codex rules file, so the doctor does not show a later rule in that file.

## Test browsers

The rule for the choice of browser and its approval is "Command line first" in `CORE.md`, and no guard enforces it. Do not start a Puppeteer browser by hand on this Mac. No setting or guard blocks an install.

`playwright-cli` starts the Google Chrome app by default, and this Mac does not have it. `PLAYWRIGHT_MCP_CONFIG` in `.zshenv` names `~/.config/playwright-cli/config.json`, which selects the headless shell. After an update of `playwright-cli`, run `PLAYWRIGHT_SKIP_BROWSER_GC=1 playwright-cli install-browser chromium-headless-shell`.

An install of a Playwright browser also removes each browser that no installed copy of Playwright needs. To keep them, set `PLAYWRIGHT_SKIP_BROWSER_GC=1` for that command.

| Tool       | Browser folder                   | What an install downloads                                            |
| ---------- | -------------------------------- | -------------------------------------------------------------------- |
| Playwright | `~/Library/Caches/ms-playwright` | With `playwright install --only-shell`, no full Chrome for Testing   |
| Puppeteer  | `~/.cache/puppeteer`             | Full Chrome for Testing and the headless shell, on a package install |

- The freeCodeCamp repository uses Puppeteer for its curriculum tests. `pnpm install` there downloads both browsers when the Puppeteer version changes.
- To install the packages with no browser, run `PUPPETEER_SKIP_DOWNLOAD=true pnpm install`.
- To find the full copies, run `ls -d ~/.cache/puppeteer/chrome ~/.omp/puppeteer`. You can delete these folders when no test uses them.
- To run a Puppeteer test in a container, use `testbox` with the Debian package `chromium-headless-shell`. Set `PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium-headless-shell` in the Dockerfile of the box.

## Operator tools

| Tool                          | Purpose                                                                        |
| ----------------------------- | ------------------------------------------------------------------------------ |
| `chezmoi-claude-doctor`       | Diagnoses configuration and drift. See [M1](MAINTENANCE.md#m1)                 |
| `chezmoi-claude-bootstrap.sh` | Merges the MCP servers into `~/.claude.json` and installs the enabled plugins  |
| `claude-flag-audit.sh`        | Lists safeguard `model_refusal_fallback` events in the Claude transcripts      |
| `chezmoi-fixture-check.sh`    | Runs the [S3](MAINTENANCE.md#s3-deployment-boundary) deployment fixture checks |
| `dotfiles-privatize.sh <dir>` | Moves a source directory to a [private submodule](#private-submodules)         |
| `pkill`, `pgrep`              | Refuse an option that follows the pattern                                      |

The doctor runs at each new Claude Code session start, and the statusline shows the warning count. Outside this repository, it checks only the agent additions. It warns about each agent addition that the source and [agent-additions.txt](agent-additions.txt) do not hold. It also warns about a link in `~/.bin`, `~/.claude/skills`, or a linked skill folder in `~/.omp/agent/skills` and `~/.pi/agent/skills`, to a missing file. It detects an item after the write and does not block it.

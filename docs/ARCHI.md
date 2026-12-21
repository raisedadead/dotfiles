# How this setup works

This guide covers ownership, load order and constraints for a change to this dotfiles setup. Read versions and inventories from the source files or the tools.

Other documents own these topics:

- [README.md](README.md): install steps and daily commands.
- [MAINTENANCE.md](MAINTENANCE.md): the checks. Its first table selects the checks for a change.
- [SKILLS.md](SKILLS.md): the order in which skills compose.
- [dot_claude/RIG.md](../dot_claude/RIG.md) (private): the internals of the rig.

```mermaid
flowchart LR
    R["README.md<br/>tool chain, entry point"] --> I["docs/README.md<br/>install, daily commands"]
    R --> A["docs/ARCHI.md<br/>ownership, load order"]
    R --> M["docs/MAINTENANCE.md<br/>checks"]
    A --> S["docs/SKILLS.md<br/>skill order"]
    A -.-> G["dot_claude/RIG.md<br/>rig internals, private"]
```

## Deployment and capture

The source is `~/.dotfiles`. Settings: [.chezmoi.toml.tmpl](../.chezmoi.toml.tmpl). Nothing captures a target on its own.

1. **Change the source.** This is the default. It is the only way for a template, a modify script, an external or a symlink entry.
   1. Edit the file under `~/.dotfiles`.
   1. Run its checks.
   1. Commit in the repository that owns it. A submodule `post-commit` hook commits the gitlink bump in `~/.dotfiles`.
   1. Apply that one target. In a Claude Code session, use `mcp__rig__dotfile_apply <target>`. In a terminal, use `chezmoi apply <target>`.
1. **Capture a target changed in place** (by you, an installer or an app).
   1. Read `chezmoi status` and the target diff.
   1. Show the diff and ask before an agent edits the target.
   1. Validate the target with its own tool.
   1. Run `chezmoi re-add <target>`, read the source diff and commit.
1. **Push.** The operator runs `home push`. It does not reach a repository outside `~/.dotfiles`.

```mermaid
flowchart TD
    Q{"Where was<br/>the change made?"}
    Q -->|"In the source<br/>(default)"| S1["Edit the file under ~/.dotfiles"]
    S1 --> S2["Run its checks"]
    S2 --> S3["Commit in the owning repository<br/>(a submodule hook bumps the gitlink)"]
    S3 --> S4["Apply that one target<br/>mcp__rig__dotfile_apply or chezmoi apply"]
    Q -->|"In the target<br/>(you, an installer, an app)"| C1["Read chezmoi status and the target diff"]
    C1 --> C2["Show the diff, ask before an agent edits"]
    C2 --> C3["Validate with the target's own tool"]
    C3 --> C4["chezmoi re-add target,<br/>read the source diff, commit"]
    S4 --> P["Operator runs home push"]
    C4 --> P
```

Read `chezmoi status` before a bare `chezmoi re-add`. A bare `re-add` captures every modified target, including an installer or runtime write. If the list holds a change you did not make, capture one target at a time. Revert the rest with `chezmoi apply <target>`.

| Kind                                                                                 | Source                                                              | Maintenance                                         |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------- | --------------------------------------------------- |
| File, plain or encrypted                                                             | `dot_`, `private_`, `encrypted_` entries                            | Edit the target and `re-add`. `re-add` re-encrypts  |
| Template                                                                             | `dot_config/glow/glow.yml.tmpl`                                     | Edit the source. `re-add` skips templates           |
| Modify script                                                                        | `modify_private_dot_claude.json`, `dot_claude/modify_settings.json` | Edit the source. It merges into the existing target |
| External                                                                             | [.chezmoiexternal.toml.tmpl](../.chezmoiexternal.toml.tmpl)         | Change the pinned revision or checksum              |
| `README.md`, `AGENTS.md`, `CLAUDE.md`, `docs/`, `tests/`, `install.sh`, `.githooks/` | Repository files                                                    | Edit the source. Not deployed                       |

Before an apply, read `chezmoi status` and `chezmoi diff`. Column one `M` is a target edit. Column one `D` is a deleted target. Do not delete the chezmoi state to resolve drift.

`exact_dot_bin`, `dot_config/exact_zsh` and `dot_config/exact_git` own their target directories. Apply removes an entry there that the source does not hold. Keep generated state elsewhere: completion data in `~/.zfunc`, `~/.zcompdump` and `$XDG_CACHE_HOME/zsh`, plugin checkouts under `$XDG_DATA_HOME/zsh/plugins`.

A `re-add` of an exact directory captures new children and removes source entries for deleted children. Inside an exact directory, a `re-add` of one file also captures new siblings. Inspect the directory before a capture and the source diff after it.

[.chezmoiignore](../.chezmoiignore) controls deployment. Git ignores do not. Its paths are relative to `$HOME`, without a leading `/`. An untracked source file deploys. Do not track authentication, trust records, sessions, databases, logs, caches, installed plugins or app skills, except the Rex stub (see [Oh My Pi](#oh-my-pi)). Outside an exact directory, a removed source entry leaves the target in place. Remove that orphan yourself.

Stage a shell startup change with an isolated destination and state file before a broad apply. A broken `.zshrc` affects every new shell.

### Private submodules

`dot_claude/`, `dot_omp/` and `dot_pi/` are git submodules of `raisedadead/dotfiles-private`, on separate branches named for their source directories. Do not change `dot_claude/` without an explicit request.

- A commit inside a submodule runs `.githooks/post-commit`. The hook commits the gitlink bump in `~/.dotfiles` as `chore(<dir>): bump to <sha>`.
- The hook makes no commit when there is no superproject, when the parent is mid-merge or mid-rebase, or when `HEAD` already records the gitlink.
- `.githooks/pre-commit` runs `gitleaks` in both repositories and exits 1 on a finding.
- The parent `.githooks/pre-push` exits 1 when a pushed gitlink commit is on no remote, or when it cannot check it.
- In `dot_gitconfig`, `submodule.recurse` stays `false`. `submodule.<name>.update = merge`. Expected values: [S2](MAINTENANCE.md#s2-private-submodules).
- `status.submoduleSummary` lists a submodule commit that the parent does not record.

To add a private directory, run `dotfiles-privatize.sh <dir> [--push]`. It creates an orphan branch named `<dir>` and seeds the hooks.

```mermaid
sequenceDiagram
    participant Op as Operator
    participant Sub as Submodule (dot_claude or dot_omp)
    participant Top as Parent (~/.dotfiles)
    participant Rem as Remotes
    Op->>Sub: git commit
    Sub->>Sub: pre-commit runs gitleaks (exit 1 on a finding)
    Sub->>Top: post-commit commits "chore(dir): bump to sha"
    Note over Top: No commit when there is no superproject,<br/>mid-merge or mid-rebase, or HEAD already records the gitlink
    Op->>Top: home push
    Top->>Rem: push submodules, then the parent
    Note over Top: parent pre-push exits 1 when a pushed gitlink<br/>commit is on no remote, or it cannot check it
```

## Terminal stack

| Layer       | Source                                                                                | Owns                                                  |
| ----------- | ------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Desktop     | [AeroSpace](../dot_config/aerospace/aerospace.toml)                                   | Desktop shortcuts, read before the terminal           |
| Terminal    | [Ghostty](../dot_config/ghostty/config.ghostty)                                       | Rendering, native selection, scrollback, key rewrites |
| Multiplexer | [tmux](../dot_config/tmux/tmux.conf), [keybindings](../dot_config/tmux/keybinds.conf) | Sessions, panes, popups, `C-Space` prefix bindings    |
| Shell       | [zsh](../dot_config/exact_zsh/dot_zshrc)                                              | Emacs editing, completions, history                   |
| Editor      | [Neovim](../dot_config/nvim/)                                                         | Local Lua config and explicit packages                |
| Editor, GUI | [Zed](../dot_config/zed/keymap.json)                                                  | Vim mode; `jj`, `jk`, `kj` and `kk` leave insert mode |

```mermaid
flowchart TD
    D["AeroSpace<br/>desktop shortcuts, read first"] --> T["Ghostty<br/>rendering, selection, scrollback, key rewrites"]
    T --> X["tmux<br/>sessions, panes, popups, C-Space prefix"]
    X --> Z["zsh<br/>emacs editing, completions, history"]
    Z --> E["Neovim<br/>local Lua config, explicit packages"]
    Zed["Zed, GUI editor<br/>vim mode"]
```

tmux keeps the vanilla 3.8 keys and has no root binding, so every Alt key reaches zsh and Neovim. Its additions sit behind the `C-Space` prefix: `h/j/k/l` select a pane, `Tab` opens a floating shell in the pane's folder, `o` the switcher, `g` lazygit, `r` the reader, `e` the URL picker and `A` the actions menu (park, unpark, break, sync panes, reload). Before you assign a key, check `ghostty +list-keybinds`, `tmux list-keys -T prefix` and `bindkey`.

Ghostty rewrites Ctrl+Shift+W/E/A/S to ESC and the control byte. The pane receives `M-C-w/e/a/s`: zsh binds them, and Neovim maps them back to Ctrl+W/E/A/S ([keymaps.lua](../dot_config/nvim/lua/config/keymaps.lua)).

tmux adds client `extkeys` when Ghostty answers XTVERSION. Without that answer, for example over SSH or in nested tmux, the client stays in legacy mode. Check the client features, not only `extended-keys`.

The tmux + Ghostty side and the Rex side share no code: no tmux or Ghostty file calls Rex, and no Rex file calls a tmux script. A similar feature has its own implementation on each side.

```mermaid
flowchart LR
    subgraph TG["Ghostty + tmux side"]
        direction TB
        g1["Ghostty, tmux scripts and pickers"]
    end
    subgraph RX["Rex side"]
        direction TB
        r1["Rex Lua modules<br/>rex.action, rex.ui.pick, rex.exec"] --> r2["dot_config/rex/bin helpers"]
    end
    B[("switcher bookmarks<br/>$XDG_STATE_HOME/switcher/bookmarks<br/>shared data only")]
    TG <-->|"own code reads and writes"| B
    RX <-->|"own code reads and writes"| B
```

Keep the Ghostty shell-integration feature `path` enabled. Mouse drag selects in tmux. Shift+drag selects in the terminal.

### zsh startup and PATH

- `~/.zshenv` sets `ZDOTDIR` and sources `.config/zsh/.zshenv`. `.zprofile` reapplies PATH after macOS `path_helper`.
- [path.zsh](../dot_config/exact_zsh/path.zsh) prepends in order, so the last prepend wins. [dot_bashrc](../dot_bashrc) carries the fnm prepend too. Keep the two in sync. A GUI process reads no shell startup file and needs its own PATH.
- Keep the `.zshrc` order. fzf-tab loads after compinit and before highlighting and autosuggestions. Atuin loads after fzf and owns Ctrl+R. `bind_ai_resume = false` keeps Ctrl+T for fzf, and `.zshrc` binds Atuin threads to Ctrl+G. An interactive `.bashrc` loads Atuin too.
- `plugins.lock` records the repository and commit of each plugin. A missing plugin clones at that commit. `zsh-plugin-update` records new pins. Capture the lock after it.
- `rebuild-completions` handles a provider content change. `update-completions` regenerates the gh, op, wrangler and cf providers. Run it after you upgrade those tools.
- chezmoi keeps its packaged `_chezmoi` completion with `completion.custom = false`.
- Ctrl+T replaces the shell argument at the cursor and respects Git ignores. `<C-g>` includes the ignored entries for that call.
- `.zshrc` and `.bashrc` load the worktrunk wrapper with `wt config shell init`. Do not run `wt config shell install`, because it writes the deployed files. An agent shell does not load the wrapper, so `wt switch` cannot change its directory there.
- Keep `DIRENV_LOG_FORMAT` exported above the direnv hook.
- Test Ctrl+L in zsh after an Oh My Posh update. It clears the screen and redraws the shell prompt.

### tmux and pickers

- A tmux test server needs a unique `-L` or `-S` on every command, including subprocesses. See [MAINTENANCE.md](MAINTENANCE.md#terminal-stack).
- [theme.conf](../dot_config/tmux/theme.conf) owns the palette and the menu options. Use IDs for menu targets.
- Use tmux `-N` notes for binding descriptions. [keys](../exact_dot_bin/executable_keys) reads tool reports at runtime.
- State the fzf options at each popup call. An inherited `FZF_DEFAULT_OPTS` can change height or truncation.
- [Switcher](../dot_config/tmux/scripts/executable_switcher) is a Bun script, so `bun` must be on the tmux server `PATH`. Its bookmarks are in `$XDG_STATE_HOME/switcher/bookmarks`, one absolute directory per line, unmanaged.
- [reader.sh](../dot_config/tmux/scripts/executable_reader.sh) and [mdr](../exact_dot_bin/executable_mdr) share actions but keep separate fzf bindings. Update both together.
- [input-lib.sh](../dot_config/tmux/scripts/input-lib.sh) needs Homebrew Bash.
- A tmux reload does not clear a removed binding or option. Unbind or unset it explicitly.
- Each script binding calls [run.sh](../dot_config/tmux/scripts/executable_run.sh). It logs child output to `$XDG_STATE_HOME/tmux/<name>.log` and always exits 0 with empty stdout. Without it, a `run-shell` that writes to stdout puts the pane in view mode.
- Add `-b` to `run-shell` only when the child opens a menu or a popup. Quote each format that becomes a shell word with `#{q:...}`.

### Neovim

Neovim 0.12+ loads [lua/config](../dot_config/nvim/lua/config/) directly. `vim.pack` installs the revisions in [nvim-pack-lock.json](../dot_config/nvim/nvim-pack-lock.json). Updates are manual: run `:lua vim.pack.update()`, review the updates, `:write` to accept, then `chezmoi re-add ~/.config/nvim/nvim-pack-lock.json`.

- Space is leader. Pause after pressing it for MiniClue hints. `Space Space` finds project files, `Space /` greps, and `Space e` toggles the tree. The tree stays closed at startup and closes when you open a file.
- `Space c f` opens a chezmoi source file without applying it on save. `gsa`, `gsd` and `gsr` keep the existing MiniSurround bindings. Catppuccin Mocha uses Ghostty's background.
- [formatting.lua](../dot_config/nvim/lua/config/formatting.lua) selects external formatters. Install the ones you use on `PATH`; existing Mason-installed binaries are usable without the Mason plugin. The config doesn't install or enable language servers.
- In a Rex pane, [session.lua](../dot_config/nvim/lua/config/session.lua) saves a session for the folder at start and at each write, when Neovim starts with no file or with a folder. It reports `nvim -S <file>` to Rex, so a Rex restart resumes Neovim. Rex trusts only the sessions in `~/.local/state/nvim/sessions` ([init.lua](../dot_config/rex/init.lua)).

### Rex

[dot_config/rex](../dot_config/rex/) holds the Rex terminal config. [init.lua](../dot_config/rex/init.lua) loads `lib.lua`, then one Lua module for each feature. [bin](../dot_config/rex/bin/) holds the helper scripts. `rex-open FILE[:LINE[:COL]]` opens the editor in a new tab of the current session. Outside Rex it runs the editor in place.

```mermaid
flowchart TD
    I["init.lua"] --> L["lib.lua"]
    I --> M["one Lua module per feature<br/>side, workspace, pickers, agents, beside, keys"]
    H["bin/ helper scripts<br/>rex-open, rex-ask, rex-popup"]
    C["apply: run_onchange_before_rex-config-check<br/>rex config check, stops on error"] --> D["apply: run_onchange_after_rex-defaults<br/>defaults write, themes merge, xterm-rex terminfo"]
    D --> RL["operator: rex config check && rex config reload"]
```

Rex and Ghostty with tmux are both daily terminals. Each Rex path in a shared file is behind one gate: `[[ $TERM_PROGRAM == rex && -n $REX_BLOCK && -z $TMUX ]]`. Outside the gate, zsh and `mdr` behave as before.

Rex features use the Rex SDK: `rex.action`, `rex.ui.pick`, `rex.ui.input`, `rex.exec` and the session and block API. A Rex file calls no tmux script and no shared picker script, and no tmux or Ghostty file calls Rex. The two sides can have different features. The switcher bookmarks file, `$XDG_STATE_HOME/switcher/bookmarks`, is shared data; each side reads and writes it with its own code.

- The Alt layer in [keys.lua](../dot_config/rex/keys.lua) has 22 keys: `Alt+H/J/K/L` move focus, `Alt+Shift+H/J/K/L` resize, `Alt+Tab` and `Alt+Shift+Tab` change the session, `Alt+[` and `Alt+]` go back and forward, `` Alt+` `` and `` Alt+Shift+` `` change the tab, `Alt+O` switcher, `Alt+G` git popup, `Alt+R` reader, `Alt+S` scratch drawer, `Alt+U` links, `Alt+A` next agent, `Alt+Shift+A` next waiting agent, `Alt+?` key list. Rex has no leader key. Use the command palette for the actions with no key, such as Agent Here, Ask About This Pane and Close Pane. `keys` does not list Rex keys; use `Alt+?`.

- [side.lua](../dot_config/rex/side.lua) holds the git popup, the reader popup and the scratch drawer. Each one is a Rex floating layer. A tab has its own git and reader popups; a session has one scratch drawer. The key on a focused popup minimizes it. `Alt+G` and `Alt+S` show a minimized popup again; `Alt+R` opens the picker. A minimized popup keeps running. `Alt+G` opens a new git popup when the tiled pane is in another repository. `Alt+S` in another tab moves the drawer to that tab.

- [beside.lua](../dot_config/rex/beside.lua) holds **Run Beside**. It runs a command in a split right of the pane, and the split keeps a shell after the command ends. Focus stays on the pane. In zsh, `beside <command>` does the same. To use a pipe or other shell syntax, give the command as one quoted word: `beside 'make | tee log'`.

- [pickers.lua](../dot_config/rex/pickers.lua) holds the pickers on `rex.ui.pick`: switcher, reader, links and keys. Each `rex.exec` adds `/opt/homebrew/bin` to `PATH`, because the Rex server has the launchd `PATH`.

- zsh reports a command that runs `REX_STATUS_MIN` seconds or more (default 15) as an OSC 7501 record. [rex.zsh](../dot_config/exact_zsh/rex.zsh) holds the skip lists: `REX_STATUS_SKIP`, `REX_STATUS_PAGER`, `REX_STATUS_REPL` and `REX_STATUS_AGENTS`.

- In a Rex pane, the zsh function `ssh` in [rex.zsh](../dot_config/exact_zsh/rex.zsh) tints the pane while ssh runs. It reads the host from `ssh -G` with the same arguments. A host that matches `REX_SSH_TINTS` (`ops-vm-*`) gets a red background, and any other host gets `REX_SSH_OTHER`. The color is OSC 11 on the terminal, and OSC 111 resets it when ssh ends. The Rex block method `set_theme` does not work for this, because it applies only for the client that owns the pane. `command ssh` and `env … ssh` get no tint.

- **Agent Here** starts Claude Code in a new pane. The managed hook gives it the text of `rex __internal session-start`. After a restart, Rex resumes the Claude Code session itself. Claude Code reports its own status to the pane (OSC 7501), which `Alt+Shift+A` reads.

- [run_onchange_before_rex-config-check.sh.tmpl](../run_onchange_before_rex-config-check.sh.tmpl) runs `rex config check` when a module changes and stops the apply on an error. Reload: [README.md](README.md#rex).

- [run_onchange_after_rex-defaults.sh.tmpl](../run_onchange_after_rex-defaults.sh.tmpl) writes the first value of each Rex app setting with `defaults write com.superlogical.rex`. It skips a key that the app already has, so a change in the app's Settings stays. It merges [custom-themes.json](../dot_config/rex/themes/custom-themes.json) into `Workspace.customThemes` by id and never deletes a theme. The same script installs the `xterm-rex` terminfo entry with `rex terminfo setup --entry-only`.

- The rig guard refuses input to a block on the live Rex server. An agent types only on a `-S` sandbox server under `/tmp`. `REX_SERVER` that does not answer makes `rex` use the live server. An explicit `-S` fails instead.

Check a change with `rex config check`, [tests/rex/sandbox.sh](../tests/rex/sandbox.sh) and [tests/rex/gate.sh](../tests/rex/gate.sh). The sandbox test starts its own server. [testkit.lua](../tests/rex/testkit.lua) adds the test actions to its copy of the config. [rex-guard.sh](../tests/rex/rex-guard.sh) refuses another server. Set `REX_GUARD_STRICT=1` to also refuse a call without `-S`. Put the checks for one feature in `tests/rex/cases/<feature>.sh`.

## Desktop

AeroSpace and SketchyBar share workspace names across `aerospace.toml`, `sketchybar/lua/items/spaces.lua` and the bracket in `sketchybarrc`. Update the three together. A GUI-launched rule script needs absolute executable paths. `ctrl-alt-w` runs `aeroplace layout`, which serializes layout changes with `lockf`. Keep `outer.bottom` scalar in the TOML, because `aeroplace` reads it with a line match.

Workspaces 2 and 5 tile side by side. Workspaces 1, 3 and 4 use the accordion root from `default-root-container-layout`. AeroSpace has no layout setting for one workspace, so the workspace rules and `ctrl-alt-shift-r` set the root of workspaces 2 and 5. Change the rules and the binding together.

Set AeroSpace `outer.bottom` to the bar height plus its bottom inset plus the window gap: `30 + 6 + 8 = 44`. Keep `background.height` and `corner_radius` the same in `sketchybarrc`, `lua/items/front_app.lua` and `lua/items/widgets.lua`. After a height or offset change, run `sketchybar --query bar` and check the screen geometry before you change the AeroSpace bottom gap.

## Claude Code

Claude Code owns its own kernel and runtime, separate from the Oh My Pi rig. The operator owns releases and infrastructure changes.

| Source                                                                              | Owns                                                                         |
| ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| [dot_claude/.settings.managed.json](../dot_claude/.settings.managed.json)           | Hook wiring, plugins, MCP declarations, settings                             |
| [mods/rig](../dot_claude/mods/rig/), [RIG.md](../dot_claude/RIG.md)                 | Rig mod: hooks, gates, guard, write approval, checks, open items, statusline |
| [dot_claude/CLAUDE.md](../dot_claude/CLAUDE.md), [rules](../dot_claude/rules/)      | Kernel and path-scoped instructions                                          |
| [shared](../dot_claude/shared/)                                                     | The pages that more than one agent uses                                      |
| [skills](../dot_claude/skills/)                                                     | Reusable work; the helper agents ship in the whetstone plugin                |
| [rtk config.toml](../Library/private_Application%20Support/private_rtk/config.toml) | RTK filters and hook exclusions; `git`, `rg` and `grep` are excluded         |

```mermaid
flowchart LR
    subgraph SRC["Source in dot_claude/ (private submodule)"]
        s1[".settings.managed.json<br/>hooks, plugins, MCP, settings"]
        s2["mods/rig + RIG.md<br/>hooks, gates, guard, checks, statusline"]
        s3["CLAUDE.md + rules/<br/>kernel, path-scoped instructions"]
        s4["skills/<br/>cmd- and rig- skills, and the rex vendor stub"]
    end
    SRC -->|"chezmoi apply"| RT["~/.claude runtime"]
    P["whetstone plugin<br/>helper agents"] --> RT
    RTK["rtk config.toml, in Library/<br/>RTK filters and hook exclusions<br/>git, rg, grep excluded"]
```

Probe the source and the runtime for model names, plugin revisions, tool inventories and rule thresholds. A configured key shows intent. The handler and its probe show behavior.

[MAINTENANCE.md](MAINTENANCE.md#choose-checks-for-your-change) selects the checks for a change. Each rig-guard check matches command text and needs `shfmt` to read shell syntax. The guard is not a sealed boundary.

### Rig behavior

- `dotfile_apply` applies named targets. A rig gate or hook needs the `rig` line of an approved session plan and a passed security review (see `dot_claude/RIG.md`). It asks in the question box only when a changed file is a rig file with a computed source, such as `modify_settings.json`, a secret or encrypted file, a git, shell, ssh or `wt` file, a file in `~/.bin`, or a run script. It also asks when a target changed since chezmoi last wrote it: the box names that target, and a Yes runs `chezmoi apply --force`. It refuses such a target when it cannot show the diff, or when the diff changes while the ask waits. The box shows no diff. It names the file that holds the diff. The rig shows and saves no diff of a secret file, or of a private or encrypted target. The operator's answer, or that plan, is the approval. `chezmoi apply <target>` run alone asks for every target.
- `ship` pushes a branch and opens its PR after one ask. A PR has a title only.
- The rig rescans unpushed commits at each main-session turn, after `git` or `gh` runs, and when a helper ends.
- A role helper gets its allowed shell commands at SubagentStart.

### Skills

A first-party skill is a folder in `dot_claude/skills/<name>/`. A plugin skill comes with its plugin. The third-party skills outside a plugin are the vendor skills `rex` and `ego-browser` ([SKILLS.md](SKILLS.md#vendor-skills)).

First-party skills have two prefixes. `cmd-` means the operator usually starts the skill. `rig-` means the model loads the skill on its own. [SKILLS.md](SKILLS.md) lists them and holds the order in which skills compose.

Frontmatter: `disallowed-tools` removes a tool. `allowed-tools` is advisory and does not (anthropics/claude-code#37683). Keep the trigger phrases disjoint across skills. Write a path with forward slashes. The `whetstone` plugin `skill-smith` lints the rest.

### Project instructions

Claude Code reads `AGENTS.md` only when no `CLAUDE.md` is in the folder or above it. In this repository, `CLAUDE.md` is a symlink that holds `AGENTS.md`. A global kernel is not a project file.

### Shared agent pages

`dot_agents/` links three pages into `~/.agents/`. Their text is in the private `dot_claude/shared/`, so this public repository holds only the links.

- `CORE.md`: the rules that every agent can import.
- `HABITS.md`: the work habits for Claude Code and Pi.
- `JOB.md`: the job steps that `rig-worktree` prints.

Do not add `~/.agents/AGENTS.md`: Oh My Pi loads that path by itself.

### Workspace

Each project has one workspace: `<repo>/.scratchpad/` of the main checkout when Git ignores it, else `~/.scratchpad/`. A linked worktree uses the workspace of its main checkout. A submodule is its own project.

| Name           | Holds                                                   |
| -------------- | ------------------------------------------------------- |
| `OPEN-WORK.md` | The open-work list                                      |
| `LINKED`       | Paths of related projects, one on each line             |
| `handoff/`     | `<date>-<slug>.md` handoffs                             |
| `tmp/`         | `<date>-<slug>/` scratch output and notes files         |
| `research/`    | Research reports                                        |
| `plans/`       | Plans, always in the project folder                     |
| `dossier/`     | Dossiers and their archive, owned by the dossier plugin |
| `_archive/`    | Moved files and closed rows                             |

```mermaid
flowchart TD
    W["Project workspace<br/>repo/.scratchpad/ if git ignores it, else ~/.scratchpad/"]
    W --- a["OPEN-WORK.md"]
    W --- b["LINKED"]
    W --- c["handoff/"]
    W --- d["tmp/"]
    W --- e["research/"]
    W --- f["plans/"]
    W --- g["dossier/"]
    W --- h["_archive/"]
    WT["Linked worktree"] -.->|"uses the workspace of"| W
    SM["Submodule"] -.->|"is its own project"| W2["Its own workspace"]
```

At `startup` and `clear`, the rig builds a status note from the workspace files and Git. With the dossier plugin, it takes the waiting and paused lines from `ds triage --json`, and a line whose `after O<N>` rows are not done goes on its own line. The note lists the handoffs, the lines in progress, the lines that wait on the operator, the paused lines and the unpushed work. It adds one line for each project in `LINKED`. If the note takes more than 2 seconds, the session starts with what is ready.

### Worktrees and RTK

A session starts in the main checkout and works in `wt` worktrees by full path. `worktree.bgIsolation` is `none`, and a background session does the same. After `EnterWorktree`, Claude Code refuses an edit to the main checkout. Branch form: `<type>/cc-<first 6 of session ID>-<topic>`.

```mermaid
flowchart LR
    M["Main checkout<br/>session starts here"] -->|"rig-worktree"| W["wt worktree<br/>type/cc-id6-topic"]
    W -->|"work, checks, review"| B["Branch"]
    B -->|"fast-forward land<br/>from main checkout"| D["Default branch"]
    B -->|"pull-request branch:<br/>push from worktree first"| PR["Pull request"]
```

A job goes back to the main checkout as a branch. A pull-request branch is pushed from its worktree first. A fast-forward to the default branch lands from the main checkout. `dot_claude/RIG.md`, "Land a job", holds the steps.

`dot_config/worktrunk/private_config.toml` sets `[merge] remove = false` and excludes `.scratchpad/` from `wt step copy-ignored`. The guard asks before a worktree removal through `wt` or `git` (`mods/rig/src/mutations.ts`). The `worktree_remove` tool asks only when `force` or `force_delete` would drop uncommitted files or unmerged commits.

`~/.claude/hooks/rtk-rewrite` is the only RTK command writer. It runs `rtk hook claude`. In the permission mode `auto` it writes nothing, because auto mode can deny a call that a hook rewrote. Keep argv in `rtk bypass`. `git`, `rg` and `grep` are excluded from the rewrite; `git` because the worktree check refuses a rewritten git command (rtk-ai/rtk#3864).

After `EnterWorktree`, the same check refuses a typed `!` command `git -C ~/<path>` (anthropics/claude-code#88550). Use an absolute path or `"$HOME/<path>"`. When Remote Control is connected, start the session with `--debug-file <path>` to read the refusal reason.

### Plugins, MCP and memory

- First-party plugin source is `~/DEV/rd/claude-code-plugins`. Resolve a deployed file from `installPath` in `~/.claude/plugins/installed_plugins.json`.
- A plugin hook runs outside the rig mod. Disable the plugin in `enabledPlugins` to stop it. Read the manifest and the hook registrations before you enable a plugin.
- The dossier plugin adds its triage note to the context at session start. The rig adds no hidden context to a prompt: its notice queue has a cap of 1,000 characters and nothing fills it.
- The worktrunk plugin `PermissionRequest` hook approves `EnterWorktree` outside the rig guard. This is an accepted gap.
- `settings.json.mcpServers` is canonical. [modify_private_dot_claude.json](../modify_private_dot_claude.json) merges that key into `~/.claude.json` and keeps the other state. When the key already matches, it returns the file byte for byte, so a rewrite by Claude Code does not show as drift in `chezmoi status`. Probe drift with `chezmoi-claude-doctor` check 4. Do not use `chezmoi diff ~/.claude.json`. Probe connectivity with `claude mcp list`.
- Cavemem is removed. Its data stays in `~/.cavemem` until the operator chooses a replacement.

### Rig metrics

[rig-metrics](../exact_dot_bin/executable_rig-metrics) reads the transcripts under `~/.claude/projects`, prints JSON and writes nothing. `rig-metrics [--until YYYY-MM-DD] [days]` prints two numbers for each ISO week of the window (30 days by default), and a total:

- `correctionsPer100`: operator corrections for each 100 operator messages. The `CORRECTION` pattern in the script lists the correction words.
- `refusalsPer100`: rig refusals for each 100 tool results. A refusal is a failed tool result that a hook, the guard or the permission layer wrote.

Probe sessions do not count.

The output also has a `cards` object: the approval cards that the operator saw in the window. It reads `~/.local/state/jev/asks.jsonl` and uses only the `ts` and `kind` of each line with `answer` equal to `ask`. It never reads or prints the `command` and `summary` fields. A missing file gives zero counts, and a broken line is skipped.

- `total`: the cards of the window. `perDay`: `total` divided by the days of the window, to one decimal.
- `days`: the count for each UTC date, the same date rule as the window. A day with no card is not listed.
- `areas`: the count for each area, largest first. The `AREAS` list in the script gives the order of the tests on `kind`, and the first match wins. A card with no kind is in `other`.

Check: [G1](MAINTENANCE.md#g1-rig-metrics).

### Job scripts

Six bun scripts in `~/.bin` do the mechanical steps of a job. Each prints its result on the first line, except maint-check, which prints one line per check. Exit 0 is done, 1 is a failure with a one-line reason, 2 needs the operator, and 3 still waits. ci-wait is the exception: it exits 4 for a run that waits for an approval, and 2 only for a failed `gh` call.

- [ci-wait](../exact_dot_bin/executable_ci-wait) waits for the CI runs of a pushed commit, or with `--run <id>[,<id>...]` for exactly those runs of the origin repo, whatever their event. `--help` prints the usage. The session starts it with `run_in_background`.
- [rig-worktree](../exact_dot_bin/executable_rig-worktree) names and makes the worktree of a job from the session ID. Below the path, it prints the job steps from `~/.agents/JOB.md` when that file exists.
- [rig-verify](../exact_dot_bin/executable_rig-verify) runs the M4 chain of the rig mod.
- [maint-check](../exact_dot_bin/executable_maint-check) `[<base>]` selects checks from the paths changed since `<base>` (default `main`), including those inside a submodule, by the `Paths` column of the first table of [MAINTENANCE.md](MAINTENANCE.md). It runs the checks that its `RUN_IT` list names and the backticked commands, and prints each other check or prose step as `BY HAND`. Exit 1 when a check fails.
- [chezmoi-preview](../exact_dot_bin/executable_chezmoi-preview) `<target>...` prints the source path, status and diff of each target, and never applies. It skips the diff when a source under the target is private or encrypted, and hides it when the rig's `secretPath` test matches a path in it or does not load. Exit 0 when all are clean, 1 for a change or an unmanaged target, 2 on a chezmoi error.
- [scratch-path](../exact_dot_bin/executable_scratch-path) prints the scratch folder for the current folder: the `.scratchpad` of the repo's main checkout when git ignores it there, else `~/.scratchpad`. It ports `scratchPlace` of `dot_claude/mods/rig/src/scratch.ts`.

The rig tool `mcp__rig__land` lands the branch (see `dot_claude/RIG.md`). Check: [G2](MAINTENANCE.md#g2-job-scripts).

## Oh My Pi

Homebrew owns the `omp` binary. The private `dot_omp/private_agent/.config.managed.yml` owns appearance, input, todo reminders, stop detection, and the disabled Advisor and built-in browser. `dot_omp/private_agent/modify_private_config.yml` merges those keys into the default profile's `~/.omp/agent/config.yml` on macOS. It leaves the existing file byte-for-byte unchanged when its settings already match.

The same private source deploys `mcp.json`, `extensions/atuin.ts`, and `extensions/todo-reminder.ts`, which hides incomplete-todo reminders in the transcript without changing the agent's reminders or the `/todo` panel. It also deploys `supervisor.md` and `extensions/supervisor.ts`: the prompt and tool guard for interactive main sessions, not headless runs. The guard also limits the tools of the `verify`, `luna` and `terra` workers. Four files under `agents/` set worker roles and defaults:

| Target      | Role                                     | Model default                     |
| ----------- | ---------------------------------------- | --------------------------------- |
| `sol.md`    | Targeted confirmation, edits, and checks | `openai-codex/gpt-6.2-sol:medium` |
| `verify.md` | Independent read-only review             | `openai-codex/gpt-6.3-astra:high` |
| `luna.md`   | Public link discovery                    | `openai-codex/gpt-6-luna:low`     |
| `terra.md`  | Read-only research and discovery         | `openai-codex/gpt-6.1-terra:low`  |

The private OMP profile also supplies the named modules under `extensions/rex/` for its native Rex integration. The dotfiles own the optional shell wrapper; the Rex app, CLI and skill remain vendor-owned. The operator owns terminal access and approval.

Native `~/.omp/agent/RULES.md` gives main sessions and workers shared [workspace rules](#workspace) and the [local delivery policy](README.md#omp-delivery). `~/.omp/agent/AGENTS.md` imports `~/.agents/CORE.md` into main sessions; workers do not get it, and `supervisor.md` leads where the two differ. OMP owns its worktree and commit workflow separately from the Claude Code rig. The operator authorizes jobs and retains approval of apply, push, and PR creation.

A project `.omp/agents` definition can shadow a same-named user worker. The table shows configured defaults, not the model or thinking level a run actually used. [O2](MAINTENANCE.md#o2-oh-my-pi-supervisor-and-workers) checks both.

For long runs, the register owns cross-session work and decisions; native `todo` owns a session-branch checklist. Its single active marker is focus, not the number of jobs running. Native `task` dispatch and its concurrency limit govern actual background execution, not todo order or a declared batch. Neither the restored checklist nor background results are a durable dependency scheduler, an approval record or proof an interrupted action took effect. See [long runs](README.md#long-runs) for the handoff procedure.

Worker defaults do not configure global model routing or sign in to a provider. Global routing, credentials, first-run or consent state, sessions, and installed plugins stay local. Neither `.omp` nor `agent` is an exact directory. `~/.agents/skills/rex/SKILL.md`, the Rex stub that `rex skill setup --agent pi` writes and that Pi, Codex and OpenCode read, is a link to `~/.claude/skills/rex/SKILL.md` (`dot_agents/skills/rex/symlink_SKILL.md`), so the doctor's refresh of the Claude copy covers it. See [daily use](README.md#oh-my-pi) for the capture loop and safe activation.

## Pi

The private `dot_pi/` submodule owns the Pi agent files that deploy to `~/.pi`: `RIG.md` and, under `agent/`, `AGENTS.md`, `mcp.json`, `agents/`, `extensions/`, `rules/` and `themes/`. `agent/modify_settings.json` merges the managed keys into `~/.pi/agent/settings.json` and keeps the keys that Pi writes itself, such as `deviceId` and the changelog versions. `agent/AGENTS.md.tmpl` puts the text of `CORE.md` and `HABITS.md` from `dot_claude/shared/` above Pi's own lines, because Pi has no import.

[.chezmoiignore](../.chezmoiignore) allows only those paths. The source does not own `auth.json`, `mcp-auth.json`, `models-store.json`, `sessions/`, `bin/`, `npm/`, `install/`, `pi-web-access/` or `skills/`: they hold credentials, caches and installed state. Capture a changed file with `chezmoi add`, commit in `dot_pi/`, then bump the gitlink (see [Private submodules](#private-submodules)).

## ego lite

ego lite is the default browser of Claude Code, Oh My Pi and Pi. Homebrew installs the app (cask `ego-lite`), and the app updates itself. Agents use it through the `ego-browser` command. The Claude and Pi rules set the default. Oh My Pi finds the skill in `~/.agents/skills`.

The app writes these items when it starts, and it has no setting to stop this ([citrolabs/ego-lite#428](https://github.com/citrolabs/ego-lite/issues/428)). It replaces other content at the skill paths, so do not put your own skill there.

| Item                                                                           | Effect                                                                                       |
| ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| `~/.claude/skills/ego-browser`, `~/.agents/skills/ego-browser`                 | The agents find the skill. Claude Code reads the first path. Oh My Pi and Pi read the second |
| `~/.codex/rules/default.rules`                                                 | Codex runs `ego-browser` with no ask                                                         |
| `~/.hermes/skills/ego-browser`, `~/.gemini/antigravity-cli/skills/ego-browser` | Hermes and Antigravity find the skill                                                        |
| `~/.local/bin/ego-browser`, `~/.local/share/ego`                               | The command and its links into the app                                                       |
| `~/.zshrc`                                                                     | One PATH line. zsh does not read this file, because `ZDOTDIR` is `~/.config/zsh`             |
| `~/Library/LaunchAgents/com.citrolabs.EgoUpdater.wake.plist`                   | The app updater, each hour                                                                   |

The app owns these items, and the source does not hold them. `agent-additions.txt` approves the Claude skill and the Codex rules file, so the doctor does not warn about them. The approval covers the whole Codex rules file: the doctor does not show a later rule in it.

## Operator tools

| Tool                                   | Purpose                                                                                                                                                                                     |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `chezmoi-claude-doctor`                | Diagnoses configuration and drift. `--rewake` writes warnings to `~/.claude/markers/doctor-warnings.txt`. On a new Claude Code version it re-tests the rig mod. See [M1](MAINTENANCE.md#m1) |
| `chezmoi-claude-bootstrap.sh`          | Installs runtime prerequisites. `--check`, `--only`, `--skip`                                                                                                                               |
| `claude-flag-audit.sh [days] [-v]`     | Lists safeguard `model_refusal_fallback` events in the Claude transcripts. The doctor calls it                                                                                              |
| `chezmoi-fixture-check.sh`             | Runs the S3 deployment fixture checks                                                                                                                                                       |
| `dotfiles-privatize.sh <dir> [--push]` | Moves a source directory to the private repo as branch `<dir>`. Without `--push` it prints the remaining commands                                                                           |
| `pkill`, `pgrep`                       | Refuses an option that follows the pattern                                                                                                                                                  |

The doctor warns about each agent addition that the source and [agent-additions.txt](agent-additions.txt) do not hold, and about a link in `~/.bin`, `~/.claude/skills` or `~/.agents/skills/rex` to a missing file. It runs at each new Claude Code session start, and the statusline shows the warning count. It detects an item after the write and does not block it. An edit to the approved list shows in `git status`, not as a warning.

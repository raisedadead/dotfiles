# Dotfiles

[chezmoi](https://www.chezmoi.io) manages my macOS configuration.

![A macOS desktop. Ghostty runs tmux with four panes: this README in glow, a Neovim buffer, the btm resource monitor, and fastfetch. A browser shows a GitHub profile.](docs/screenshot.png)

## Tool chain

| Concern    | Tools                                                                                                                                |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Deployment | [chezmoi](https://www.chezmoi.io), [age](https://age-encryption.org) encryption, [1Password](https://1password.com) for keys and SSH |
| Packages   | [Homebrew](https://brew.sh), from a separate [Brewfile repository](https://github.com/raisedadead/Brewfile)                          |
| Terminal   | [Ghostty](https://ghostty.org), [tmux](https://github.com/tmux/tmux), [zsh](https://www.zsh.org)                                     |
| Editor     | [Neovim](https://neovim.io) with [a small Lua config](dot_config/nvim/), [Zed](https://zed.dev)                                      |
| Desktop    | [AeroSpace](https://github.com/nikitabobko/AeroSpace), [SketchyBar](https://felixkratz.github.io/SketchyBar)                         |
| Agent      | [Claude Code](https://claude.com/claude-code), [Oh My Pi](https://omp.sh/), [Pi](docs/ARCHI.md#pi)                                   |

This public repository holds the shared configuration. `dot_claude/`, `dot_omp/` and `dot_pi/` are submodules of the private repository, each on its own branch. [Claude Code](docs/ARCHI.md#claude-code) and [Oh My Pi](docs/ARCHI.md#oh-my-pi) have separate rigs. Oh My Pi tracks the interactive supervisor and guards, worker definitions, MCP configuration, selected preferences, shared rules and its native Rex integration. [Pi](docs/ARCHI.md#pi) tracks its agent configuration.

```mermaid
flowchart LR
    P["Public repository<br/>shared configuration"] -->|"chezmoi apply"| H["$HOME"]
    P --- C["dot_claude/ submodule<br/>private, own branch"]
    P --- O["dot_omp/ submodule<br/>private, own branch"]
    P --- I["dot_pi/ submodule<br/>private, own branch"]
    C -->|"deploys to"| HC["~/.claude<br/>agent rig"]
    I -->|"deploys to"| HI["~/.pi<br/>agent configuration"]
    O -->|"deploys to"| HO["~/.omp<br/>supervisor, workers, rules, extensions and preferences"]
```

## Documents

| Task                                     | Read                                      |
| ---------------------------------------- | ----------------------------------------- |
| Install, edit, capture, or recover files | [Install and daily use](docs/README.md)   |
| Understand ownership and load order      | [How this setup works](docs/ARCHI.md)     |
| Validate a change or diagnose a problem  | [Maintenance checks](docs/MAINTENANCE.md) |
| Work on this repository with an agent    | [Project instructions](CLAUDE.md)         |

## License

ISC © 2017 Mrugesh Mohapatra

Some rig text is adapted from an MIT-licensed source. Read [Credits](docs/CREDITS.md).

# Dotfiles

Public chezmoi source: `~/.dotfiles`. It is the source of truth for this machine's configuration and for the Claude Code rig.

## Documents

- [docs/ARCHI.md](docs/ARCHI.md): ownership, load order, the agent rig, and the constraints. It is the main context for this project. Read it before a configuration change.
- [docs/MAINTENANCE.md](docs/MAINTENANCE.md): the checks. Its first table selects the checks for your change.
- [docs/SKILLS.md](docs/SKILLS.md): the order in which skills compose.
- [docs/README.md](docs/README.md): the install steps and the chezmoi commands for daily work.

## Rules

- After a change, run `maint-check`: it runs the maintenance checks that [docs/MAINTENANCE.md](docs/MAINTENANCE.md) selects for the changed paths, and prints each check to run by hand.
- When a change makes README.md or a docs/ page wrong, correct that page in the same change. Docs describe the current state, with the reason of a choice that looks wrong without it; git history holds past changes.
- Keep the three agents, Claude Code, Oh My Pi and Pi, consistent. A change to a rule of how to work follows [Shared agent pages](docs/ARCHI.md#shared-agent-pages): it reaches every agent, or the reply says which one it leaves out and why.
- Private directories, such as `dot_claude/`, are submodules of the private repository, one branch per directory. An agent changes only its own directory. `dot_claude/` needs an explicit request from the operator, also for Claude Code. So does the directory of another agent. A request for a rule of how to work is such a request for the three directories, for that rule only.
- The operator owns releases and infrastructure changes.

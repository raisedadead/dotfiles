# Skill composition

This document gives the order in which skills compose. The shared page `~/.agents/CORE.md` holds the rule that one skill leads.

A task has one driver. Every other skill is a reference: it gives a rubric that you read and apply. Do not use two drivers on one task.

Follow the order. A design skill that you read after the code exists can only criticise the code.

```mermaid
flowchart TD
    T["Task"] --> K{"Kind of task"}
    K -->|"Change behaviour"| B["whetstone:tdd-cycle drives<br/>live dossier: dossier:build"]
    K -->|"Change a design"| D["whetstone:codebase-design: module boundary moves<br/>whetstone:doubt-pass: costly to reverse<br/>whetstone:grill: several readings<br/>whetstone:prototype, whetstone:domain-modeling"]
    K -->|"Reduce complexity"| R["/simplify applies the fix,<br/>then tiger-style checks the column budget"]
    K -->|"Find a defect"| F["whetstone:diagnose drives<br/>web-perf: Core Web Vitals<br/>dossier:backprop: after the fix"]
    K -->|"Check a claim, write a report"| C["research-report, dossier:verify,<br/>html-report, skill-smith"]
    K -->|"Harden a boundary"| H["security-review"]
    K -->|"No recipe applies"| N["Do the work"]
    B --> B1["whetstone:anti-slop inside the driver's job<br/>(only on a JavaScript or TypeScript change)"]
    B --> B2["one whetstone:reviewer before push, every change"]
```

## Prefixes

`cmd-` means the operator usually starts the skill. `rig-` means the model loads the skill on its own. Neither prefix changes who can run it.

## First-party skills

- `cmd-status` reports where the work stands. It changes nothing.
- `cmd-triage` groups the open-work lines by topic, explains each line with proof, and asks the operator about one topic per turn.
- `cmd-continue` picks up the newest handoff or the next open-work line.
- `cmd-handoff` writes a handoff file for another session or person.
- `cmd-recall` finds what was done or decided before.
- `cmd-wrist-tap` halts the work after a deviation and forces a root-cause check.
- `cmd-refresh-plugins` updates the installed plugins.
- `cmd-watch-pane` watches a tmux or Rex pane.
- `cmd-audit-scratchpad` proposes a cleanup of `.scratchpad/`.
- `cmd-ghsa` drafts a freeCodeCamp security advisory.
- `rig-plan` writes a plan and gets it checked. For large work in a repo with `.scratchpad/dossier/`, `dossier:plan` drives the plan.
- `rig-cards` holds the command rules for a Run card and a card for a PR to merge.
- `rig-tailnet` holds the route to the work hosts and clusters.
- `rig-secrets` holds the steps for a 1Password item. Read it before the first `op` call.
- `rig-chezmoi` changes or repairs a chezmoi-managed file.
- `rig-docs` writes a manual in ASD-STE100.

## Vendor skills

- `rex` teaches the `rex` CLI. It is the stub that `rex skill setup` writes, and it has no prefix. Do not edit it: `rex skill status` reports a changed byte as `outdated`. When a Rex release ships a new stub, `chezmoi-claude-doctor` writes it over the source copy and warns until you commit it.
- `ego-browser` teaches the `ego-browser` CLI of ego lite, the default browser of the agents. It is a link into the app, so it changes with the app. See [ego lite](ARCHI.md#ego-lite).

## Change behaviour

1. `whetstone:tdd-cycle` drives. In a live dossier, `dossier:build` drives.
1. On a JavaScript or TypeScript change, `whetstone:anti-slop` runs inside the job of the skill that drives.
1. Run one `whetstone:reviewer` before the push. Run `/code-review` when the operator asks.

## Change a design

1. `whetstone:codebase-design` when the change moves a module boundary.
1. `whetstone:doubt-pass` when the decision is costly to reverse.
1. `whetstone:grill` when a request has several readings.
1. `whetstone:prototype` builds a throwaway version to answer a design question.
1. `whetstone:domain-modeling` owns the project terms, `GLOSSARY.md` and the ADRs.

## Reduce complexity

1. `/simplify` applies the fix.
1. `whetstone:tiger-style` checks the column budget last.

## Find a defect

1. `whetstone:diagnose` drives.
1. `cloudflare:web-perf` covers Core Web Vitals.
1. `dossier:backprop` follows the fix, when a new check prevents the recurrence.

## Check a claim or write a report

- `whetstone:research-report` runs the `verify-claims` workflow to check sourced claims.
- `dossier:verify` checks a version or other fact that can be stale.
- `whetstone:research-report` and `whetstone:html-report` write a report.
- `whetstone:skill-smith` lints a `SKILL.md`.

## Harden a boundary

Use `security-review` for authentication, user input, a webhook or a new dependency.

## Other plugin skills

- `worktrunk:*` covers the `wt` command.
- `cloudflare:*` covers Cloudflare products.
- `dossier:close` and `dossier:ship` end a dossier.
- `emil:*` covers UI work and Swift, except the visual design and copy of a page or site. Only the operator can start `ask-emil`, `review-animations`, `prototype`, `pick-ui-library` and `learn-taste`.
- `taste-skill:*` covers the visual design and copy of pages and sites. After you load the design skill, its Stop hook stays for the rest of the session. The hook checks a build only in a folder, or one or two folders below it, that holds `.taste-skill/build.json` or an open `.taste-skill/gate.json`.

For UI work, such as components, dashboards, motion, layout shift, mobile, stress tests and research, load the narrow `emil:*` skill for the task. If no narrow skill fits, load `emil:emil-design-eng`. It is the one driver for the look of a component or dashboard. For the visual design of a whole page or site, load `taste-skill:design-taste-frontend`. For its copy, load `taste-skill:taste-copywriting`. The operator can run `/emil:ask-emil` for a recommendation.

If no recipe applies, do the work.

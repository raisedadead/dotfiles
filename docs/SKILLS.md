# Skill composition

This page gives the order in which skills compose. `~/.claude/CLAUDE.md` holds the rule that one skill leads.

A task has one driver. Every other skill is a reference: it gives a rubric that you read and apply. Do not use two drivers on one task.

Follow the order. A design skill that you read after the code exists can only criticise the code.

## First-party skills

They are in `dot_claude/skills/`, and the description of each skill says what it does. Five need a note:

- `cmd-rig-reboot` drives the review of the rig across all agents. See [Rig review](ARCHI.md#rig-review).
- `cmd-plugins` drives each install or update of a plugin or an outside skill.
- `rig-plan` writes a plan and gets it checked. When the work needs more than one session, `dossier:plan` drives the plan.
- `rig-secrets` holds the steps for a 1Password item. Read it before the first `op` call.
- `web-guidance` reads the pinned web platform guides. See [Outside skills](ARCHI.md#outside-skills).

## Vendor skills

- `rex` is the stub that `rex skill setup` writes. Do not edit it: `rex skill status` reports a changed byte as `outdated`. When a Rex release ships a new stub, `chezmoi-claude-doctor` writes it over the source copy and warns until you commit it.
- `ego-browser` is a link into the ego lite app, so it changes with the app. See [ego lite](ARCHI.md#ego-lite).

## Change behaviour

1. Write the test first, as the Claude Code kernel says. In a live dossier, `dossier:build` drives.
1. On a JavaScript or TypeScript change, `whetstone:anti-slop` runs inside the job of the skill that drives.
1. Before landing, get the reviews that `~/.agents/JOB.md` names. Run `/code-review` when the operator asks.

## Change a design

1. `whetstone:codebase-design` when the change moves a module boundary.
1. `whetstone:doubt-pass` when the decision is costly to reverse.
1. `whetstone:grill` when a request has several readings.
1. `whetstone:prototype` when a throwaway version can answer the question.
1. `whetstone:domain-modeling` when a project term, `GLOSSARY.md` or an ADR changes.

## Reduce complexity

1. `/simplify` applies the fix.
1. `whetstone:tiger-style` checks the column budget last.

## Find a defect

1. `whetstone:diagnose` drives.
1. `cloudflare:web-perf` covers Core Web Vitals.
1. `dossier:backprop` follows the fix, when a new check prevents the recurrence.

## Check a claim or write a report

- `whetstone:research-report` writes a report and checks its claims with the `verify-claims` workflow. `whetstone:html-report` renders a report.
- For a fact check, `whetstone:gatherer` reads the source and the `verify-claims` workflow checks the claims.
- `whetstone:skill-smith` lints a `SKILL.md`.

## Harden a boundary

Use `security-review` for authentication, user input, a webhook or a new dependency.

## Other plugin skills

- `worktrunk:*` covers the `wt` command, and `cloudflare:*` covers Cloudflare products.
- `dossier:ship` lands a dossier, and `dossier:close` ends it. A check that waits for a trial does not hold it open: it is a dated line in the open-work list.
- For UI work, such as a component, a dashboard or motion, load the narrow `emil:*` skill. If none fits, load `emil:emil-design-eng`.
- For the visual design of a whole page or site, load `taste-skill:design-taste-frontend`. For its copy, load `taste-skill:taste-copywriting`.
- For a web platform feature in HTML, CSS or client-side JavaScript, `web-guidance` gives the facts beside the skill that drives. For a Chrome extension, load `chrome-extensions`.

If no recipe applies, do the work.

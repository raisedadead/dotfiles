#!/usr/bin/env bash
# step_* dispatch and helper functions are invoked indirectly — silence the
# whole-file SC2329 false positive.
# shellcheck shell=bash disable=SC2329

set -uo pipefail

PRIV_SOURCE="${PRIV_SOURCE:-$HOME/.dotfiles}"
SETTINGS="${SETTINGS:-$PRIV_SOURCE/dot_claude/.settings.managed.json}"

DIM=$'\e[0;90m'
GRN=$'\e[0;32m'
RED=$'\e[0;31m'
YLW=$'\e[0;33m'
BLD=$'\e[1m'
RST=$'\e[0m'

usage() {
	cat <<'HELP'
chezmoi-claude-bootstrap — fresh-machine setup for the Claude Code rig.

Run it after `chezmoi init --apply`. It does what chezmoi cannot: the MCP
merge and the plugins. A second run is safe.

Steps:
  1. mcp      chezmoi apply ~/.claude.json
  2. plugins  claude plugin install for each enabledPlugins entry
  3. verify   the doctor; an issue there makes the bootstrap fail

Usage:
  chezmoi-claude-bootstrap.sh              run all steps
  chezmoi-claude-bootstrap.sh --check      report missing pieces, no install
  chezmoi-claude-bootstrap.sh --skip NAME  skip a step (mcp|plugins|verify)
  chezmoi-claude-bootstrap.sh --only NAME  run only one step
HELP
}

CHECK_ONLY=0
SKIP=""
ONLY=""
while [[ $# -gt 0 ]]; do
	case "$1" in
	--check) CHECK_ONLY=1 ;;
	--skip)
		shift
		SKIP="$1"
		;;
	--only)
		shift
		ONLY="$1"
		;;
	--help | -h)
		usage
		exit 0
		;;
	*)
		printf '%sunknown arg:%s %s\n' "$RED" "$RST" "$1" >&2
		exit 2
		;;
	esac
	shift
done

p() { printf '%sbootstrap ·%s %s\n' "$DIM" "$RST" "$*"; }
ok() { printf '%sbootstrap ·%s %s%s%s\n' "$GRN" "$RST" "$GRN" "$*" "$RST"; }
warn() { printf '%sbootstrap ·%s %s%s%s\n' "$YLW" "$RST" "$YLW" "$*" "$RST"; }
err() { printf '%sbootstrap ·%s %s%s%s\n' "$RED" "$RST" "$RED" "$*" "$RST" >&2; }

skipped() {
	[[ "$SKIP" == "$1" ]] && return 0
	[[ -n "$ONLY" && "$ONLY" != "$1" ]] && return 0
	return 1
}

step_mcp() {
	if ! command -v chezmoi >/dev/null 2>&1; then
		warn "chezmoi missing — cannot reconcile MCP"
		return 1
	fi
	if ((CHECK_ONLY)); then
		if [[ ! -s "$HOME/.claude.json" ]]; then
			warn "MCP drift — run 'chezmoi apply ~/.claude.json'"
			return 1
		fi
		local want have
		local pick='if length == 1 and (.[0] | type) == "object" then .[0].mcpServers else error("not one object") end'
		if ! want=$(chezmoi cat "$HOME/.claude.json" 2>/dev/null | jq -S -s "$pick" 2>/dev/null) ||
			! have=$(jq -S -s "$pick" "$HOME/.claude.json" 2>/dev/null); then
			warn "cannot compare the MCP servers — check chezmoi and jq"
			return 1
		fi
		if [[ "$want" == "$have" ]]; then
			ok "MCP in sync"
			return 0
		fi
		warn "MCP drift — run 'chezmoi apply ~/.claude.json'"
		return 1
	fi
	if chezmoi apply "$HOME/.claude.json" >/dev/null 2>&1; then
		ok "MCP reconciled"
	else
		warn "chezmoi apply failed for ~/.claude.json"
		return 1
	fi
}

step_plugins() {
	if ! command -v jq >/dev/null 2>&1; then
		err "jq required to parse $SETTINGS"
		return 1
	fi
	if [[ ! -r "$SETTINGS" ]]; then
		warn "settings.json missing at $SETTINGS — skipping plugin install"
		return 0
	fi
	local enabled
	enabled=$(jq -r '(.enabledPlugins // {}) | to_entries[] | select(.value == true) | .key' "$SETTINGS" 2>/dev/null)
	if [[ -z "$enabled" ]]; then
		warn "no enabledPlugins entries"
		return 0
	fi
	if ! command -v claude >/dev/null 2>&1; then
		err "claude CLI not in PATH — install Claude Code first"
		return 1
	fi
	local installed
	installed=$(claude plugin list 2>/dev/null || true)

	local needed=0 p_id
	while IFS= read -r p_id; do
		[[ -z "$p_id" ]] && continue
		if printf '%s\n' "$installed" | grep -q "❯ ${p_id}"; then
			ok "plugin '$p_id' present"
			continue
		fi
		needed=$((needed + 1))
		if ((CHECK_ONLY)); then
			warn "plugin '$p_id' missing — run 'claude plugin install $p_id'"
			continue
		fi
		p "installing plugin '$p_id'…"
		claude plugin install "$p_id" || {
			err "claude plugin install $p_id failed"
			return 1
		}
	done <<<"$enabled"
	((needed == 0)) && ok "all plugins enabled"
}

step_verify() {
	local doctor="$HOME/.bin/chezmoi-claude-doctor"
	if [[ ! -x "$doctor" ]]; then
		warn "doctor missing at $doctor — skipping verify"
		return 1
	fi
	p "running doctor…"
	"$doctor" || {
		err "doctor reported drift — review above"
		return 1
	}
	ok "doctor: no issues; read any WARN lines above"
}

main() {
	local mode=install
	((CHECK_ONLY)) && mode=check-only
	printf '\n%sChezmoi Claude bootstrap%s%s — %s\n\n' "$BLD" "$RST" "$DIM" "$mode"
	printf "%s\n\n" "${RST}"

	local rc=0
	for step in mcp plugins verify; do
		if skipped "$step"; then
			printf '%sbootstrap ·%s skip %s\n' "$DIM" "$RST" "$step"
			continue
		fi
		printf '\n%s── %s%s\n' "$BLD" "$step" "$RST"
		"step_$step" || rc=1
	done

	printf '\n'
	if ((rc == 0)); then
		ok "bootstrap complete"
	else
		err "bootstrap had failures — review above"
	fi
	return "$rc"
}

main
exit $?

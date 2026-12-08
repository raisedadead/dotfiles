# shellcheck shell=bash disable=SC2154
NV=$(command -v nvim)
NVINIT="$REPO/dot_config/nvim/lua/config/session.lua"
RSB=$(cd "$SB" && pwd -P)
mkdir -p "$SB/my proj" "$SB/other" "$SB/away"
N=$(R new --json nvimt --cwd "$SB/my proj" -- sh -c 'exec sleep 300' | jq -r .session_id)
sleep 0.5
nvim_in() {
	local dir=$1 state=$2
	shift 2
	R split -s "$N" --cwd "$dir" --json -- env XDG_STATE_HOME="$state" "$@" | jq -r '.block_ids[0]'
}
nrecords() {
	local q
	q=$(jq -cn --arg s "$N" --arg b "$1" '{session_id: $s, block_id: $b, method: "program_resume_records", args: {}}')
	R api call -s "$N" block.method "$q"
}
SESSIONS="$SB/state-home/nvim/sessions"
saved() { find "$1" -name '*.vim' 2>/dev/null | wc -l | tr -d ' '; }
one_saved() { [[ "$(saved "$1")" == 1 ]]; }
trusted_file() {
	nrecords "$1" | jq -r '[.records[]? | select(.trusted == true and .command[0:2] == ["nvim", "-S"])][0].command[2] // empty'
}
untrusted_nvim() {
	nrecords "$1" | jq -e '[.records[]? | select(.program == "nvim" and .trusted != true)] | length > 0' >/dev/null
}
no_records() { nrecords "$1" | jq -e '[.records[]?] | length == 0' >/dev/null; }

runs_nvim() {
	local q
	q=$(jq -cn --arg s "$N" --arg b "$1" '{session_id: $s, block_id: $b, method: "process", args: {}}')
	[[ "$(R api call -s "$N" block.method "$q" | jq -r '.foreground.name // empty')" == nvim ]]
}

n1=$(nvim_in "$SB/my proj" "$SB/state-home" "$NV" -u "$NVINIT" -c 'terminal echo rexterm')
check "nvim in a folder with spaces saves its session" until5 one_saved "$SESSIONS"
no_term() { ! grep -q 'term://' "$SESSIONS"/*.vim; }
check "the session does not restart a terminal command" no_term
has_trusted() { [[ "$(trusted_file "$n1")" == "$SESSIONS"/*.vim ]]; }
check "Rex trusts nvim's session report" until5 has_trusted
restores() {
	local file
	file=$(trusted_file "$n1")
	[[ -f "$file" ]] && [[ "$(cd / && "$NV" --headless --clean -S "$file" \
		-c 'lua io.stdout:write(vim.fn.getcwd())' -c qa 2>&1)" == "$RSB/my proj" ]]
}
check "the trusted command restores nvim in its folder" restores

n2=$(nvim_in "$SB/other" "$SB/state-home" env -u OSC7577_TOKEN "$NV" -u "$NVINIT")
check "nvim with no resume token starts" until5 runs_nvim "$n2"
sleep 1
check "nvim with no resume token saves no session" one_saved "$SESSIONS"
check "nvim with no resume token reports nothing" no_records "$n2"

n3=$(nvim_in "$SB/other" "$SB/state-home" "$NV" -u "$NVINIT" "$SB/other/COMMIT_EDITMSG")
check "nvim on a file starts" until5 runs_nvim "$n3"
sleep 1
check "nvim opened on a file saves no session" one_saved "$SESSIONS"

n4=$(nvim_in "$SB/away" "$SB/away-state" "$NV" -u "$NVINIT")
check "a session outside the trusted folder is saved" until5 one_saved "$SB/away-state"
check "Rex does not trust a session outside its folder" until5 untrusted_nvim "$n4"
if ! has_trusted || ! untrusted_nvim "$n4"; then
	printf 'nvim: records %s | %s\n' "$(nrecords "$n1" | jq -c .)" "$(nrecords "$n4" | jq -c .)"
fi
R block close -s "$N" "$n1" "$n2" "$n3" "$n4" >/dev/null 2>&1 || true

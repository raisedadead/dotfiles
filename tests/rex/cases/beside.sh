# shellcheck shell=bash disable=SC2154
B=$(R new --json bes --cwd "$SB" -- zsh -f -i | jq -r .session_id)
bA=$(R api call -s "$B" session.list_blocks | jq -r '.blocks[0].block_id')
sleep 0.5
bes() { R "do" -s "$B" --json run_beside "$@" 2>/dev/null | jq -r '"\(.state) \(.block_id)"' || true; }
bscreen() { grep -qF "$2" <<<"$(R capture -s "$B" -b "$1" 2>/dev/null)"; }
b_focus() {
	R api call -s "$B" session.view |
		jq -r '.active_window_id as $a | .windows[] | select(.window_id == $a) | .focused_block_id'
}
label_of() { blocks "$B" | awk -v i="$1" '$3 == i { print $1 }'; }

s=$(bes "cmd=echo beside-out; false")
b1=${s#* }
check "run_beside opens a tiled split labelled beside" \
	test "${s% *} $(label_of "$b1") $(layer_kind "$B" "$b1")" = "created beside tiled"
check "the beside split shows the command's output" until5 bscreen "$b1" beside-out
check "run_beside leaves focus on the pane it ran from" test "$(b_focus)" = "$bA"
sleep 1
[[ -z "$b1" ]] || R send -s "$B" -b "$b1" 'echo still-here'$'\n' >/dev/null
kept_shell() { [[ -n "$b1" ]] && bscreen "$b1" still-here; }
check "a failed command leaves a shell in the beside split" until5 kept_shell

check "run_beside with no command and no app says why" \
	said "$B" 'no answer to "Run Beside": no_client' run_beside
check "run_beside with an empty command opens nothing" \
	test "$(R "do" -s "$B" --json run_beside 'cmd=  ' | jq -r .state)" = empty

f=$(R "do" -s "$B" --json t_restored label=other | jq -r .block_id)
s=$(R "do" -s "$B" -b "$f" --json run_beside cmd=true 2>/dev/null | jq -r .block_id)
check "run_beside from a float splits the tiled pane" test "$(layer_kind "$B" "$s")" = tiled
R block close -s "$B" "$f" "$s" "$b1" >/dev/null 2>&1 || true

n_beside() { blocks "$B" | grep -c '^beside ' || true; }
R send -s "$B" -b "$bA" "PATH='$(dirname "$REXCLI")':\$PATH; source '$REPO/dot_config/exact_zsh/rex.zsh'"$'\n' >/dev/null
sleep 0.5
R send -s "$B" -b "$bA" 'beside echo word-out'$'\n' >/dev/null
one_beside() { [[ "$(n_beside)" == 1 ]]; }
check "the zsh word beside opens a beside split" until5 one_beside
wb=$(blocks "$B" | awk '$1 == "beside" { print $3 }')
check "the zsh word passes the whole command" until5 bscreen "$wb" word-out
R block close -s "$B" "$wb" >/dev/null 2>&1 || true
R send -s "$B" -b "$bA" "beside printf '%s|' 'a b' 'c|d'"$'\n' >/dev/null
check "the zsh word keeps each quoted word whole" until5 one_beside
wb=$(blocks "$B" | awk '$1 == "beside" { print $3 }')
check "a quoted word with a space or a pipe arrives as one argument" until5 bscreen "$wb" 'a b|c|d|'
R block close -s "$B" "$wb" >/dev/null 2>&1 || true
R send -s "$B" -b "$bA" "beside 'echo one-word | tr a-z A-Z'"$'\n' >/dev/null
until5 one_beside || true
wb=$(blocks "$B" | awk '$1 == "beside" { print $3 }')
check "one quoted word still runs as shell syntax" until5 bscreen "$wb" ONE-WORD
R block close -s "$B" "$wb" >/dev/null 2>&1 || true
s=$(bes "cmd=echo comment-out # a note")
cm=${s#* }
sleep 1
[[ -z "$cm" ]] || R send -s "$B" -b "$cm" 'echo after-comment'$'\n' >/dev/null
kept_after_comment() { [[ -n "$cm" ]] && bscreen "$cm" after-comment; }
check "a command that ends in a comment still leaves a shell" until5 kept_after_comment

# shellcheck shell=bash disable=SC2154
mkdir -p "$SB/sw" "$SB/sw-other" "$SB/sw-mark"
git -C "$SB/sw" init -q
git -C "$SB/sw" -c user.name=t -c user.email=t@t commit -q --allow-empty -m init
git -C "$SB/sw" worktree add -q "$SB/sw-feat" -b feat
sw=$(cd "$SB/sw" && pwd -P)
swf=$(cd "$SB/sw-feat" && pwd -P)
X=$(R new --json swx --cwd "$SB/sw" -- zsh -f -i | jq -r .session_id)
Y=$(R new --json swy --cwd "$SB/sw-other" -- zsh -f -i | jq -r .session_id)
sleep 0.5
marks="$SB/state-home/switcher/bookmarks"
mkdir -p "$(dirname "$marks")"
cp "$marks" "$SB/marks.bak" 2>/dev/null || : >"$SB/marks.bak"
printf '%s\n%s\n' "$SB/sw-mark" "$HOME/Library" >"$marks"

rows=$(R "do" -s "$X" --json rows_switch)
row() { jq -c --arg i "$1" '[.rows[] | select(.id == $i)][0]' <<<"$rows"; }
field() { row "$1" | jq -r --arg f "$2" '.[$f] // ""'; }
other=$(cd "$SB/sw-other" && pwd -P)
check "a session row has the kind session" test "$(field "$Y" detail)" = session
check "a session row shows the folder of its focused pane" test "$(field "$Y" subtitle)" = "$other"
check "the worktree the pane is in shows current" \
	test "$(field "dir:$sw" detail)" = "worktree · current"
check "another worktree has the kind worktree" test "$(field "dir:$swf" detail)" = worktree
check "a bookmark row has the kind bookmark" test "$(field "dir:$SB/sw-mark" detail)" = bookmark
# shellcheck disable=SC2088
check "a path in the home folder starts with ~" test "$(field "dir:$HOME/Library" subtitle)" = '~/Library'
order() {
	jq -r '[.rows[].detail | split(" ")[0]]
		| reduce .[] as $k ([]; if (.[-1] // "") == $k then . else . + [$k] end)
		| join(" ")' <<<"$rows"
}
check "the rows come as sessions, worktrees, bookmarks, then folders" \
	grep -qE '^session worktree bookmark( folder)?$' <<<"$(order)"

cp "$SB/marks.bak" "$marks"

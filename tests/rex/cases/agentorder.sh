# shellcheck shell=bash

ord_agent() { printf '%s' "printf '\\033]7501;state=$1:app=claude-code\\a'; exec -a claude sleep 300"; }
o_json=$(R new --json order -- bash -c "$(ord_agent blocked)")
O=$(jq -r .session_id <<<"$o_json")
oa=$(jq -r '.initial_windows[0].block_ids[0]' <<<"$o_json")
o_split() { R split -s "$O" --json "$@" | jq -r '.block_ids[0]'; }
ob=$(o_split -b "$oa" --split=right -- bash -c "$(ord_agent blocked)")
oc=$(o_split -b "$oa" --split=below -- bash -c "$(ord_agent error)")
oe=$(o_split -b "$ob" --split=below -- bash -c "$(ord_agent "done")")
od=$(R window new -s "$O" --json tab2 -- bash -c "$(ord_agent blocked)" |
	jq -r '.block_ids[0] // .initial_block_ids[0] // empty')
os=$(o_split -b "$od" --split=right -- sh -c 'exec sleep 300')
oz=$(o_split -b "$os" --split=right -- bash -c \
	"printf '\033]7501;state=working:app=claude-code\a\033]7501;id=sub1:state=done:app=claude-code\a'; exec -a claude sleep 300")
sleep 0.5

hops() {
	local action=$1 at=$2 out='' r s
	for _ in $(seq "$3"); do
		r=$(R "do" -s "$O" -b "$at" --json "$action" 2>/dev/null || true)
		s=$(jq -r '.session_id // "x"' <<<"${r:-"{}"}")
		at=$(jq -r '.block_id // "x"' <<<"${r:-"{}"}")
		[[ "$s" == "$O" || "$s" == x ]] || at=other
		out+="$at "
		[[ "$at" == other || "$at" == x ]] && break
	done
	echo "$out"
}
check "next_agent goes in screen order: panes, then tabs, then the next session" \
	test "$(hops next_agent "$oa" 6)" = "$oc $ob $oe $od $oz other "
check "next_waiting goes in screen order and stops at a done agent" \
	test "$(hops next_waiting "$oa" 5)" = "$oc $ob $oe $od other "
from_od=$(hops next_waiting "$od" 1)
check "next_waiting skips a working agent whose subagent is done" \
	test "$from_od" = "other " -a -n "$oz"
check "next_agent from a shell goes to its own tab's agent first" \
	test "$(hops next_agent "$os" 1)" = "$od "
check "next_waiting from a shell goes to its own tab's waiting agent first" \
	test "$(hops next_waiting "$os" 1)" = "$od "
hop_says() {
	local out
	out=$(R "do" -s "$O" -b "$1" --json next_agent 2>&1 || true)
	grep -qF "\"block_id\": \"$2\"" <<<"$out" || return 2
	grep -q "not delivered" <<<"$out"
}
check "next_agent asks the app to show another tab" hop_says "$oe" "$od"
same_tab() {
	hop_says "$ob" "$oe"
	(($? == 1))
}
check "next_agent asks the app nothing in the same tab" same_tab
p_json=$(R new --json order2 -- bash -c "$(ord_agent blocked)")
P=$(jq -r .session_id <<<"$p_json")
pa=$(jq -r '.initial_windows[0].block_ids[0]' <<<"$p_json")
sleep 0.5
R api call session.move "$(jq -cn --arg s "$P" --arg o "$O" '{session_id: $s, before_session_id: $o}')" >/dev/null
moved_to=$(R "do" -s "$P" -b "$pa" --json next_agent 2>/dev/null | jq -r '.block_id // empty' || true)
check "next_agent follows the session order after a session moves" test "$moved_to" = "$oa"
R kill "$O" "$P" >/dev/null 2>&1 || true

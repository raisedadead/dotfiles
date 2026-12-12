# shellcheck shell=bash
# shellcheck disable=SC2154

quiet() {
	local out
	out=$(R "do" -s "$S" -b "$blocker" --json next_waiting 2>&1) || return 1
	[[ "$(jq -r .moved <<<"$out")" == false ]]
}
check "next_waiting does nothing when no other agent waits" quiet

k_work=$(split bash -c "printf '\033]7501;state=working:app=claude-code\a'; exec -a claude sleep 300")
k_codex=$(split bash -c "exec -a codex sleep 300")
k_shell=$(split sh -c 'exec sleep 300')
k_hidden=$(split bash -c "exec -a claude sleep 300")
sleep 0.5
R api call -s "$S" session.detach_block \
	"$(jq -cn --arg s "$S" --arg b "$k_hidden" '{session_id: $s, block_id: $b}')" >/dev/null

cycle() {
	local at=$1 out='' r n
	for n in $(seq "$2"); do
		r=$(R "do" -s "$S" -b "$at" --json next_agent 2>/dev/null || true)
		at=$(jq -r '.block_id // "x"' <<<"${r:-"{}"}")
		out+="$at "
		[[ ($n -gt 1 && "$at" == "$3") || "$at" == x ]] && break
	done
	echo "$out"
}
want=$(rotate_after "$plain" "$(on_screen "$agent" "$blocker" "$k_work" "$k_codex" "$plain")")
first=${want%% *}
seen=$(cycle "$plain" 10 "$first")
check "next_agent visits every agent pane in screen order, skips shells and detached panes, then wraps" \
	test "$seen" = "$want$first "

k_float=$(R "do" -s "$S" --json t_restored label=drawer:agent agent=claude | jq -r .block_id)
sleep 0.5
k_layer=$(R api call -s "$S" session.view | jq -r --arg b "$k_float" \
	'[.windows[].layers[] | select(any(.blocks[]; .block_id == $b)) | .layer_id][0]')
R api call -s "$S" session.set_layer_state \
	"$(jq -cn --arg s "$S" --arg l "$k_layer" '{session_id: $s, layer_id: $l, state: "minimized"}')" >/dev/null
float_order=$(rotate_after "$k_float" "$(on_screen "$agent" "$blocker" "$k_work" "$k_codex" "$k_float")")
before_float=${float_order% }
before_float=${before_float##* }
to_float=$(R "do" -s "$S" -b "$before_float" --json next_agent 2>/dev/null | jq -r '.block_id // empty')
check "next_agent goes to an agent in a minimized float" test "$to_float" = "$k_float"
check "next_agent shows that float again" test "$(layer_state "$S" "$k_float")" = normal

R block close -s "$S" "$k_float" "$k_work" "$k_codex" "$k_shell" "$k_hidden" >/dev/null 2>&1 || true

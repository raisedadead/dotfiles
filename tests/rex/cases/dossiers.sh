# shellcheck shell=bash disable=SC2154
# shellcheck source=tests/rex/app-helpers.sh
source "$REPO/tests/rex/app-helpers.sh"
z_label=popup:app:dossiers
dz_bin="$app_home/.cargo/bin/rex-dossiers"
rm -f "$dz_bin"
mkdir -p "$app_home/.bin" "$app_home/.local/bin"
printf '#!/bin/sh\n' >"$app_home/.bin/ds"
printf '#!/bin/sh\n' >"$app_home/.local/bin/claude"
chmod +x "$app_home/.bin/ds" "$app_home/.local/bin/claude"
app_config

dz_listed() { grep -q 'dossiers_toggle.*Toggle Dossiers' <<<"$(R actions)"; }
check "the palette has Toggle Dossiers" dz_listed
check "alt+d toggles the dossier app" grep -qE '^alt\+d +dossiers_toggle( |$)' <<<"$(R keymap)"

app_session doss
z_toggle() { app_key "$1" dossiers_toggle; }

check "Toggle Dossiers says when the app is not installed" \
	said "$Z" "rex-dossiers is not installed" -b "$zA" dossiers_toggle
check "a missing app opens no pane" test "$(z_count)" = 0

app_build rex-dossiers "printenv PATH >$SB/t/dossiers.path; command -v ds claude >$SB/t/dossiers.found"

z_toggle "$zA"
d=$(z_apps)
check "the app opens as a float with the focus" \
	test "$(layer_kind "$Z" "$d") $(z_bounds "$d") $(z_focus)" = "floating $float_bounds $d"
check "the app starts with --leave" until5 file_has "$SB/t/rex-dossiers.args" '^--leave$'
check "the app finds ds and claude on its PATH" \
	until5 file_has "$SB/t/dossiers.found" "$app_home/.local/bin/claude"
check "the app finds ds in the home bin" file_has "$SB/t/dossiers.found" "$app_home/.bin/ds"
check "the app gets Homebrew on PATH" file_has "$SB/t/dossiers.path" ':/opt/homebrew/bin:'
z_toggle "$d"
check "the key closes the app and focus goes back" \
	test "$(z_count) $(z_focus)" = "0 $zA"

R "do" -s "$Z" git_popup >/dev/null
zg=$(z_focus)
R api call -s "$Z" session.resize_layer \
	"$(z_layer "$zg" | jq -c '{layer_id, bounds: [0.5, 0.5, 0.45, 0.45]}')" >/dev/null
R "do" -s "$Z" git_popup >/dev/null
R focus -s "$Z" "$zA" >/dev/null
z_toggle "$zA"
d=$(z_apps)
check "the app takes the size and place the git float was left at" \
	test "$(z_bounds "$d")" = "[0.5,0.5,0.45,0.45]"
z_toggle "$d"
R block close -s "$Z" "$zg" >/dev/null

zB=$(z_split "$zA" right)
R focus -s "$Z" "$zA" >/dev/null
z_toggle "$zA"
d=$(z_apps)
R focus -s "$Z" "$zB" >/dev/null
z_toggle "$zB"
check "the key from another pane focuses the float, and opens no second one" \
	test "$(z_apps) $(z_focus)" = "$d $d"
z_toggle "$d"
check "the key on the float then closes it" test "$(z_count)" = 0

R zoom -s "$Z" "$zB" --on >/dev/null
z_toggle "$zB"
z_toggle "$(z_apps)"
check "closing the app gives back the zoom" test "$(z_focus_zoom)" = "$zB $zB"
rm -f "$SB/t/rex-dossiers.args"
z_toggle "$zB"
d=$(z_apps)
until5 test -e "$SB/t/rex-dossiers.args" || true
touch "$SB/t/rex-dossiers.leave"
check "an app that ends closes its float" until5 z_gone "$d"
zoomed_back() { [[ "$(z_focus_zoom)" == "$zB $zB" ]]; }
check "an app that ends gives back the focus and the zoom" until5 zoomed_back
R zoom -s "$Z" "$zB" --off >/dev/null
z_toggle "$zB"
d=$(z_apps)
R focus -s "$Z" "$zA" >/dev/null
touch "$SB/t/rex-dossiers.leave"
until5 z_gone "$d" || true
check "an app that ends keeps the target of a jump" test "$(z_count) $(z_focus)" = "0 $zA"

R "do" -s "$Z" drawer_scratch >/dev/null
zs=$(z_focus)
z_toggle "$zs"
d=$(z_apps)
check "from a float, the app floats over it" \
	test "$(layer_kind "$Z" "$d") $(z_focus)" = "floating $d"
z_toggle "$d"
check "closing the app gives the focus back to that float" \
	test "$(layer_state "$Z" "$zs") $(z_focus)" = "normal $zs"
R block close -s "$Z" "$zs" >/dev/null

R focus -s "$Z" "$zA" >/dev/null
z_toggle "$zA"
d=$(z_apps)
R api call -s "$Z" session.set_layer_state \
	"$(z_layer "$d" | jq -c --arg s "$Z" '{session_id: $s, layer_id, state: "minimized"}')" >/dev/null
R focus -s "$Z" "$zA" >/dev/null
z_toggle "$zA"
check "the key shows a minimized app float with the focus" \
	test "$(layer_state "$Z" "$d") $(z_focus)" = "normal $d"
R "do" -s "$Z" -b "$d" close_pane >/dev/null
check "close_pane closes the app float without a question" z_gone "$d"

R focus -s "$Z" "$zA" >/dev/null
z_toggle "$zA"
d1=$(z_apps)
R api call -s "$Z" session.new_window "$(jq -cn --arg s "$Z" '{session_id: $s, focus: true,
	layout: {block: {flavor: "com.superlogical.terminal.shell",
	options: {command: ["sh", "-c", "exec sleep 300"]}}}}')" >/dev/null
zT=$(z_focus)
z_toggle "$zT"
check "each tab has its own app" test "$(z_count)" = 2
z_toggle "$(z_focus)"
check "the key closes only this tab's app" test "$(z_apps)" = "$d1"
R focus -s "$Z" "$d1" >/dev/null
z_toggle "$d1"

o=$(z_restored)
R focus -s "$Z" "$zA" >/dev/null
z_toggle "$zA"
d=$(z_apps)
check "a pane restored as a bare shell is replaced by the app" \
	test "$(z_count) $([[ "$d" != "$o" ]] && echo new) $(z_focus)" = "1 new $d"
R "do" -s "$Z" agents_resume >/dev/null
check "agents_resume leaves a live app float open" test "$(z_apps)" = "$d"
z_toggle "$d"
o=$(z_restored)
R "do" -s "$Z" agents_resume >/dev/null
check "agents_resume closes a restored app pane" until5 no_label "$Z" popup:app:dossiers

o=$(z_restored)
z_busy() { ! z_orphan "$o"; }
R send -s "$Z" -b "$o" "sleep 300"$'\n' >/dev/null
check "the restored pane runs a program" until5 z_busy
R focus -s "$Z" "$zA" >/dev/null
z_toggle "$zA"
check "the key keeps a restored pane that runs a program, and focuses it" \
	test "$(z_apps) $(z_focus)" = "$o $o"
R block close -s "$Z" "$o" >/dev/null 2>&1 || true

z_fg() {
	R api call -s "$Z" block.method "$(jq -cn --arg s "$Z" --arg b "$1" \
		'{session_id: $s, block_id: $b, method: "process", args: {}}')" | jq -r '.foreground.name'
}
z_runs() { [[ "$(z_fg "$o")" == "$1" ]]; }
o=$(z_restored)
R send -s "$Z" -b "$o" "exec zsh -f"$'\n' >/dev/null
sleep 1
R send -s "$Z" -b "$o" "sleep 300"$'\n' >/dev/null
check "the replaced shell runs a program" until5 z_runs sleep
R focus -s "$Z" "$zA" >/dev/null
z_toggle "$zA"
check "the key keeps a program under a replaced shell, and focuses it" \
	test "$(z_apps) $(z_focus)" = "$o $o"
R block close -s "$Z" "$o" >/dev/null 2>&1 || true

z_no_login() {
	R api call -s "$Z" session.new_layer "$(jq -cn --arg s "$Z" --arg l "$z_label" \
		'{session_id: $s, focus: true, bounds: [0.2, 0.2, 0.5, 0.5], layout: {block: {label: $l,
		flavor: "com.superlogical.terminal.shell", options: {login: false}}}}')" | jq -r '.block_ids[0]'
}
R focus -s "$Z" "$zA" >/dev/null
o=$(z_no_login)
until5 z_runs zsh || true
sleep 1
z_toggle "$o"
d=$(z_apps)
check "a float restored with no login is replaced by the app" \
	test "$(z_count) $([[ "$d" != "$o" ]] && echo new) $(z_focus)" = "1 new $d"
z_toggle "$d"

o=$(z_no_login)
until5 z_runs zsh || true
sleep 1
R "do" -s "$Z" agents_resume >/dev/null
check "agents_resume closes an app float restored with no login" until5 no_label "$Z" "$z_label"

R kill -s "$Z" >/dev/null 2>&1 || true
app_restore

# shellcheck shell=bash disable=SC2154
# shellcheck source=tests/rex/app-helpers.sh
source "$REPO/tests/rex/app-helpers.sh"
z_label=popup:app:map
rm -f "$app_home/.cargo/bin/rex-map"
app_config

mz_listed() { grep -q 'map_toggle.*Toggle Activity Map' <<<"$(R actions)"; }
check "the palette has Toggle Activity Map" mz_listed
check "alt+m toggles the activity map" grep -qE '^alt\+m +map_toggle( |$)' <<<"$(R keymap)"

app_session map
m_toggle() { app_key "$1" map_toggle; }
d_toggle() { app_key "$1" dossiers_toggle; }
both() { echo "$(z_labelled popup:app:dossiers)|$(z_labelled popup:app:map)"; }

check "Toggle Activity Map says when the app is not installed" \
	said "$Z" "rex-map is not installed: $app_home/.cargo/bin/rex-map" -b "$zA" map_toggle
check "a missing activity map opens no pane" test "$(z_count)" = 0

app_build rex-map
app_build rex-dossiers

z_split "$zA" right >/dev/null
R focus -s "$Z" "$zA" >/dev/null
m_toggle "$zA"
m=$(z_apps)
check "the activity map floats over the tab with the focus" \
	test "$(layer_kind "$Z" "$m") $(z_bounds "$m") $(z_focus)" = "floating $float_bounds $m"
check "the activity map starts with --leave" until5 file_has "$SB/t/rex-map.args" '^--leave$'
m_toggle "$m"
check "the key closes the activity map and focus goes back" \
	test "$(z_count) $(z_focus)" = "0 $zA"

d_toggle "$zA"
d=$(z_labelled popup:app:dossiers)
m_toggle "$d"
m=$(z_apps)
z_front() {
	zview | jq -r '.active_window_id as $a | .windows[]
		| select(.window_id == $a) | .layers[-1].blocks[0].block_id'
}
check "the map floats over the dossier app" \
	test "$(both) $(z_focus) $(z_front)" = "$d|$m $m $m"
m_toggle "$m"
check "the map key closes only the map and focus goes back" test "$(both) $(z_focus)" = "$d| $d"
m_toggle "$d"
m=$(z_apps)
d_toggle "$m"
check "the dossier key focuses the dossier app behind the map" \
	test "$(both) $(z_focus)" = "$d|$m $d"
check "the focused dossier app comes to the front" test "$(z_front)" = "$d"
d_toggle "$d"
check "a second press closes only the dossier app" test "$(both)" = "|$m"
R focus -s "$Z" "$m" >/dev/null
m_toggle "$m"
check "both keys leave no app pane" test "$(both)" = "|"

o=$(z_restored)
R focus -s "$Z" "$zA" >/dev/null
m_toggle "$zA"
m=$(z_apps)
check "a restored bare shell is replaced by the activity map" \
	test "$(z_count) $([[ "$m" != "$o" ]] && echo new) $(z_focus)" = "1 new $m"
m_toggle "$m"
o=$(z_restored)
R "do" -s "$Z" agents_resume >/dev/null
check "agents_resume closes a restored activity map pane" until5 no_label "$Z" popup:app:map

R kill -s "$Z" >/dev/null 2>&1 || true
app_restore

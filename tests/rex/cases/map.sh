# shellcheck shell=bash disable=SC2154
# shellcheck source=tests/rex/app-helpers.sh
source "$REPO/tests/rex/app-helpers.sh"
z_label=app:map
rm -f "$app_home/.cargo/bin/rex-map"
app_config

mz_listed() { grep -q 'map_toggle.*Toggle Activity Map' <<<"$(R actions)"; }
check "the palette has Toggle Activity Map" mz_listed
check "alt+m toggles the activity map" grep -qE '^alt\+m +map_toggle( |$)' <<<"$(R keymap)"

app_session map
m_toggle() { R "do" -s "$Z" -b "$1" map_toggle >/dev/null 2>&1 || true; }
d_toggle() { R "do" -s "$Z" -b "$1" dossiers_toggle >/dev/null 2>&1 || true; }
both() { echo "$(z_labelled app:dossiers)|$(z_labelled app:map)"; }

check "Toggle Activity Map says when the app is not installed" \
	said "$Z" "rex-map is not installed: $app_home/.cargo/bin/rex-map" -b "$zA" map_toggle
check "a missing activity map opens no pane" test "$(z_count)" = 0

app_build rex-map
app_build rex-dossiers

z_split "$zA" right >/dev/null
R focus -s "$Z" "$zA" >/dev/null
m_toggle "$zA"
m=$(z_apps)
check "the activity map takes the right third with the focus" \
	test "$(z_rect "$m") $(z_focus)" = "67 0 33 100 $m"
m_toggle "$m"
check "the key closes the activity map and focus goes back" \
	test "$(z_count) $(z_focus)" = "0 $zA"

d_toggle "$zA"
d=$(z_labelled app:dossiers)
m_toggle "$d"
m=$(z_apps)
check "beside the dossier app, the map takes the far right third" \
	test "$(both) $(z_rect "$m") $(z_focus)" = "$d|$m 67 0 33 100 $m"
m_toggle "$m"
check "the map key closes only the map" test "$(both) $(z_focus)" = "$d| $d"
m_toggle "$d"
m=$(z_apps)
d_toggle "$m"
check "the dossier key closes only the dossier app" test "$(both)" = "|$m"
d_toggle "$m"
d=$(z_labelled app:dossiers)
check "beside the map, the dossier app takes the far right third" \
	test "$(z_rect "$d") $(z_focus)" = "67 0 33 100 $d"
d_toggle "$d"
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
check "agents_resume closes a restored activity map pane" until5 no_label "$Z" app:map

R kill -s "$Z" >/dev/null 2>&1 || true
app_restore

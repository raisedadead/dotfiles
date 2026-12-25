# shellcheck shell=bash disable=SC2154
dz_home="$SB/dzhome"
dz_bin="$dz_home/.cargo/bin/rex-dossiers"
mkdir -p "${dz_bin%/*}" "$dz_home/.bin" "$dz_home/.local/bin"
printf '#!/bin/sh\n' >"$dz_home/.bin/ds"
printf '#!/bin/sh\n' >"$dz_home/.local/bin/claude"
chmod +x "$dz_home/.bin/ds" "$dz_home/.local/bin/claude"

{
	printf 'local os = setmetatable({ getenv = function(k) if k == "HOME" then return "%s" end ' "$dz_home"
	printf 'return os.getenv(k) end }, { __index = os })\n'
	cat "$SRC/dossiers.lua"
} >"$SB/cfg/dossiers.lua"
R config reload >/dev/null

dz_listed() { grep -q 'dossiers_toggle.*Toggle Dossiers' <<<"$(R actions)"; }
check "the palette has Toggle Dossiers" dz_listed
check "alt+d toggles the dossier app" grep -qE '^alt\+d +dossiers_toggle( |$)' <<<"$(R keymap)"

Z=$(R new --json doss -- sh -c 'exec sleep 300' | jq -r .session_id)
zA=$(R api call -s "$Z" session.list_blocks | jq -r '.blocks[0].block_id')
zview() { R api call -s "$Z" session.view; }
z_focus_zoom() {
	zview | jq -r '.active_window_id as $a | .windows[]
		| select(.window_id == $a) | "\(.focused_block_id) \(.zoomed_block_id)"'
}
z_focus() { z_focus_zoom | cut -d' ' -f1; }
z_apps() {
	R api call -s "$Z" session.list_blocks |
		jq -r '[.blocks[] | select(.label == "app:dossiers") | .block_id] | join(" ")'
}
z_count() { z_apps | wc -w | tr -d ' '; }
z_rect() {
	zview | jq -r --arg b "$1" '[.windows[].layers[].layout | .. | objects
		| select(.block_id? == $b and .rect) | .rect
		| [.[] * 100 | round] | join(" ")][0]'
}
z_split() { R split -s "$Z" -b "$1" --split "$2" --json -- sh -c 'exec sleep 300' | jq -r '.block_ids[0]'; }
z_toggle() { R "do" -s "$Z" -b "$1" dossiers_toggle >/dev/null 2>&1 || true; }

check "Toggle Dossiers says when the app is not installed" \
	said "$Z" "rex-dossiers is not installed" -b "$zA" dossiers_toggle
check "a missing app opens no pane" test "$(z_count)" = 0

cat >"$SB/t/app.c" <<EOF
int system(const char *);
unsigned sleep(unsigned);
int main(void) {
	system("printenv PATH >$SB/t/dossiers.path; command -v ds claude >$SB/t/dossiers.found");
	sleep(300);
	return 0;
}
EOF
cc -o "$dz_bin" "$SB/t/app.c"

z_toggle "$zA"
d=$(z_apps)
check "the app opens with the focus" test "$(z_focus)" = "$d"
check "one pane: the app takes the right third" test "$(z_rect "$d")" = "67 0 33 100"
check "the app finds ds and claude on its PATH" \
	until5 file_has "$SB/t/dossiers.found" "$dz_home/.local/bin/claude"
check "the app finds ds in the home bin" file_has "$SB/t/dossiers.found" "$dz_home/.bin/ds"
check "the app gets Homebrew on PATH" file_has "$SB/t/dossiers.path" ':/opt/homebrew/bin:'
z_toggle "$d"
check "the key closes the app and focus goes back" \
	test "$(z_count) $(z_focus)" = "0 $zA"

zB=$(z_split "$zA" right)
R focus -s "$Z" "$zA" >/dev/null
z_toggle "$zA"
d=$(z_apps)
check "two panes: the app takes the right third of the tab" \
	test "$(z_rect "$d")" = "67 0 33 100"
z_toggle "$d"
check "focus goes back to the left pane" test "$(z_count) $(z_focus)" = "0 $zA"

zC=$(z_split "$zB" below)
R focus -s "$Z" "$zC" >/dev/null
z_toggle "$zC"
d=$(z_apps)
check "three panes: the app takes the right third of the tab" \
	test "$(z_rect "$d")" = "67 0 33 100"
R focus -s "$Z" "$zA" >/dev/null
z_toggle "$zA"
check "the key from another pane closes the app and leaves the focus" \
	test "$(z_count) $(z_focus)" = "0 $zA"

R zoom -s "$Z" "$zB" --on >/dev/null
z_toggle "$zB"
z_toggle "$(z_apps)"
check "closing the app gives back the zoom" test "$(z_focus_zoom)" = "$zB $zB"
R zoom -s "$Z" "$zB" --off >/dev/null

R "do" -s "$Z" drawer_scratch >/dev/null
zs=$(z_focus)
z_toggle "$zs"
d=$(z_apps)
check "from a float, the float makes way for the app" \
	test "$(layer_state "$Z" "$zs") $(layer_kind "$Z" "$d") $(z_focus)" = "minimized tiled $d"
z_toggle "$d"
check "closing the app brings the float back with focus" \
	test "$(layer_state "$Z" "$zs") $(z_focus)" = "normal $zs"
R block close -s "$Z" "$zs" >/dev/null

z_toggle "$zA"
d1=$(z_apps)
R api call -s "$Z" session.new_window "$(jq -cn --arg s "$Z" '{session_id: $s, focus: true,
	layout: {block: {flavor: "com.superlogical.terminal.shell",
	options: {command: ["sh", "-c", "exec sleep 300"]}}}}')" >/dev/null
zT=$(z_focus)
z_toggle "$zT"
check "each tab has its own app" test "$(z_count)" = 2
z_toggle "$zT"
check "the key closes only this tab's app" test "$(z_apps)" = "$d1"
R focus -s "$Z" "$zA" >/dev/null
z_toggle "$zA"

z_restored() {
	local o
	o=$(R "do" -s "$Z" --json t_restored label=app:dossiers | jq -r .block_id)
	until5 z_orphan "$o" || true
	echo "$o"
}
z_orphan() { R "do" -s "$Z" --json t_orphan "block=$1" | jq -e .orphan >/dev/null; }
o=$(z_restored)
R focus -s "$Z" "$zA" >/dev/null
z_toggle "$zA"
d=$(z_apps)
check "a pane restored as a bare shell is replaced by the app" \
	test "$(z_count) $([[ "$d" != "$o" ]] && echo new) $(z_focus)" = "1 new $d"
R "do" -s "$Z" agents_resume >/dev/null
check "agents_resume leaves a live app pane open" test "$(z_apps)" = "$d"
z_toggle "$d"
o=$(z_restored)
R "do" -s "$Z" agents_resume >/dev/null
check "agents_resume closes a restored app pane" until5 no_label "$Z" app:dossiers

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

z_shell_tab() {
	R api call -s "$Z" session.new_window "$(jq -cn --arg s "$Z" --argjson o "$1" \
		'{session_id: $s, focus: true, layout: {block: {label: "app:dossiers",
		flavor: "com.superlogical.terminal.shell", options: $o}}}')" | jq -r '.block_ids[0]'
}
z_tabs() { zview | jq '.windows | length'; }
for shape in '{}' '{"login": false}'; do
	o=$(z_shell_tab "$shape")
	until5 z_runs zsh || true
	sleep 1
	tabs=$(z_tabs)
	z_toggle "$o"
	d=$(z_apps)
	check "a restored shell $shape alone in its tab is replaced, and the tab stays" \
		test "$(z_count) $([[ "$d" != "$o" ]] && echo new) $(z_focus) $(z_tabs)" = "1 new $d $tabs"
	z_toggle "$d"
done

o=$(z_shell_tab '{"login": false}')
until5 z_runs zsh || true
sleep 1
R "do" -s "$Z" agents_resume >/dev/null
check "agents_resume closes an app pane restored with no login" until5 no_label "$Z" app:dossiers

R kill -s "$Z" >/dev/null 2>&1 || true
cp "$SRC/dossiers.lua" "$SB/cfg/dossiers.lua"
R config reload >/dev/null

# shellcheck shell=bash disable=SC2154,SC2034
app_home="$SB/apphome"
float_bounds='[0.08,0.08,0.84,0.84]'

app_config() {
	mkdir -p "$app_home/.bin"
	{
		printf '#!/bin/sh\n'
		printf 'REX_GUARD_SOCK="%s" REX_GUARD_REAL="%s" REX_GUARD_LOG="%s" exec "%s" "$@"\n' \
			"$SOCK" "$REXCLI" "$SB/refused" "$SB/guard/rex"
	} >"$app_home/.bin/rex"
	chmod +x "$app_home/.bin/rex"
	{
		printf 'local os = setmetatable({ getenv = function(k) if k == "HOME" then return "%s" end ' "$app_home"
		printf 'return os.getenv(k) end }, { __index = os })\n'
		cat "$SRC/apps.lua"
	} >"$SB/cfg/apps.lua"
	R config reload >/dev/null
}
app_restore() {
	cp "$SRC/apps.lua" "$SB/cfg/apps.lua"
	R config reload >/dev/null
}
app_build() {
	mkdir -p "$app_home/.cargo/bin"
	cat >"$SB/t/$1.c" <<C
#include <stdio.h>
#include <stdlib.h>
#include <termios.h>
#include <unistd.h>
int main(int argc, char **argv) {
	struct termios t;
	if (!tcgetattr(0, &t)) t.c_lflag &= ~ICANON, tcsetattr(0, TCSANOW, &t);
	void *args = fopen("$SB/t/$1.args", "w");
	for (int i = 1; i < argc; i++) fputs(argv[i], args);
	fclose(args);
	system("${2:-}");
	while (access("$SB/t/$1.leave", 0)) sleep(1);
	unlink("$SB/t/$1.leave");
	return 0;
}
C
	cc -o "$app_home/.cargo/bin/$1" "$SB/t/$1.c"
}
app_session() {
	Z=$(R new --json "$1" -- sh -c 'exec sleep 300' | jq -r .session_id)
	zA=$(R api call -s "$Z" session.list_blocks | jq -r '.blocks[0].block_id')
}
zview() { R api call -s "$Z" session.view; }
z_focus_zoom() {
	zview | jq -r '.active_window_id as $a | .windows[]
		| select(.window_id == $a) | "\(.focused_block_id) \(.zoomed_block_id)"'
}
z_focus() { z_focus_zoom | cut -d' ' -f1; }
z_labelled() {
	R api call -s "$Z" session.list_blocks |
		jq -r --arg l "$1" '[.blocks[] | select(.label == $l) | .block_id] | join(" ")'
}
z_apps() { z_labelled "$z_label"; }
z_count() { z_apps | wc -w | tr -d ' '; }
z_layer() {
	zview | jq -c --arg b "$1" '[.windows[].layers[]
		| select(any(.blocks[]; .block_id == $b))][0]'
}
z_bounds() { z_layer "$1" | jq -c .bounds; }
z_split() { R split -s "$Z" -b "$1" --split "$2" --json -- sh -c 'exec sleep 300' | jq -r '.block_ids[0]'; }
z_orphan() { R "do" -s "$Z" --json t_orphan "block=$1" | jq -e .orphan >/dev/null; }
z_restored() {
	local o
	o=$(R "do" -s "$Z" --json t_restored "label=$z_label" | jq -r .block_id)
	until5 z_orphan "$o" || true
	echo "$o"
}
z_started() {
	grep -q "^popup:app:.* $1\$" <<<"$(blocks "$Z")" || return 0
	R block call -s "$Z" -b "$1" process | jq -e '.child.name | IN("bash", "login", "zsh")' >/dev/null
}
app_key() {
	R "do" -s "$Z" -b "$1" "$2" >/dev/null 2>&1 || true
	until5 z_started "$(z_focus)" || true
}
z_gone() { ! grep -qF "$1" <<<"$(blocks "$Z")"; }

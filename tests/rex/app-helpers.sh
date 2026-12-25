# shellcheck shell=bash disable=SC2154,SC2034
app_home="$SB/apphome"

app_config() {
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
int system(const char *);
unsigned sleep(unsigned);
int main(void) {
	system("${2:-}");
	sleep(300);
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
z_rect() {
	zview | jq -r --arg b "$1" '[.windows[].layers[].layout | .. | objects
		| select(.block_id? == $b and .rect) | .rect
		| [.[] * 100 | round] | join(" ")][0]'
}
z_split() { R split -s "$Z" -b "$1" --split "$2" --json -- sh -c 'exec sleep 300' | jq -r '.block_ids[0]'; }
z_orphan() { R "do" -s "$Z" --json t_orphan "block=$1" | jq -e .orphan >/dev/null; }
z_restored() {
	local o
	o=$(R "do" -s "$Z" --json t_restored "label=$z_label" | jq -r .block_id)
	until5 z_orphan "$o" || true
	echo "$o"
}

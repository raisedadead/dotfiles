# shellcheck shell=bash disable=SC2154
mkdir -p "$SB/repoA" "$SB/repoB"
for r in repoA repoB; do
	git -C "$SB/$r" init -q
	git -C "$SB/$r" -c user.name=t -c user.email=t@t commit -q --allow-empty -m init
done
printf 'plain popup text\n' >"$SB/repoA/notes.txt"
printf '# Popup Heading\n\nbody\n' >"$SB/repoA/guide.md"

G=$(R new --json pops --cwd "$SB/repoA" -- zsh -f -i | jq -r .session_id)
gA=$(R api call -s "$G" session.list_blocks | jq -r '.blocks[0].block_id')
sleep 0.5
gview() { R api call -s "$G" session.view; }
gwin() { gview | jq -r .active_window_id; }
W=$(gwin)
pop() { R "do" -s "$G" --json "$@" 2>/dev/null | jq -r '"\(.state) \(.block_id)"' || true; }
g_focus_zoom() {
	gview | jq -r '.active_window_id as $a | .windows[]
		| select(.window_id == $a) | "\(.focused_block_id) \(.zoomed_block_id)"'
}
g_focus() { g_focus_zoom | cut -d' ' -f1; }
g_bounds() {
	gview | jq -c --arg b "$1" '[.windows[].layers[]
		| select(any(.blocks[]; .block_id == $b)) | .bounds][0]'
}
gscreen() { grep -qF "$2" <<<"$(R capture -s "$G" -b "$1" 2>/dev/null)"; }
ggone() { ! grep -qF "$1" <<<"$(blocks "$G")"; }

s=$(pop git_popup)
g1=${s#* }
check "git_popup opens a float" test "${s% *} $(layer_kind "$G" "$g1")" = "created floating"
check "the git float is labelled for its tab" has_label "$G" "float:git:$W"
check "the new git float has focus" test "$(g_focus_zoom)" = "$g1 null"
check "the git float runs lazygit in the login shell's PATH" until5 gscreen "$g1" Status

check "git_popup on the focused float minimizes it" \
	test "$(pop git_popup) $(layer_state "$G" "$g1")" = "hidden $g1 minimized"
check "minimizing the git float focuses the tiled pane" test "$(g_focus_zoom)" = "$gA null"

R zoom -s "$G" "$gA" --on >/dev/null
check "git_popup shows the minimized float with focus" \
	test "$(pop git_popup) $(layer_state "$G" "$g1") $(g_focus)" = "shown $g1 normal $g1"
pop git_popup >/dev/null
check "hiding the git float gives back the tiled pane's zoom" test "$(g_focus_zoom)" = "$gA $gA"
R zoom -s "$G" "$gA" --off >/dev/null

pop git_popup >/dev/null
R focus -s "$G" "$gA" >/dev/null
check "git_popup on a shown, unfocused float focuses it" \
	test "$(pop git_popup) $(layer_state "$G" "$g1") $(g_focus)" = "focused $g1 normal $g1"

layer_of() {
	gview | jq -r --arg b "$1" '[.windows[].layers[]
		| select(any(.blocks[]; .block_id == $b)) | .layer_id][0]'
}
q=$(jq -cn --arg l "$(layer_of "$g1")" '{layer_id: $l, bounds: [0.5, 0.5, 0.45, 0.45]}')
R api call -s "$G" session.resize_layer "$q" >/dev/null
pop git_popup >/dev/null

check "reader_popup with no file and no reader says so" \
	fails_with "$G" "no file to read" reader_popup
s=$(pop reader_popup "file=$SB/repoA/notes.txt")
rd=${s#* }
check "reader_popup opens a float with focus" \
	test "${s% *} $(layer_kind "$G" "$rd") $(g_focus)" = "created floating $rd"
check "a new float takes the size the operator left" test "$(g_bounds "$rd")" = "[0.5,0.5,0.45,0.45]"
check "the reader shows a plain file with bat" until5 gscreen "$rd" 'plain popup text'
R send -s "$G" -b "$rd" q >/dev/null
check "quitting the viewer closes the float" until5 ggone "$rd"
s=$(pop reader_popup "file=$SB/repoA/guide.md")
md=${s#* }
check "the reader shows Markdown with glow" until5 gscreen "$md" 'Popup Heading'
s=$(pop reader_popup "file=$SB/repoA/notes.txt")
rd=${s#* }
check "reader_popup with a file replaces the reader float" \
	test "${s% *} $(ggone "$md" && echo gone)" = "created gone"
check "pick_read on the focused reader float minimizes it" \
	test "$(pop pick_read) $(layer_state "$G" "$rd")" = "hidden $rd minimized"
R "do" -s "$G" reader_copy_path >/dev/null
check "reader_copy_path reads a minimized reader" \
	test "$(cat "$SB/t/copied")" = "$SB/repoA/notes.txt"

R focus -s "$G" "$gA" >/dev/null
R send -s "$G" -b "$gA" "cd '$SB/repoB'"$'\n' >/dev/null
sleep 0.5
s=$(pop git_popup)
g2=${s#* }
check "git_popup after the tiled pane moved to another repository opens a new float" \
	test "${s% *} $([[ "$g2" != "$g1" ]] && echo new) $(ggone "$g1" && echo gone)" = \
	"created new gone"

R api call -s "$G" session.move_block "$(jq -cn --arg s "$G" --arg b "$g2" --arg a "$gA" \
	'{session_id: $s, block_id: $b, anchor_block_id: $a}')" >/dev/null
check "git_popup floats a git popup the operator moved into the layout" \
	test "$(layer_kind "$G" "$g2") $(pop git_popup) $(layer_kind "$G" "$g2")" = \
	"tiled focused $g2 floating"
R block close -s "$G" "$g2" >/dev/null
o=$(R "do" -s "$G" --json t_restored "label=float:git:$W" | jq -r .block_id)
o_ready() { R "do" -s "$G" --json t_orphan "block=$o" | jq -e .orphan >/dev/null; }
until5 o_ready || true
s=$(pop git_popup)
check "git_popup replaces a float restored as a bare shell" \
	test "${s% *} $(ggone "$o" && echo gone)" = "created gone"
g4=${s#* }

R api call -s "$G" session.new_window "$(jq -cn --arg s "$G" '{session_id: $s, focus: true,
	layout: {block: {flavor: "com.superlogical.terminal.shell",
	options: {command: ["sh", "-c", "exec sleep 300"]}}}}')" >/dev/null
W2=$(gwin)
s=$(pop git_popup)
g3=${s#* }
check "git_popup in a second tab opens its own float" \
	test "${s% *} $(blocks "$G" | awk -v i="$g3" '$3 == i { print $1 }') $(ggone "$g4" || echo kept)" = \
	"created float:git:$W2 kept"

D=$(R new --json dz -- sh -c 'exec sleep 300' | jq -r .session_id)
dA=$(R api call -s "$D" session.list_blocks | jq -r '.blocks[0].block_id')
dB=$(R split -s "$D" --json -- sh -c 'exec sleep 300' | jq -r '.block_ids[0]')
dview() { R api call -s "$D" session.view; }
dstate() { R "do" -s "$D" --json drawer_scratch 2>/dev/null | jq -r .state; }
d_focus_zoom() {
	dview | jq -r '.active_window_id as $a | .windows[]
		| select(.window_id == $a) | "\(.focused_block_id) \(.zoomed_block_id)"'
}
d_layer() {
	dview | jq -c '[.windows[] | .window_id as $w | .layers[]
		| select(any(.blocks[]; .label == "drawer:scratch")) | {window: $w, layer_id, bounds}][0]'
}
R zoom -s "$D" "$dB" --on >/dev/null
check "the drawer opens" test "$(dstate)" = created
dz=$(R api call -s "$D" session.list_blocks |
	jq -r '.blocks[] | select(.label == "drawer:scratch") | .block_id')
check "hiding the drawer minimizes it and gives back focus and zoom" \
	test "$(dstate) $(layer_state "$D" "$dz") $(d_focus_zoom)" = "hidden minimized $dB $dB"
dstate >/dev/null
q=$(jq -cn --argjson l "$(d_layer)" '{layer_id: $l.layer_id, bounds: [0.5, 0.5, 0.45, 0.45]}')
R api call -s "$D" session.resize_layer "$q" >/dev/null
moved=$(d_layer)
R focus -s "$D" "$dA" >/dev/null
check "drawer_scratch on a drawer behind the focus brings it forward in place" \
	test "$(dstate) $(d_layer) $(d_focus_zoom)" = "focused $moved $dz null"
dstate >/dev/null
dstate >/dev/null
check "the drawer shows again where the operator left it" \
	test "$(d_layer | jq -c .bounds)" = "$(jq -c .bounds <<<"$moved")"
d_layers() { dview | jq -c '[.windows[].layers[] | [.kind, (.blocks | length)]]'; }
check "the shown drawer is alone in its layer" \
	test "$(d_layers)" = '[["tiled",2],["floating",1]]'

R api call -s "$D" session.new_window "$(jq -cn --arg s "$D" '{session_id: $s, focus: true,
	layout: {block: {flavor: "com.superlogical.terminal.shell",
	options: {command: ["sh", "-c", "exec sleep 300"]}}}}')" >/dev/null
DW2=$(dview | jq -r .active_window_id)
check "drawer_scratch in another tab moves the drawer there" \
	test "$(dstate) $(d_layer | jq -r .window) $(layer_kind "$D" "$dz")" = "moved $DW2 floating"
check "the moved drawer keeps its size and has focus" \
	test "$(d_layer | jq -c .bounds) $(d_focus_zoom | cut -d' ' -f1)" = "[0.5,0.5,0.45,0.45] $dz"
check "the moved drawer leaves no empty layer behind" \
	test "$(d_layers)" = '[["tiled",2],["tiled",1],["floating",1]]'

DW1=$(dview | jq -r '.windows[0].window_id')
R focus -s "$D" "$dA" >/dev/null
f=$(R "do" -s "$D" --json t_restored label=other | jq -r .block_id)
R focus -s "$D" "$f" >/dev/null
check "drawer_scratch from a focused float floats the drawer beside the tiled pane" \
	test "$(dstate) $(d_layer | jq -r .window) $(layer_kind "$D" "$dz") $(layer_kind "$D" "$f")" = \
	"moved $DW1 floating floating"

R api call -s "$D" session.detach_block "$(jq -cn --arg s "$D" --arg b "$dz" \
	'{session_id: $s, block_id: $b}')" >/dev/null
check "drawer_scratch floats a detached drawer in this tab" \
	test "$(dstate) $(layer_kind "$D" "$dz")" = "moved floating"

dstate >/dev/null
R focus -s "$D" "$(dview | jq -r --arg w "$DW2" '.windows[] | select(.window_id == $w)
	| .layers[0].blocks[0].block_id')" >/dev/null
check "drawer_scratch moves a drawer minimized in another tab" \
	test "$(layer_state "$D" "$dz") $(dstate) $(d_layer | jq -r .window) $(layer_state "$D" "$dz")" = \
	"minimized moved $DW2 normal"

R focus -s "$D" "$dz" >/dev/null
R api call -s "$D" session.move_block "$(jq -cn --arg s "$D" --arg b "$dz" --arg a "$dA" \
	'{session_id: $s, block_id: $b, anchor_block_id: $a}')" >/dev/null
R focus -s "$D" "$dz" >/dev/null
check "drawer_scratch floats a focused drawer that sits in the tiled layout" \
	test "$(layer_kind "$D" "$dz") $(d_focus_zoom | cut -d' ' -f1) $(dstate) $(layer_kind "$D" "$dz")" = \
	"tiled $dz moved floating"

R focus -s "$G" "$gA" >/dev/null
s=$(pop reader_popup "file=$SB/repoA/guide.md")
R "do" -s "$G" reader_copy_path >/dev/null
check "the reader actions find the file before a config reload" \
	test "$(cat "$SB/t/copied")" = "$SB/repoA/guide.md"
R config reload >/dev/null
check "after a config reload the reader actions say there is no file" \
	fails_with "$G" "no file in the reader" reader_copy_path

E=$(R new --json empty -- sh -c 'sleep 0.3' | jq -r .session_id)
no_windows() { [[ "$(R api call -s "$E" session.view | jq '.windows | length')" == 0 ]]; }
until5 no_windows || true
check "drawer_scratch in a session with no windows says so" \
	fails_with "$E" "no active window" drawer_scratch
check "git_popup in a session with no windows says so" \
	fails_with "$E" "no active window" git_popup

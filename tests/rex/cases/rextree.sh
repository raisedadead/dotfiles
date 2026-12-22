# shellcheck shell=bash disable=SC2154
rx_home="$SB/rxhome"
rx_bin="$rx_home/.local/bin/rextree"
mkdir -p "${rx_bin%/*}"
cat >"$rx_bin" <<EOF
#!/bin/sh
printf '%s\n' "\$*" >>$SB/t/rextree.args
printf '%s\n' "\$PATH" >$SB/t/rextree.path
[ ! -e $SB/t/rextree.fail ] || {
	echo "rextree: there's no Claude Code or Codex running in this pane" >&2
	exit 1
}
EOF
chmod +x "$rx_bin"

rx_listed() { grep -q 'rextree_open.*Open File Tree' <<<"$(R actions)"; }
check "the palette has Open File Tree" rx_listed
rx_unbound() { ! grep -q rextree_open <<<"$(R keymap)"; }
check "Open File Tree has no key" rx_unbound

{
	printf 'local os = setmetatable({ getenv = function(k) if k == "HOME" then return "%s" end ' "$rx_home"
	printf 'return os.getenv(k) end }, { __index = os })\n'
	cat "$SRC/rextree.lua"
} >"$SB/cfg/rextree.lua"
R config reload >/dev/null

rx_pane=$(R split -s "$S" --json -- sh -c 'exec sleep 300' | jq -r '.block_ids[0]')
R "do" -s "$S" -b "$rx_pane" rextree_open >/dev/null 2>&1 || true
check "Open File Tree runs rextree on the pane it was called from" \
	test "$(cat "$SB/t/rextree.args" 2>/dev/null)" = "open --block $rx_pane"
check "rextree gets Homebrew on PATH" grep -q '^/opt/homebrew/bin:' "$SB/t/rextree.path"

touch "$SB/t/rextree.fail"
rx_out=$(R "do" -s "$S" -b "$rx_pane" rextree_open 2>&1 || true)
check "Open File Tree shows rextree's error" \
	grep -qF "there's no Claude Code or Codex running in this pane" <<<"$rx_out"
check "the error drops the program prefix" not grep -qF 'rextree: there' <<<"$rx_out"

rm "$rx_bin"
check "Open File Tree says when rextree cannot run" \
	said "$S" "cannot run rextree" -b "$rx_pane" rextree_open

R block close -s "$S" "$rx_pane" >/dev/null 2>&1 || true
cp "$SRC/rextree.lua" "$SB/cfg/rextree.lua"
R config reload >/dev/null

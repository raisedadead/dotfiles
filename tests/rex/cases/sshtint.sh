# shellcheck shell=bash disable=SC2154,SC2016
REX_ZSH="$REPO/dot_config/exact_zsh/rex.zsh"
T="$SB/t/sshtint"
mkdir -p "$T/bin"
printf 'Host prod\n  HostName ops-vm-9\n' >"$T/ssh_config"
cat >"$T/bin/ssh" <<'EOF'
#!/bin/sh
for a; do [ "$a" = -G ] && exec /usr/bin/ssh "$@"; done
echo connect
[ -n "$STUB_INT" ] && kill -INT $$
exit "${STUB_CODE:-0}"
EOF
chmod +x "$T/bin/ssh"
RED='^[]11;#2b1015^G'
OTHER='^[]11;#14202b^G'
RESET='^[]111^G'

pty() {
	rm -f "$T/out" "$T/rc"
	env -i HOME="$HOME" PATH="$T/bin:/usr/bin:/bin" TERM_PROGRAM=rex REX_BLOCK=block:x \
		STUB_INT="${STUB_INT:-}" STUB_CODE="${STUB_CODE:-0}" \
		script -q /dev/null zsh -fi -c "source '$REX_ZSH'; cd '$T'; $1 >'$T/out'; print -n \$? >'$T/rc'" \
		</dev/null | tr -d '\r' | cat -v
}
cfg="-F '$T/ssh_config'"
tints() {
	local out
	out=$(pty "$1")
	[[ $out == *"$2"*"$RESET"* ]] || {
		printf '  pty: %s\n' "$out"
		return 1
	}
}
red() { tints "$1" "$RED"; }
neutral() { tints "$1" "$OTHER"; }
plain() { [[ $(pty "$1") != *']11;'* ]]; }

check "ssh to an ops-vm host tints the pane red and resets it" red "ssh $cfg ops-vm-1"
check "ssh with a port and user@ finds an upper-case ops-vm host" red "ssh $cfg -p 2222 root@OPS-VM-3"
check "an ssh config alias for an ops-vm host tints red" red "ssh $cfg prod"
check "a host in a variable tints red" red "h=ops-vm-2; ssh $cfg \$h"
check "ssh after cd && tints red" red "cd /tmp && ssh $cfg ops-vm-1"
check "ssh to another host tints the pane neutral" neutral "ssh $cfg devbox"
check "ssh -G that fails prints no color" plain "ssh -F '$T/missing' devbox"
check "ssh run by a completion widget prints no color" plain "WIDGET=complete-word ssh $cfg ops-vm-1"

stdout_clean() {
	pty "ssh $cfg ops-vm-1 uptime" >/dev/null
	test "$(cat "$T/out")" = connect
}
check "a piped ssh gets only its own output" stdout_clean
exit_code() {
	STUB_CODE=7 pty "ssh $cfg devbox" >/dev/null
	test "$(cat "$T/rc")" = 7
}
check "the ssh function returns ssh's exit code" exit_code
interrupted() { STUB_INT=1 red "ssh $cfg ops-vm-1"; }
check "the tint resets when ssh dies of Ctrl+C" interrupted

has_ssh_function() {
	env -i HOME="$HOME" PATH=/usr/bin:/bin REX_BLOCK=block:x "$@" \
		zsh -f -c "source '$REX_ZSH'; (( \$+functions[ssh] ))"
}
check "rex.zsh defines ssh in Rex" has_ssh_function TERM_PROGRAM=rex
check "rex.zsh defines no ssh in tmux in Rex" not has_ssh_function TERM_PROGRAM=rex TMUX=/tmp/t,1,0
check "rex.zsh defines no ssh outside Rex" not has_ssh_function TERM_PROGRAM=ghostty

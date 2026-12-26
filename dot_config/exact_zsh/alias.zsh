#-----------------------------------------------------------
# @raisedadead's config files
# Copyright: Mrugesh Mohapatra <https://mrugesh.dev>
# License: ISC
#
# File name: .alias.zshrc
#-----------------------------------------------------------

#-----------------------------
# Chezmoi
#-----------------------------
if can_haz chezmoi; then
  unalias home 2>/dev/null || true
  compdef _chezmoi home
fi

#-----------------------------
# cat
#-----------------------------
can_haz bat && alias cat="bat"

#-----------------------------
# Other Git aliases
#----------------------------
alias gti="git"
alias got="git"
alias gut="git"

#-----------------------------
# Other aliases
#----------------------------
alias celar="clear"
#----------------------------
# LazyGit
#----------------------------
can_haz lazygit && alias g="lazygit"

#----------------------------
# Brewfile
#----------------------------
can_haz brew && alias bu="cd ~/.config/brewfile && just update && just dump --all && just commit && just sync && cd -"

claude() { DO_NOT_TRACK=0 command claude "$@" }
lean() { DO_NOT_TRACK=0 CLAUDE_CONFIG_DIR="$HOME/.claude-lean" command claude "$@" }

ca() {
  local dir
  if [[ -n "$1" && "$1" != -* ]]; then dir="$HOME/DEV/$1"; shift
  else
    dir=$(git worktree list --porcelain 2>/dev/null | sed -n '1s/^worktree //p')
    [[ -e "$dir/.git" ]] || dir=$(git -C "$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null)" rev-parse --show-toplevel 2>/dev/null || git rev-parse --show-toplevel 2>/dev/null)
    dir=${dir:-$PWD}
  fi
  [[ -d "$dir" ]] || { print -u2 "ca: no directory $dir"; return 1 }
  (builtin cd "$dir" && claude agents "$@")
}
compdef '_files -W ~/DEV -/' ca

#-----------------------------
# VM lists from Azure and DO
#-----------------------------
can_haz doctl && alias dovms="doctl compute droplet list --format \"ID,Name,PublicIPv4\""


#-----------------------------
# Zed
#-----------------------------
can_haz zed && alias z="zed"

#-----------------------------
# Neovim
#-----------------------------
can_haz nvim && alias vi="nvim"
can_haz nvim && alias vim="nvim"

#-----------------------------
# random string/key generator
#-----------------------------
alias genrand='openssl rand -base64 32'
alias genpass='openssl rand -hex 32'

#-----------------------------
# Eza
#-----------------------------
if can_haz eza; then
  alias ls='eza --icons --group-directories-first'
  alias ll='eza -l --icons --no-user --group-directories-first --time-style long-iso'
  alias ls-all='eza -la --icons --no-user --group-directories-first --time-style long-iso'
  alias ls-plain='eza -la --icons=never --no-permissions --no-filesize --no-time --no-user'
fi


#-----------------------------
# Tmux
#-----------------------------
if can_haz tmux; then
  alias t='tmux new-session -A -s "$(basename "$PWD" | sed "s/^\.//")" -c "$PWD"'
fi

#-----------------------------
# Format markdown
#-----------------------------
alias md-fmt='git ls-files -z "*.md" "*.markdown" | xargs -0 mdformat --wrap no'
alias md-check='git ls-files -z "*.md" "*.markdown" | xargs -0 mdformat --check --wrap no'

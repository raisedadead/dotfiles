local lib = require("lib")

local M = {}

local BOUNDS = { 0.08, 0.08, 0.84, 0.84 }
local DRAWER = "drawer:scratch"
local GLOW_STYLE = os.getenv("HOME") .. "/.config/glow/mocha.json"
local MARKDOWN = { md = true, markdown = true, mdown = true, mkd = true, mkdn = true, mdx = true }
local BOUNDS_OF = {}
local FILES = {}

local function fail(err) error(err, 0) end

function M.bounds(sid) return BOUNDS_OF[sid] or BOUNDS end

local function close(sid, bid)
  local _, err = rex.call("block.close", { session_id = sid, block_id = bid })
  if err then fail(err) end
end

local function call(method, args)
  local r, err = rex.call(method, args)
  if err then fail(err) end
  return r
end

local function main_pane(here)
  local f = here.focused
  if f and not here.floating[f] then return f end
  return here.anchor
end

local function in_tab(here, label)
  for bid, l in pairs(here.labels) do
    if l == label then return bid end
  end
end

local function hide(sid, here, bid)
  local layer = here.floating[bid]
  BOUNDS_OF[sid] = layer.bounds
  call("session.set_layer_state", {
    session_id = sid, layer_id = layer.layer_id, state = "minimized",
  })
  return { state = "hidden", block_id = bid }
end

local function show(sid, here, bid)
  local layer = here.floating[bid]
  local was = layer.state == "minimized" and "shown" or "focused"
  call("session.set_layer_state", {
    session_id = sid, layer_id = layer.layer_id, state = "normal", focus = true,
  })
  rex.session.focus_block{ session_id = sid, block_id = bid }
  return { state = was, block_id = bid }
end

local function open(sid, here, label, cmd)
  local main = main_pane(here)
  local cwd
  if main then
    local _, c = lib.fg(sid, main)
    cwd = c
  end
  local r, err = rex.session.new_layer{
    session_id = sid, window_id = here.window_id, focus = true,
    bounds = M.bounds(sid),
    layout = rex.layout.block{
      flavor = lib.SHELL, label = label, options = { command = cmd, cwd = cwd },
    },
  }
  if not r then fail(err) end
  local bid = r.block_ids[1]
  rex.session.focus_block{ session_id = sid, block_id = bid }
  return { state = "created", block_id = bid }
end

local function bring(sid, here, b)
  if here.labels[b.block_id] then
    call("session.float_block", {
      session_id = sid, block_id = b.block_id, bounds = M.bounds(sid),
    })
    rex.session.focus_block{ session_id = sid, block_id = b.block_id }
    return { state = "moved", block_id = b.block_id }
  end
  local main = main_pane(here)
  if not main then fail("this tab has no tiled pane for the drawer") end
  if b.placement ~= "detached" then
    call("session.detach_block", { session_id = sid, block_id = b.block_id })
  end
  call("session.move_block", {
    session_id = sid, block_id = b.block_id, anchor_block_id = main,
  })
  call("session.float_block", {
    session_id = sid, block_id = b.block_id, bounds = M.bounds(sid),
  })
  rex.session.focus_block{ session_id = sid, block_id = b.block_id }
  return { state = "moved", block_id = b.block_id }
end

rex.action{
  name = "drawer_scratch", title = "Scratch Drawer", category = "Popups",
  run = function(ctx)
    local sid = ctx.session_id
    local here, err = lib.where(sid)
    if not here then fail(err) end
    local b, ferr = lib.find_label(sid, DRAWER)
    if ferr then fail(ferr) end
    if not b then return open(sid, here, DRAWER, nil) end
    local bid = b.block_id
    if not here.floating[bid] then return bring(sid, here, b) end
    if here.focused == bid then return hide(sid, here, bid) end
    return show(sid, here, bid)
  end,
}

local KINDS = {
  git = function()
    return {
      "/bin/sh", "-c",
      '[ -f "$1" ] || exec lazygit; c=$(lazygit -cd)/config.yml; '
        .. '[ -f "$c" ] && set -- "$c,$1"; exec lazygit -ucf "$1"',
      "lazygit", lib.DIR .. "/lazygit.yml",
    }
  end,
  reader = function(file)
    local ext = (file:match("%.([%w]+)$") or ""):lower()
    if MARKDOWN[ext] then
      return {
        "/bin/sh", "-c",
        'w=$(tput cols 2>/dev/null) || w=80; exec glow -p -s "$1" -w "$w" -- "$2"',
        "glow", GLOW_STYLE, file,
      }
    end
    return { "/bin/sh", "-c", 'exec bat --paging=always --pager="less -R" -- "$1"', "bat", file }
  end,
}

local function root(sid, bid)
  local _, cwd = lib.fg(sid, bid)
  if not cwd then return nil end
  local r = rex.exec({ "/usr/bin/git", "-C", cwd, "rev-parse", "--show-toplevel" })
  if r and r.ok then return (r.stdout:gsub("%s+$", "")) end
  return cwd
end

local function label_of(kind, here)
  return "float:" .. kind .. ":" .. here.window_id
end

function M.focused(sid, kind)
  local here = lib.where(sid)
  return here ~= nil and here.focused ~= nil
    and here.focused == in_tab(here, label_of(kind, here))
end

function M.toggle(ctx, kind, file)
  local sid = ctx.session_id
  local here, err = lib.where(sid)
  if not here then fail(err) end
  local b = in_tab(here, label_of(kind, here))
  if b and (file or lib.orphan(sid, b)) then
    close(sid, b)
    b = nil
  end
  if b and not here.floating[b] then
    call("session.float_block", {
      session_id = sid, block_id = b, bounds = M.bounds(sid),
    })
    here, err = lib.where(sid)
    if not here then fail(err) end
    return show(sid, here, b)
  end
  if b and here.focused == b then return hide(sid, here, b) end
  local main = main_pane(here)
  if b and main and root(sid, b) ~= root(sid, main) then
    close(sid, b)
    b = nil
  end
  if b then return show(sid, here, b) end
  if kind == "reader" and not file then fail("no file to read") end
  local r = open(sid, here, label_of(kind, here), KINDS[kind](file))
  FILES[r.block_id] = file
  return r
end

function M.park(sid, bid)
  local here, err = lib.where(sid)
  if not here then fail(err) end
  local main = main_pane(here)
  if not main then fail("this tab has no tiled pane") end
  local layer = here.floating[bid]
  if layer and layer.state ~= "minimized" then
    call("session.set_layer_state", {
      session_id = sid, layer_id = layer.layer_id, state = "minimized",
    })
  end
  return main
end

function M.reader(sid)
  local here, err = lib.where(sid)
  if not here then fail(err) end
  local bid = in_tab(here, label_of("reader", here))
  local file = bid and FILES[bid]
  if not file then fail("no file in the reader") end
  return file, bid
end

rex.action{
  name = "git_popup", title = "Git Popup", category = "Popups",
  run = function(ctx) return M.toggle(ctx, "git") end,
}

rex.action{
  name = "reader_popup", title = "Reader Popup", category = "Popups",
  args = { file = "string?" },
  run = function(ctx, args) return M.toggle(ctx, "reader", args.file) end,
}

return M

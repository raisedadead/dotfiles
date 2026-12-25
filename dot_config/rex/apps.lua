local lib = require("lib")

local HOME = os.getenv("HOME")
local PATH = HOME .. "/.bin:" .. HOME .. "/.local/bin:" .. lib.PATH
local SHARE = 0.33

local function fail(err) error(err, 0) end

local function call(method, args)
  local r, err = rex.call(method, args)
  if err then fail(err) end
  return r
end

local function set_layer(sid, layer, state)
  call("session.set_layer_state", { session_id = sid, layer_id = layer.layer_id, state = state })
end

local function app(spec)
  local BIN, LABEL = spec.bin, spec.label
  local NAME = BIN:match("[^/]+$")
  local FROM = {}

  local function app_in(here)
    for bid, label in pairs(here.labels) do
      if label == LABEL then return bid end
    end
  end

  local function app_runs(sid, bid)
    local f = lib.fg(sid, bid)
    return f ~= nil and lib.runs(f, { [NAME] = true }) ~= nil
  end

  local function close(sid, bid, here)
    call("block.close", { session_id = sid, block_id = bid })
    local from = FROM[bid]
    FROM[bid] = nil
    if not (from and here.focused == bid and here.labels[from.block]) then return end
    if here.floating[from.block] then set_layer(sid, here.floating[from.block], "normal") end
    rex.session.focus_block{ session_id = sid, block_id = from.block }
    if from.zoomed then
      rex.session.zoom_block{ session_id = sid, block_id = from.zoomed, zoom = true }
    end
  end

  local function open(sid, here, src)
    local found = rex.exec({ "/bin/test", "-x", BIN })
    if not (found and found.ok) then fail(NAME .. " is not installed: " .. BIN) end
    local anchor = here.root or here.anchor
    if not anchor then fail("this tab has no tiled pane to split") end
    local cwd
    if src then
      local _, c = lib.fg(sid, src)
      cwd = c
    end
    local r, err = rex.session.new_split{
      session_id = sid, anchor_id = anchor, direction = "horizontal", side = "after",
      ratio = 1 - SHARE, focus = true,
      layout = rex.layout.block{
        flavor = lib.SHELL, label = LABEL,
        options = {
          shell = "none", login = false, command = { BIN }, env = { PATH = PATH }, cwd = cwd,
        },
      },
    }
    if not r then fail(err) end
    local bid = r.block_ids[1]
    if here.floating[src] then set_layer(sid, here.floating[src], "minimized") end
    rex.session.focus_block{ session_id = sid, block_id = bid }
    FROM[bid] = { block = src, zoomed = here.zoomed }
    return { state = "created", block_id = bid }
  end

  rex.action{
    name = spec.action, title = spec.title, category = "Panes",
    run = function(ctx)
      local sid = ctx.session_id
      local wid = ctx.block_id and lib.window_of(sid, ctx.block_id)
      local here, err = lib.where(sid, wid)
      if not here then fail(err) end
      local src = ctx.block_id or here.focused
      local open_bid = app_in(here)
      if not open_bid then return open(sid, here, src) end
      if lib.at_prompt(sid, open_bid) then
        local new = open(sid, here, src)
        call("block.close", { session_id = sid, block_id = open_bid })
        return new
      end
      if not app_runs(sid, open_bid) then
        rex.session.focus_block{ session_id = sid, block_id = open_bid }
        return { state = "focused", block_id = open_bid }
      end
      close(sid, open_bid, here)
      return { state = "closed", block_id = open_bid }
    end,
  }
end

app{
  bin = HOME .. "/.cargo/bin/rex-dossiers", label = "app:dossiers",
  action = "dossiers_toggle", title = "Toggle Dossiers",
}
app{
  bin = HOME .. "/.cargo/bin/rex-map", label = "app:map",
  action = "map_toggle", title = "Toggle Activity Map",
}

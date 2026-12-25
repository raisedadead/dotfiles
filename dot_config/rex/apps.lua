local lib = require("lib")
local side = require("side")

local HOME = os.getenv("HOME")
local PATH = HOME .. "/.bin:" .. HOME .. "/.local/bin:" .. lib.PATH

local function fail(err) error(err, 0) end

local function close(sid, bid)
  local _, err = rex.call("block.close", { session_id = sid, block_id = bid })
  if err then fail(err) end
end

local function app(spec)
  local BIN = spec.bin
  local NAME = BIN:match("[^/]+$")
  local FLOAT = "popup:app:" .. spec.name

  local function float_in(here)
    for bid, label in pairs(here.labels) do
      if label == FLOAT then return bid end
    end
  end

  local function installed()
    local found = rex.exec({ "/bin/test", "-x", BIN })
    if not (found and found.ok) then fail(NAME .. " is not installed: " .. BIN) end
  end

  local function float(ctx, here)
    local bid, err, state = lib.popup(ctx, {
      window_id = here.window_id, label = FLOAT, bounds = side.bounds(ctx.session_id),
      cmd = { BIN, "--leave" },
      options = { shell = "none", login = false, env = { PATH = PATH } },
    })
    if not bid then fail(err) end
    return { state = state or "created", block_id = bid }
  end

  rex.action{
    name = spec.action, title = spec.title, category = "Panes",
    run = function(ctx)
      local sid = ctx.session_id
      local wid = ctx.block_id and lib.window_of(sid, ctx.block_id)
      local here, err = lib.where(sid, wid)
      if not here then fail(err) end

      local open = float_in(here)
      local stale = open and not lib.popup_of(sid, open) and lib.at_prompt(sid, open)
      if not open or stale then installed() end
      if stale then
        close(sid, open)
        if ctx.block_id == open then ctx = { session_id = sid } end
      end
      return float(ctx, here)
    end,
  }
end

app{
  bin = HOME .. "/.cargo/bin/rex-dossiers", name = "dossiers",
  action = "dossiers_toggle", title = "Toggle Dossiers",
}
app{
  bin = HOME .. "/.cargo/bin/rex-map", name = "map",
  action = "map_toggle", title = "Toggle Activity Map",
}

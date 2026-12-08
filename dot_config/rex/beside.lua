local lib = require("lib")

local TITLE = "Run Beside"

local function fail(err) error(err, 0) end

local function ask()
  local cmd, why = rex.ui.input{ title = TITLE, placeholder = "Command to run beside this pane" }
  if cmd ~= nil then return cmd end
  if why == "cancelled" then return nil end
  fail(string.format("no answer to %q: %s", TITLE, tostring(why)))
end

local function anchor_of(sid, src)
  local wid, kind = lib.window_of(sid, src)
  if kind == "tiled" then return src end
  local here = lib.where(sid, wid)
  return here and here.anchor
end

rex.action{
  name = "run_beside", title = TITLE, category = "Panes",
  args = { cmd = "string?" },
  run = function(ctx, args)
    local cmd = args.cmd
    if cmd == nil then cmd = ask() end
    if cmd == nil then return { state = "cancelled" } end
    if cmd:match("^%s*$") then return { state = "empty" } end
    local sid = ctx.session_id
    local src = ctx.block_id
    if not src then
      local here, err = lib.where(sid)
      if not here then fail(err) end
      src = here.focused
    end
    if not src then fail("no pane to run beside") end
    local anchor = anchor_of(sid, src)
    if not anchor then fail("this tab has no tiled pane to split") end
    local _, cwd = lib.fg(sid, src)
    local r, err = rex.session.new_split{
      session_id = sid, anchor_id = anchor, direction = "horizontal", side = "after",
      focus = false, layout = lib.then_shell(cmd, cwd, "beside"),
    }
    if not r then fail(err) end
    return { state = "created", block_id = r.block_ids[1] }
  end,
}

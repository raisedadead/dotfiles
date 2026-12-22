local lib = require("lib")

local BIN = os.getenv("HOME") .. "/.local/bin/rextree"

local function fail(err) error(err, 0) end

rex.action{
  name = "rextree_open", title = "Open File Tree", category = "Panes",
  run = function(ctx)
    if not ctx.block_id then fail("no pane to open the file tree beside") end
    local r, err = lib.run({ BIN, "open", "--block", ctx.block_id })
    if not r then fail("cannot run rextree: " .. tostring(err)) end
    if r.ok then return { block_id = ctx.block_id } end
    local why = (r.stderr ~= "" and r.stderr or r.stdout):gsub("^rextree: ", ""):gsub("%s+$", "")
    fail(why ~= "" and why or "rextree open failed")
  end,
}

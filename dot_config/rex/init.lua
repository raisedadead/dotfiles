require("lib")
require("side")
require("workspace")
require("pickers")
require("agents")
require("beside")
require("rextree")
require("dossiers")
require("keys")

local STATE = os.getenv("XDG_STATE_HOME") or (os.getenv("HOME") .. "/.local/state")
rex.set("resume.trust.nvim", {
  command = { "nvim", "-S", rex.match.under(STATE .. "/nvim/sessions") },
})

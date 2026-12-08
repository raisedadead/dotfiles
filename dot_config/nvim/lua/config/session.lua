-- Rex resume: save a session per folder and report `nvim -S <file>` (OSC 7577).
local token = vim.env.OSC7577_TOKEN
vim.env.OSC7577_TOKEN = nil
if not token then
  return
end

local argc = vim.fn.argc(-1)
if argc > 1 or (argc == 1 and vim.fn.isdirectory(vim.fn.argv(0, -1)) == 0) then
  return
end

local dir = vim.fn.stdpath("state") .. "/sessions"

local function save()
  local name = vim.fn.sha256(vim.fn.getcwd()):sub(1, 16)
  vim.fn.mkdir(dir, "p")
  local options = vim.o.sessionoptions
  vim.opt.sessionoptions:remove("terminal")
  pcall(vim.cmd.mksession, { args = { dir .. "/" .. name .. ".vim" }, bang = true })
  vim.o.sessionoptions = options
end

local group = vim.api.nvim_create_augroup("rex_session", { clear = true })

vim.api.nvim_create_autocmd("SessionWritePost", {
  group = group,
  callback = function()
    local argv = { "nvim", "-S", vim.v.this_session }
    for i, arg in ipairs(argv) do
      argv[i] = vim.base64.encode(arg)
    end
    local body = ("pid=%d:time=%d:argv=%s"):format(vim.uv.os_getppid(), os.time(), table.concat(argv, ","))
    local mac = vim.fn.sha256(body .. ":" .. token)
    io.stderr:write("\27]7577;", body, ":mac=", mac, "\27\\")
  end,
})

vim.api.nvim_create_autocmd({ "VimEnter", "BufWritePost" }, {
  group = group,
  nested = true,
  callback = save,
})

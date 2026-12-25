local lib = require("lib")

local WAITING = { blocked = true, error = true, done = true }

local function agent_pane(sid, b)
  local f = lib.fg(sid, b.block_id)
  if f and lib.agent_in(f) then return { session_id = sid, block_id = b.block_id } end
end

local function waiting_agent(sid, b)
  local ps = lib.bcall(sid, b.block_id, "program_status")
  for _, r in ipairs(ps and ps.records or {}) do
    if r.id == nil and WAITING[r.state] then
      local w = agent_pane(sid, b)
      if w then w.state = r.state end
      return w
    end
  end
end

local function sessions()
  local a, err = rex.call("session.attach_all", { event_scope = "session" })
  if not a then return nil, err end
  return a.sessions or {}
end

local function screen_order()
  local all, err = sessions()
  if not all then return nil, err end
  local list = {}
  for _, s in ipairs(all) do
    local v = rex.session.view{ session_id = s.session_id }
    for _, w in ipairs(v and v.windows or {}) do
      for _, l in ipairs(w.layers or {}) do
        for _, b in ipairs(l.blocks or {}) do
          list[#list + 1] = {
            session_id = s.session_id, window_id = w.window_id, block_id = b.block_id,
          }
        end
      end
    end
  end
  return list
end

local function start_of(list, at, pick)
  local here = list[at]
  if not here or pick(here.session_id, here) then return at end
  local k = at
  while k > 1 and list[k - 1].window_id == here.window_id do k = k - 1 end
  return k - 1
end

local function go_next(ctx, pick)
  local list, err = screen_order()
  if not list then error(err, 0) end
  local at = 0
  for k, p in ipairs(list) do
    if p.block_id == ctx.block_id then at = k end
  end
  local from = start_of(list, at, pick)
  local w, hit
  for step = 1, #list do
    hit = list[(from + step - 1) % #list + 1]
    if hit.block_id ~= ctx.block_id then
      w = pick(hit.session_id, hit)
      if w then break end
    end
  end
  if not w then return { moved = false } end
  local _, ferr = rex.session.focus_block{ session_id = w.session_id, block_id = w.block_id }
  if ferr then error(ferr, 0) end
  local here = list[at]
  if w.session_id ~= ctx.session_id or not here or here.window_id ~= hit.window_id then
    rex.client.queue("session.select", { session_id = w.session_id, window_id = hit.window_id })
  end
  return { moved = true, state = w.state, session_id = w.session_id, block_id = w.block_id }
end

rex.action{
  name = "next_waiting", title = "Next Waiting Agent", category = "Agents",
  run = function(ctx) return go_next(ctx, waiting_agent) end,
}

rex.action{
  name = "next_agent", title = "Next Agent", category = "Agents",
  run = function(ctx) return go_next(ctx, agent_pane) end,
}

local function cwd_of(ctx)
  local src = lib.source(ctx)
  if not src then return nil, nil end
  local _, cwd = lib.fg(ctx.session_id, src)
  return src, cwd
end

local function agent_here(ctx, agent)
  local sid = ctx.session_id
  local src, cwd = cwd_of(ctx)
  if not src then error("no pane to split", 0) end
  local anchor, float, wid, kind = src, nil, lib.window_of(sid, src)
  if kind and kind ~= "tiled" then
    local here = lib.where(sid, wid)
    anchor = here and here.anchor
    if not anchor then error("this tab has no tiled pane to split", 0) end
    float = here.floating[src]
  end
  local self = ctx.block_id
  if not self then
    local here = lib.where(sid)
    self = here and here.focused
  end
  local at = self and lib.where(sid, lib.window_of(sid, self))
  local popup = at and (at.labels[self] or ""):match("^popup:") and self
  if popup then
    local p = lib.popup_of(sid, self)
    if not p or p.agent then popup = nil end
  end
  local r, err = rex.call("session.new_split", {
    session_id = sid, anchor_id = anchor, direction = "horizontal",
    side = "after", focus = true,
    layout = lib.then_shell(agent, cwd, "agent"),
  })
  if not r then error(err, 0) end
  local bid = r.block_ids[1]
  if float then
    rex.call("session.set_layer_state", {
      session_id = sid, layer_id = float.layer_id, state = "minimized",
    })
  end
  if popup then rex.call("block.close", { session_id = sid, block_id = popup }) end
  if float or popup then rex.session.focus_block{ session_id = sid, block_id = bid } end
  return { block_id = bid }
end

rex.action{
  name = "agent_here", title = "Agent Here", category = "Agents",
  run = function(ctx) return agent_here(ctx, lib.AGENT) end,
}

local at_prompt, restored = lib.at_prompt, lib.restored

local function reap(sid, bid)
  local wid = lib.window_of(sid, bid)
  local before = wid and lib.where(sid, wid)
  local _, err = rex.call("block.close", { session_id = sid, block_id = bid })
  if err then return false end
  if before and before.focused == bid and before.anchor then
    rex.session.focus_block{ session_id = sid, block_id = before.anchor }
  end
  return true
end

local RELAUNCH = { editor = lib.EDITOR }

rex.action{
  name = "agents_resume", title = "Resume After Restart", category = "Agents",
  run = function()
    local all, err = sessions()
    if not all then error(err, 0) end
    local closed, relaunched = {}, {}
    for _, s in ipairs(all) do
      local sid = s.session_id
      local bl = rex.call("session.list_blocks", { session_id = sid })
      for _, b in ipairs(bl and bl.blocks or {}) do
        local bid, label = b.block_id, b.label or ""
        local app = label:match("^popup:app:") and not lib.popup_of(sid, bid)
        if app or label:match("^popup:") and restored(sid, bid) then
          if at_prompt(sid, bid) and reap(sid, bid) then
            closed[#closed + 1] = bid
          end
        elseif RELAUNCH[label] and restored(sid, bid) and at_prompt(sid, bid) then
          local _, werr = lib.safe_write(sid, bid, RELAUNCH[label] .. "\n")
          if not werr then relaunched[#relaunched + 1] = bid end
        end
      end
    end
    return { closed = closed, relaunched = relaunched }
  end,
}

rex.action{
  name = "ask_pane", title = "Ask About This Pane", category = "Agents",
  run = function(ctx)
    local src, cwd = cwd_of(ctx)
    if not src then error("no pane to ask about", 0) end
    local b, err = lib.popup(ctx, {
      label = "popup:ask", cwd = cwd,
      cmd = { lib.BIN .. "rex-ask", src, lib.AGENT },
    })
    if not b then error(err, 0) end
    return { block_id = b }
  end,
}

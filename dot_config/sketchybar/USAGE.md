# Subscription quota

[SketchyUsage](https://github.com/raisedadead/SketchyUsage) shows the Claude and Codex quota. Install it and start its service:

```sh
brew install raisedadead/tap/sketchyusage
brew services start sketchyusage
```

The bar shows the remaining weekly quota, such as `96%`. `—` means that the weekly limit is missing or its reset has passed. `!` marks a fetch error or old data.

`— !` on both items means that the service is not running: its last heartbeat is more than 3 minutes old.

Click Claude or Codex to open the panel. Press Escape or click outside the panel to close it.

## Validation

In `dot_config/sketchybar`, run `luac -p lua/items/sketchyusage.lua`. Run `sketchybar --query sketchyusage.claude` and compare the label with the panel.

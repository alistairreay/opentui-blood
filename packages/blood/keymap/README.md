# keymap

OpenTUI's `@opentui/keymap` for Blood: layers of key bindings with priorities and focus targets, multi-key sequences,
a leader key, named commands and help data. `examples/keys` is a working app.

```blood
let map = keymap.Keymap.new(.{ escape_clears_pending: true })
let _ = map.register_timed_leader("space", 2000)
let _ = map.register_layer(.{
    commands: [keymap.Command { name: "file.save", desc: "Save" }],
    bindings: [keymap.Binding { key: "ctrl+s", cmd: "file.save" }, keymap.Binding { key: "<leader>s", cmd: "file.save" }],
})
// In opentui.run's handler, for Event.Key:
let result = map.handle_key(mut ui, key) { _, _, call =>
    if call.command == "file.save" { save() }
    .Handled
}
result.action()
// And for Event.Tick, if you use a timeout:
let _ = map.tick(mut ui, elapsed_ms) { _, _, _ => .Handled }
```

## Differences from the original

Blood cannot store closures, so whatever the original takes as a callback is a value here:

| Original | Here |
| --- | --- |
| a command's `run`, an inline handler | the closure passed to `handle_key`; `Binding.action` needs no registered command |
| `enabled: () => boolean`, reactive matchers, field compilers | `enabled`, `set_layer_enabled`, `set_command_enabled`, and `when` with `set_data` |
| addons | `KeymapOptions`, `register_leader`, `register_timed_leader`, `register_managed_textarea` |
| `on("state")`, `on("warning")`, `on("dispatch")` | `revision`, `take_diagnostics`, `take_dispatch_events` |
| `intercept("key")`, `intercept("key:after")` | code before `handle_key`, and its `KeyResult` |
| disambiguation resolvers | `KeymapOptions.disambiguation` |
| a pattern's `match` and `finalize` | `PatternMatch`, `Invocation.pattern_text` |
| `namespace` | `Command.scope`; `namespace` is a reserved word |

Not here: custom parsers, transformers and command resolvers, async commands, the graph snapshot, raw input intercepts,
the HTML, React and Solid adapters, and base-layout matching (`opentui.KeyEvent.base_code` has the key for it).
`Release` bindings work through `handle_release`: run with `RunOptions.key_releases` and pass it each `Event.KeyRelease`.

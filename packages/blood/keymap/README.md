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

## Code of your own inside the keymap

What the original takes as callbacks is a plugin here: a type that implements `keymap.Plugin` with the methods it needs,
and keeps whatever state it likes. `Extended` is a keymap with a plugin; `Both` puts two in one.

```blood
struct Vim { mode: str = "normal" }

impl keymap.Plugin for Vim {
    // Layers, commands and bindings name their condition in `enabled_when`.
    fn enabled(p: Vim, map: keymap.Keymap, name: str) -> bool { p.mode == name }
    fn key(mut p: Vim, mut map: keymap.Keymap, mut input: keymap.KeyInput) -> () {
        if input.key.name == "escape" {
            p.mode = "normal"
            input.consume()
        }
    }
}

let map = keymap.Extended.new(.{}, Vim {})
let _ = map.register_layer(.{ bindings: [keymap.Binding { key: "i", action: "insert", enabled_when: "normal" }] })
```

`Extended` has the keymap's calls under the same names; `map.map` is the `Keymap` itself.

## Differences from the original

Blood cannot store closures that capture, so callbacks are values, or methods of a plugin:

| Original | Here |
| --- | --- |
| a command's `run`, an inline handler | the closure passed to `handle_key`; `Binding.action` needs no registered command |
| a command that returns a promise | `Reply.Pending`, and `settle` with the invocation's `id` when it is over |
| `enabled: () => boolean`, reactive matchers | `Plugin.enabled` and `conditions_changed`; or `enabled`, `set_layer_enabled`, and `when` with `set_data` |
| `registerBindingFields`, `registerCommandFields`, `registerLayerFields` | `fields`, and `Plugin.field` |
| `prependBindingParser`, `prependBindingExpander` | `Plugin.parse`, `Plugin.expand` |
| layer bindings, binding and command transformers | `Plugin.layer_bindings`, `Plugin.binding`, `Plugin.command` |
| `prependCommandResolver`, `prependLayerAnalyzer` | `Plugin.resolve`, `Plugin.analyze` |
| `prependEventMatchResolver`, `registerBaseLayoutFallback` | `Plugin.match_key`, `KeymapOptions.base_layout_fallback` |
| disambiguation resolvers and `ctx.defer` | `Plugin.disambiguate` and `decide_later`, or `KeymapOptions.disambiguation` |
| a pattern's `match` and `finalize` | `PatternMatch.Custom` with `Plugin.take` and `finalize`, or the other `PatternMatch`es |
| `intercept("key")`, `("key:after")`, `("raw")` and priorities | `Plugin.key`, `key_after` and `raw`; the order in `Both` |
| `on("pendingSequence")`, `on("dispatch")` | `Plugin.pending_sequence`, `Plugin.dispatched`; or `take_dispatch_events` |
| `on("state")`, `on("warning")`, `on("error")` | `revision`, `take_diagnostics` |
| `clearBindingParsers`, `clearEventMatchResolvers` | `KeymapOptions.default_keys` and `default_event_match` set to false |
| addons | `KeymapOptions`, `register_leader`, `register_timed_leader` |
| `registerManagedTextareaLayer`, `registerEditBufferCommands`, `registerTextareaMappingSuspension` | `register_managed_textareas`, `register_edit_commands`, `suspend_textarea_keys` |
| `getGraphSnapshot`, `getHostMetadata`, `createKeyMatcher` | `graph`, `host_metadata`, `create_key_matcher` |
| `namespace` | `Command.scope`; `namespace` is a reserved word |

Plugin methods run before the built-in work of their kind. Values of fields, data and payloads are text.

- The keymap has no event loop: timers move with `tick`, and it notices a new focus at its next call, or at `follow_focus`.
- `Plugin.raw` runs when you pass what the terminal sent to `handle_raw`, before you `feed` it. `opentui.run` reads the
  terminal itself and has no place for that.
- A pending sequence that changes more than once within one call is told to the plugin once.

In an `opentui.view`, `opentui.view_keymap` (`view/keymaps`) keeps layers on elements, as `useBindings` does; `active_keys` and
`pending_sequence` are asked while the view is drawn.

Not here: the HTML host, which needs a browser's DOM.
`Release` bindings work through `handle_release`: run with `RunOptions.key_releases` and pass it each `Event.KeyRelease`.

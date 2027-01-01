# Plugins for OpenTUI in Blood

Slots that plugins fill (`SlotRegistry`, `Slot`), the hierarchical slot tree (`SlotTree`, `TreeSlot`), and plugins
loaded from shared libraries while the app runs (`PluginLoader`).

`examples/plugins` has compiled-in plugins. `examples/plugin_host` loads `examples/loaded_plugin`.

## Loading a plugin at run time

```blood
provide { std.Unsafe, opentui.Live, opentui.plugins.Live } {
    let loader = opentui.plugins.PluginLoader.new()
    match loader.load(ui, mut registry, "notes.so", opentui.plugins.as_text) { .Ok(id) => .., .Err(why) => .. }
    loader.refresh(mut ui, mut registry, mut slot)               // in place of slot.refresh
    opentui.run(mut ui, .{}) { mut ui, ev =>
        let action = loader.handle(mut ui, mut registry, ev)     // its keys, inputs, ticks
        loader.refresh(mut ui, mut registry, mut slot)
        action
    }
    loader.close(mut registry)
}
```

- The app's package needs `ffi: Ffi {}`, and `provide { std.Unsafe }` works only in `main` and tests.
- `loader.unload(mut registry, id)` takes one out. `loader.reload(ui, mut registry, id, as_text)` loads its file again,
  in the same place; if the new file does not start, the old plugin stays.
- A loaded plugin is registered like any other: order, slot modes, `update_order` and placeholders apply to it.
- If it returns an error, the registry gets it. If a Blood plugin traps, its renderables go, the error says what
  trapped, and the app goes on. A crash in C code still ends the app.
- **A loaded library runs with all the rights of the app.** Load only what you trust.

### Writing one

A package with a state, a handler and five exported functions; `guest.blood` starts with a whole one. `Remote` has the
functions of `opentui.Ui` under the same names. Build it with

```bash
blood build notes_plugin --emit cdylib -o notes.so
```

In C, or anything that can build a C library, include `opentui_plugin.h`; `test_plugin/plain.c` is a small one.

### How it works

Blood builds two kinds of shared library. We tried both.

- `--emit cdylib`, which the loader uses, has a runtime of its own, so no Blood value can cross. The plugin and the app
  trade messages (`wire.blood`): events one way, changes to the plugin's renderables the other. Any Blood version or
  language can make one, any app can load it, and a trap stays inside it.
- `--emit dylib` shares the app's runtime, and could even be handed the app's `Ui`. But the app must be built with
  `--export-rt` by the very same compiler and OpenTUI sources, tests cannot load one, and a trap ends the app.

Limits: a plugin reaches only its own renderables; frame buffers, tables, line numbers and code themes do not cross;
and by default the code of an unloaded library stays in memory (see `LoadOptions.unmap`). Linux x64 only so far.

## Listening

`registry.subscribe` and `registry.on_plugin_error` take plain functions that get the registry's context, since Blood
keeps no closures that capture. `registry.batch`, `configure` and `debug_plugin_errors` are as in the original; the
debug lines come from `take_debug_lines`, for the app to print where it likes. A `SlotTree` is asked instead:
`tree.take_change(mut watch)`.

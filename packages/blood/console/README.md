# opentui.console

OpenTUI's console overlay: a panel of log lines over the app, at any side of the screen.

```blood
let log = opentui.console.Console.new(mut ui, .{})
log.info("started")
opentui.run(mut ui, .{}) { mut ui, ev =>
    match log.handle(mut ui, ev) {
        .Handled => return .Handled,
        .Copied { text } => { let _ = ui.copy_to_clipboard(text) },
        .SaveLogs => { let _ = try log.save_logs() },
        .Ignored => if ev is .Key(key) && key.name == "`" { log.toggle() },
    }
    log.sync(mut ui)
    .Continue
}
```

While it has the focus: Up and Down (Shift for the ends), Ctrl+P and Ctrl+O for the side, + and - for the size, Ctrl+S to
save, Ctrl+Shift+C or the button to copy what the mouse selected, Escape to let go of the keys. `key_bindings` changes them.

## Differences from the original

- Blood has no `console.log` to listen in on: the app calls `log`, `info`, `warn`, `error` or `debug` with a string.
  `caller` is what debug mode shows, since Blood does not look up the caller.
- `onCopySelection` and saving are outcomes of `handle`, because Blood cannot store closures.
- Selections count cells, so they are right on lines with wide characters, where the original counts UTF-16 units.
- The original's `console.log` formats any value; this takes text.

`selection_parity/` compares its screens with `@opentui/core`. `examples/selecting` uses it.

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

## Values and errors

`log_value(value, "label")` logs anything with `@derive(Show)`, broken over lines when it is long; `inspect` gives the text.
`report(error, "doing what")` logs an error with the causes inside it and opens the console, as the original does for an
uncaught error, unless `open_on_error` is off. `Console.start` is `Console.new` that heeds `SHOW_CONSOLE`.

## Output written past the app

```blood
let out = opentui.console.Outputs.open()
let status = opentui.run(mut ui, .{ output_fd: out.output_fd() }) { mut ui, ev =>
    // ... then, last:
    out.handle(mut log, mut ui, ev)
    log.sync(mut ui)
    .Continue
}
out.close(mut log)
```

What the program, a library or a child process writes to standard output or standard error becomes log lines in place of
landing on the screen, unless `OTUI_USE_CONSOLE` is off. `claim` gives it as it was written. Output while `Ui.suspend`
holds goes to the terminal.

`out.set_mode(mut log, .Disabled)` lets output go to the terminal again and keeps the console hidden, until `.Overlay`. With
`OTUI_DUMP_CAPTURES` on, `run` prints the log when the app ends.

- `dbg(value)` writes to standard error, so in a `--dev` build its line comes with its file and line, which debug mode
  (`start_in_debug_mode`) shows.
- A crash writes its report to standard error too, where a dead program cannot show it: `Outputs.open(.{ stderr: false })`
  leaves it in the terminal.
- The pipe holds 1 MiB on Linux. One handler that writes more than that before it returns waits for itself.

## Differences from the original

- Blood has no `console.log` to listen in on: the app calls `log`, `info`, `warn`, `error`, `debug` or `log_value`. Text is
  put together with `"$name"`, not with `%s`.
- `caller` is an argument, since this version of Blood does not build `@caller`. `dbg` is the way to get it unasked.
- Errors in Blood are values and carry no stack; `report` shows what they hold.
- `onCopySelection` and saving are outcomes of `handle`, because Blood cannot store closures.
- Selections count cells, so they are right on lines with wide characters, where the original counts UTF-16 units.

`selection_parity/` compares its screens with `@opentui/core`. `examples/selecting` uses it.

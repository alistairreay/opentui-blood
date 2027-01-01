# Embedded terminal for Blood

`EmbeddedTerminal` is OpenTUI's `EmbeddedTerminalRenderable`: a terminal emulator drawn into a frame buffer. The
emulation is Blood's `vt` package (the original uses Ghostty's). `TerminalProcess` runs a program in a pseudo-terminal
and connects it, which the original leaves to the app.

```blood
let t = embedded_terminal.EmbeddedTerminal.new(mut ui, ui.root(), .{ layout: .{ width: .Percent(100.0), height: .Percent(100.0) } })
let p = embedded_terminal.TerminalProcess.spawn(t, embedded_terminal.user_shell())?
ui.focus(t.node)
let _ = opentui.run(mut ui, .{ tick_ms: 16 }) { mut ui, ev =>
    let action = t.handle(mut ui, ev)     // keys, paste, mouse, resize
    t.sync(mut ui)                        // take the layout's size and focus
    let alive = p.pump(mut t)             // output in, input out, never blocks
    t.sync(mut ui)                        // draw what changed
    if alive { action } else { .Quit }
}
let _ = embedded_terminal.TerminalProcess.close(move p)
```

This runs inside `provide { opentui.Live, embedded_terminal.Live }`; `examples/shell` is a whole app.

Closures cannot be stored in Blood, so the original's callbacks are values to take: `take_data` for `onData`,
`take_resize` for `onTerminalResize`, `take_screen_change` for `onScreenChange`. `pump` takes the first two itself.

Dragging over the terminal is part of the `Ui`'s selection: a drag may run from a text above into the terminal,
`Ui.selected_text` and `Event.Selection` have its text too, and held past an edge it scrolls the history. Call `handle` or
`sync` after each event so that it follows. `opentui/canvas_selection.blood` is how; any frame buffer can do the same.

## Differences from the original

- `max_scrollback` counts lines, not bytes.
- Programs get key releases only when the app runs with `RunOptions.key_releases`.
- A double click takes a word and a triple click a row; the original takes the one cell under either.
- A paste with Windows line ends sends one return per line, not two.
- The keypad sends plain characters in application mode even when the program resets mode 1035.
- Caps Lock and Num Lock are not in `opentui.KeyEvent`, so the Kitty keyboard's bits for them are never set.

`terminal_parity/` compares cells, encoded keys, pastes, mouse reports and query answers with `@opentui/core`.

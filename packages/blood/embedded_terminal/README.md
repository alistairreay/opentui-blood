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

## Differences from the original

- `max_scrollback` counts lines, not bytes.
- `opentui` events carry no modifier keys for the mouse and no key releases, so programs do not get those.
- Dragging selects by character; double-click word selection is not here.
- A paste with Windows line ends sends one return per line, not two.
- The cursor's shape follows the program; its colour does not.
- A shape set by a program that is still running when the app quits stays; the terminal's `reset` clears it.

`terminal_parity/` compares cells, encoded keys, pastes, mouse reports and query answers with `@opentui/core`.

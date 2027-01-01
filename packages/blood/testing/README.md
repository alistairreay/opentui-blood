# opentui.testing

OpenTUI's `@opentui/core/testing` for Blood: runs an app with no terminal, sends it what a terminal would, and looks at
what it draws. Keys and the mouse go in as bytes, so the same decoder reads them as in `opentui.run`.

```blood
test "a click counts" {
    let t = opentui.testing.TestRenderer.new(.{ width: 20, height: 3, keys: .Kitty })
    let app = build(mut t.ui)
    t.click(2, 0, .{}) { mut ui, ev => app.handle(mut ui, ev) }
    t.press("s", .{ ctrl: true }) { mut ui, ev => app.handle(mut ui, ev) }
    assert t.wait_for_frame({ frame => frame.contains("1") }) { mut ui, ev => app.handle(mut ui, ev) }?.contains("1")
}
```

Each call takes the app's handler, the one it gives to `opentui.run`, since Blood cannot store it.

- **Keys**: `press`, `press_keys`, `type_text`, `paste`, in the legacy, Kitty or `modifyOtherKeys` protocol. `key_bytes`
  gives the bytes alone.
- **Mouse**: `click`, `double_click`, `drag`, `scroll`, `move_to`, `mouse_down`, `mouse_up`, with modifiers and every button;
  `pointer` holds where it is and what is pressed.
- **Time** moves only with `advance`, the waits and the delays of typing and dragging. `ManualClock` is a clock of its own
  for code that keeps timers.
- **Waits**: `wait_for`, `wait_for_frame`, `wait_for_visual_idle` and `flush` draw until something holds, and fail with the
  last frame after a number of passes.
- **Looking**: `char_frame`, `spans` (colours, attributes, links, widths, cursor), `take_external_output` for what went above
  a split footer, and `start_recording` for every frame with its time.
- **Stand-ins**: `Capabilities` builds a terminal's answers, `MockHighlighter` a syntax highlighter that answers when told.

## Differences from the original

- `wait_for` takes passes of its own clock, not real time.
- The original's `spy` and mock streams have no use here: a handler can count, and `ui.take_raw` shows other output.
- F1 to F4 carry their modifiers, as terminals send them; the original's mock drops those.
- Mouse moves end in `M`, as terminals send them; the original's mock sends `m`.
- `MockHighlighter` answers with highlights for `highlighted_spans`, as the port's `syntax` package has no client to replace.

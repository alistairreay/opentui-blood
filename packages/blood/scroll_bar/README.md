# scroll_bar: a scrollbar on its own

OpenTUI's `ScrollBarRenderable` for the Blood port, for content you scroll yourself. (`scroll_box` has its own bar.)

```blood
let bar = scroll_bar.ScrollBar.new(mut ui, parent, .{ show_arrows: true, scroll_size: 500.0, viewport_size: 20.0 })
opentui.run(mut ui, .{ tick_ms: 50 }) { mut ui, ev =>
    if bar.handle(mut ui, ev) is .Some(row) { show_from(mut ui, row) }
    .Continue
}
```

Pass every event to `handle`; it returns the new position when it changes. Press or drag the track, hold an arrow (which
repeats only with `tick_ms` set), or focus `bar.node` and use the arrow keys, `hjkl`, Page Up, Page Down, Home and End.
The bar hides while everything fits, unless `set_visible` says otherwise. `set_arrows` and `set_track` change its looks.

Unlike the original, the thumb's size does not depend on whether the content's or the viewport's size was set first, and
letting go beside the bar without moving always ends the press.

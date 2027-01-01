# qrcode

OpenTUI's `@opentui/qrcode` for Blood: the whole encoder (versions 1 to 40, all modes, ECI, FNC1/GS1, structured append,
SVG and terminal text) and the renderable.

```blood
let code = qrcode.View.new(mut ui, ui.root(), .{ content: "https://opentui.com", scale: 2, fallback_content: "No room" })?
// At the start of opentui.run's handler, so that the code follows the window:
code.fit(mut ui)
```

`fit` lays the screen out again only when the space around the code changed. It is a call because a frame buffer
cannot measure itself during layout. Set `RunOptions.tick_ms` if the code must fit before the first key: `opentui.run`
sends no `Resize` for the window's starting size.

The React and Solid bindings of the original have no counterpart: an app or a `view` component keeps the `View`.

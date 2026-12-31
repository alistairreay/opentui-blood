# OpenTUI for Blood

Terminal user interfaces in [Blood](https://github.com/anomalyco/blood): OpenTUI's flexbox layout, drawing rules and
widgets, written in Blood. No Zig core, JavaScript runtime or C library is involved; the terminal itself is driven by
Blood's `terminal` package.

Built and tested with Blood 0.0.28 on Linux x64.

```blood
namespace hello

pub fn main() -> u8 {
    let ui = opentui.Ui.new(80, 24)
    let panel = ui.box(ui.root(), .{ border: true, border_style: .Rounded, title: "Hello", layout: .{ padding: 1, width: .Cells(40.0) } })
    let _ = ui.text(panel, .{ content: "OpenTUI, written in Blood.", fg: "#7aa2f7", attributes: opentui.BOLD })
    let _ = ui.text(panel, .{ content: "Press q to quit." })
    let status = provide { opentui.Live } {
        opentui.run(mut ui, .{}) { _, ev =>
            if ev is .Key(key) && key.name == "q" { .Quit } else { .Continue }
        }
    }
    if status == 0 { 0 } else { 1 }
}
```

## Run the examples

From `packages/blood`:

```bash
blood run hello.main
blood run form.main       # inputs, a select, Tab and Enter
blood run showcase.main   # ASCII font, tabs, highlighted code, scrolling log, slider
blood run shell.main      # two shells side by side, in embedded terminals
blood run selecting.main  # select and copy text, with a console overlay
blood run ssh_hello.main  # a guest book served over SSH (needs libssh, see ssh/README.md)
blood test
```

## Start your own app

Add a folder under `examples/` (it is picked up as a workspace member) with a `main.blood` and this `package.blood`,
changing both names:

```blood
Package {
    name: "myapp"
    caps: [.Env]
    entry: "myapp.main"
    ffi: Ffi {}
    deps: [Dep { name: "opentui", caps: [.Env], allow_ffi: true }]
}
```

`examples/form` also shows how to test an app without a terminal.

## What is here

- `Ui`: a tree of renderables: `box`, `text`, `input`, `textarea`, `select`, `tab_select`, `slider`, `scroll_box`,
  `ascii_font` and `code` (highlighting by Blood's `syntax` package, Blood source included).
- Flexbox layout, borders and titles, colours with transparency, z-order, word and character wrapping.
- Keyboard, mouse, paste, focus and resize, with events returned to one handler. `RunOptions.key_releases` adds keys coming up.
- Text selection with the mouse or Shift and the arrows, across renderables: `Event.Selection`, `Ui.selected_text`,
  `Ui.set_selection_colors`, and `Ui.copy_to_clipboard` (OSC 52).
- `clipboard/`: this machine's clipboard too. `console/`: the log overlay.
- `embedded_terminal/`: a terminal emulator renderable, and programs in pseudo-terminals to fill it.
- `ssh/`: a server that gives each SSH client its own `Ui`, like `@opentui/ssh`.
- `parity/` compares 30 scenes cell by cell with `@opentui/core`; `bench/` times both.

## Not ported yet

- Markdown, diff, text table and line number views (`code` has line numbers).
- Images, video, audio and 3D.
- React and Solid style bindings.

The Blood API is new code that follows OpenTUI's names; it does not call the Zig core's C API.

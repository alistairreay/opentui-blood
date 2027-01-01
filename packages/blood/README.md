# OpenTUI for Blood

Terminal user interfaces in [Blood](https://github.com/anomalyco/blood): OpenTUI's flexbox layout, drawing rules and
widgets, written in Blood. No Zig core or JavaScript runtime is involved; the terminal itself is driven by Blood's
`terminal` package. A few optional parts use C: audio (miniaudio), SSH (libssh), video (the `ffmpeg` program) and
embedded terminals (Blood's `pty`).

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
blood run menu.main        # all of these in a list: type to filter, Enter runs one
blood run hello.main
blood run form.main       # inputs, a select, Tab and Enter
blood run showcase.main   # ASCII font, tabs, highlighted code, scrolling log, slider
blood run reader.main     # a Markdown document that streams in
blood run shell.main      # two shells side by side, in embedded terminals
blood run review.main     # a text field with line numbers, and a diff that follows it
blood run viewer.main -- file.ts   # a file in the colours of its Tree-sitter grammar, where there is one
blood run selecting.main  # select and copy text, with a console overlay
blood run footer.main     # a prompt at the bottom, with its answers in the terminal's scrollback
blood run footer_pictures.main -- picture.png  # a live picture in such a footer, and pictures in the scrollback
blood run plugins_demo.main  # a status bar that plugins fill
blood build notes_plugin --emit cdylib -o notes.so
blood run plugin_host.main -- notes.so   # loads, reloads and unloads that plugin while it runs
blood run todo.main       # a to-do list written as a view of its state
blood run keys.main       # key sequences, a leader key, animation and a QR code
blood run cube.main       # a 3D cube with post-processing effects
blood run physics.main    # crates that fall, pile up and burst
blood run star.main       # OpenTUI's golden star
blood run lights.main     # teapots under moving lights, in fog
blood run fractal.main    # shaders, as Blood functions and in WGSL
blood run model.main -- thing.glb   # a viewer for glTF, OBJ and STL
blood run gallery.main -- picture.png
blood run cinema.main -- film.mp4   # needs ffmpeg
blood run jukebox.main -- song.mp3
blood run radio.main -- http://station/stream cover.jpg   # internet radio with titles
blood run layout_demo.main # flexbox: the same boxes in a few arrangements, wrapped and placed
blood run layers.main     # z-order, opacity, see-through colours and dialogs
blood run mouse_demo.main # a trail, drag and drop, and pointer shapes
blood run sticky.main     # a log that stays at its end, in a scroll box
blood run words.main      # wrapping, ellipses, styles and links
blood run table_demo.main # a table whose options switch while it shows
blood run controls.main   # sliders, lists, tabs and large letters, as a view
blood run components.main # components, signals, a timeline, a portal and an error boundary
blood run which_key.main  # keys that come and go with the parts of a view
blood run editor.main     # a text field with undo, and ranges that act as one character
blood run blocks.main     # a Markdown code block shown as a widget
blood run keylog.main     # every key as the terminal sent it
blood run live_demo.main  # who keeps frames coming, and the debug overlay
blood run desktop.main    # title, notifications, program status, cursor and theme
blood run palette_demo.main  # the terminal's own colours
blood run easing.main     # every easing curve, and nested timelines
blood run canvas.main     # shades, pixels and grids drawn by hand
blood run puzzle.main     # a sliding puzzle whose tiles are one video (-- film.mp4, needs ffmpeg)
blood run recorder.main   # a level meter for the microphone, and its playback
blood run sprites.main    # sprite animation, a burst and a fountain of particles
blood run ssh_hello.main  # a guest book served over SSH (needs libssh, see ssh/README.md)
blood run ssh_lobby.main  # middleware, several questions at login, several shells over one connection
blood test                # every package; needs a C compiler, libssh-dev, libtree-sitter-dev and ffmpeg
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
  `ascii_font`, `text_table` and `code` (highlighting by Blood's `syntax` package, Blood source included).
- Layout by a port of Yoga, with every layout option of OpenTUI (percentages for margins, paddings and gaps are `pct(10.0)`),
  borders with a style and colour per side or characters of your own, titles, colours with transparency, z-order, word and
  character wrapping. `YogaTree` (`opentui/yoga.blood`) is the layout engine on its own, like `@opentui/core/yoga`.
- Moving and finding nodes: `Ui.add`, `insert_before`, `detach`, `parent_of`, `find_under`; `Ui.tree_text` and
  `hit_grid_text` show the tree and what the mouse meets.
- Keyboard, mouse, paste, focus and resize, with events returned to one handler. `RunOptions.key_releases` adds keys coming up.
- `Ui.set_hooks` gives one node functions of its own (mouse, drags and drops, keys, pastes, sizes, updates, painting,
  removal), and `Ui.custom` makes a renderable of your own. Each is a plain function with a number for context, as Blood
  cannot keep a closure that captures. `Event.PasteStart` lets the app keep a paste; `Ui.add_input_handler` and
  `Ui.subscribe_osc` see the terminal's input before it is decoded.
- Text selection with the mouse or Shift and the arrows, across renderables and by the cells of a table: `Event.Selection`,
  `Ui.selected_text`, `Ui.selection`, `Ui.set_selection_colors`, and `Ui.copy_to_clipboard` (OSC 52).
- Scroll boxes that scroll both ways, with bars to drag, arrows, a start that sticks to an edge, scrolling to a child,
  anchors and acceleration.
- Text fields an app can drive (`opentui/text_field.blood`): key bindings, editing, selecting, cursor places, highlights with
  named styles (`StyleSet`), and traits. `Event.CursorChange` tells where the cursor went.
- Styled text in short, `styled("Hello {}", [bold(red("you"))])`, and a `Text` as a tree of nodes that take over their
  parent's style (`Ui.edit_text_tree`). `TextBuffer`, `TextBufferView` and `Editor` do without a `Ui`.
- Options that change after creation: `ui.change_select(id) { mut o => o.wrap_selection = true }`, and the same for tab
  selects, sliders and ASCII fonts.
- [`tree_sitter/`](tree_sitter/README.md): highlighting with Tree-sitter grammars that the app finds while it runs. Code,
  Markdown and diffs use it once it is connected, and Blood's `syntax` lexer until then. `SyntaxStyle` holds the colours;
  `tree_sitter_to_styled_text`, `hast_to_styled_text` and `detect_links` make spans.
- [`markdown/`](markdown/README.md): a Markdown renderable, whole or streaming, with highlighted code, tables and links,
  inline hooks with click targets, and block renderers of your own.
- `Ui.line_numbers`: a gutter of numbers and signs, with a colour behind any line, beside code, text or a textarea.
- `diff_view/`: unified and split diffs. `scroll_bar/`: a scrollbar for content you scroll yourself.
- `clipboard/`: this machine's clipboard too, text and pictures, over X11, Wayland and Windows. `console/`: the log overlay,
  which can also catch what is written to standard output and standard error.
- [`view/`](view/README.md): describe the screen from your state and only what changed is applied, as with the React and Solid
  bindings: an element for every renderable, inline text, components with state, signals, portals, error boundaries, timelines,
  several roots, a view in the scrollback and a test helper. `view/images`, `view/video`, `view/terminals`, `view/plugins` and
  `view/keymaps` add pictures, videos, terminals, plugin slots and key layers. `Ui.update_input` and its like
  (`opentui/update.blood`) change a renderable's options in place without a view.
- `keymap/`, `animation/`, `qrcode/`: the keymap package with plugins of your own, timelines and easing, and QR codes.
- `testing/`: runs an app with no terminal, with keys and the mouse as real bytes, waits, a clock and a frame recorder.
- `images/`, `video/`, `audio/`: pictures (Kitty, Sixel or block characters), video with sound, and the audio engine. On
  the same machine Kitty pictures go through shared memory ([`images/`](images/README.md)).
- `fetch/`, `fetch_http/`: getting URLs beside the event loop, for pictures and audio streams. HTTPS is Blood's own and early
  pre-alpha.
- `three/`: a software 3D renderer in place of three.js, with its materials, lights, shadows and model files, and shaders
  as Blood functions or WGSL. `physics2d/`: rigid bodies, for its physics explosions. `post/`: the post-processing filters.
- `embedded_terminal/`: a terminal emulator renderable, and programs in pseudo-terminals to fill it.
- [`ssh/`](ssh/README.md): a server that gives each SSH client its own `Ui`, like `@opentui/ssh`, with middleware.
- Frames: `run` draws when something changed, at most `max_fps` (60) times a second, and sleeps in between. It runs at
  `target_fps` (30) after `Ui.start` and while something is live (`request_live`, `set_live` on a node,
  `request_animation_frame`). `on_animation_tick` and `set_animation_fps` tick at a rate of their own on one clock, so equal
  rates share frames. `add_frame_callback` and `add_post_process` run with each frame, in order.
- `Ui.buffer` and `Ui.draw` take OpenTUI's drawing calls (`opentui/drawing.blood`): boxes, grids, part of another buffer, text
  cut with an ellipsis or partly selected, shades and pixels as characters, direct access to the cells.
- Colours of the terminal's own: `Rgba.from_index(4)`, `Rgba.default_foreground()`, or `ansi(4)` and `default-background` where
  a colour is a text.
- The terminal: title, desktop notifications, cursor shape and colour, mouse pointer, program status, dark or light theme
  (`Ui.theme_mode`), palette (`Ui.request_palette`), window focus, and `Ui.suspend` to lend the terminal to another program. While the app runs: the mouse
  (`set_use_mouse`, `set_mouse_movement`), what the Kitty keyboard reports (`set_kitty_keyboard`), synchronized output and the
  terminal's own background (`set_terminal_background`).
- A terminal that reads slowly never holds the app up: what it has not taken waits, no new frame is made until then, and keys
  are handled all the while.
- `RunOptions.screen_mode`: the alternate screen, the main one, or `.SplitFooter`: the app keeps some rows at the bottom, and
  `Ui.print`, `Ui.write_to_scrollback`, `Ui.scrollback_surface` and captured standard output go above it into the
  terminal's scrollback.
- Extmarks in inputs and textareas (`Ui.create_extmark`), a debug overlay (`Ui.toggle_debug_overlay`) and
  `Ui.time_to_first_draw`.
- [`plugins/`](plugins/README.md): slots that plugins fill, the slot tree, and plugins loaded from shared libraries
  while the app runs, written in Blood or C.
- `render` and `frame` redo only what changed since the last call: nothing, a text's rows, the painting, or layout and
  painting. `Ui.touch` forces all of it. `retained/` checks this against full redraws over random changes.
  Truecolour full-screen frames go to the terminal through OpenTUI's own kind of writer (`opentui/output.blood`);
  others through Blood's `terminal` package.
- `parity/` compares 30 scenes cell by cell with `@opentui/core`; [`bench/`](bench/README.md) times both.
  `core_parity/` compares wrapping and layout over random cases, and runs Yoga's own layout tests.
  `widgets_parity/` does the same for scroll boxes, text, text fields, lists and selecting in tables, `selection_parity/` for
  selecting, `markdown_parity/` for tables and Markdown, `syntax_parity/` for highlighting, `renderer_parity/` for the split
  footer, extmarks and drawing.

## Not ported

- React and Solid themselves, and JSX (`view/` is the Blood way to describe a view). It has no `createEffect`, and a component is
  the smallest part that is drawn again.
- three.js itself: `three/` draws on the CPU and leaves out environment maps, morph targets and a few other parts
  ([its README](three/README.md) lists them).
- The original's built-in grammars are not in the repository: `tree_sitter/get_grammars.sh` downloads and builds them. There is no `updateAssets`.
- What only JavaScript needs: the runtime plugins for Bun, the bundler helpers, the handles of the native library, and option
  names parsed from strings (`parseAlign` and its like), which are enums here.
- The keymap's HTML host, which needs a browser.

Where `run` differs from `createCliRenderer` on purpose: the Kitty keyboard is asked for everything unless
`kitty_keyboard` says otherwise, `resize_debounce_ms` is 0 and not 100, and errors in hooks reach `Event.HandlerError` or
`Event.RenderError` through `Ui.report_error`, as Blood does not build a program with an error that nobody handles.

## Signals, streams and the environment

`run` ends when `RunOptions.stop_fd` can be read, and puts the terminal right. Signals are a use for that; they need the
`.Process` capability, which the library does without:

```blood
let signals = std.sys.Signals.open([std.sys.Signal.Term])?
let fd = if std.sys.Signals.poll_fd(signals) is .Some(f) { f.raw_fd() } else { -1 }
let status = opentui.run(mut ui, .{ stop_fd: fd }) { mut ui, ev => app.on(mut ui, ev) }
signals.close()?
```

`input_fd` and `output_fd` take other descriptors, and with `width` and `height` they need not be a terminal. `remote`,
`environment` and `forward_env_keys` then say what the other end is like.

These variables count for more than the options. `EnvRegistry.new().markdown()` prints them, and takes an app's own.

| Variable | What it does |
| --- | --- |
| `OTUI_USE_ALTERNATE_SCREEN` | the alternate screen, or the main one |
| `OTUI_OVERRIDE_STDOUT` | whether standard output goes above a split footer |
| `OTUI_SHOW_STATS` | the debug overlay from the start |
| `OTUI_DEBUG`, `OTUI_STDIN_LOG` | keep raw input for `Ui.debug_inputs`, or write it to a file |
| `OTUI_DUMP_CAPTURES` | print the console's log and captured output at the end |
| `OTUI_STDOUT_THREAD` | off: wait for the terminal at each write |
| `OTUI_PALETTE_IDLE_TIMEOUT_MS` | how long to wait for an old tmux's colours |

One limit of the compiler shows in apps: a function that takes `ui` and a closure, such as `Keymap.tick`, cannot be given a
closure that captures a loop's variable, or something you move away later (`UseUninit`). Copy it to a variable outside the
loop first. `Ui.draw`, `feed` and `dispatch_key` are free of this.

Each package's README lists its own smaller gaps.

The Blood API is new code that follows OpenTUI's names; it does not call the Zig core's C API. It has been built and
tested on Linux x64 only. The macOS paths (shared-memory pictures, the clipboard) have never been run, and the Windows
clipboard has been compiled and never run.

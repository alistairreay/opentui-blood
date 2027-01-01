# opentui.clipboard

Copying text to the terminal's clipboard, to this machine's, or to both, and reading this machine's: text and pictures.

```blood
// main:
provide { opentui.Live, opentui.clipboard.Library } {
    provide { opentui.clipboard.Native(.{}) } { ... }
}

let clip = opentui.clipboard.Clipboard.new()
let id = clip.write_text(mut ui, "text", .AllAvailable)?
let id = clip.read(["image/png", "text/plain"])?
clip.cancel(id)

// on every event or tick while clip.is_busy(), for instance after ui.wake_after(10):
for e in clip.poll(mut ui) { match e { .Written { id, result } => ..., .Read { id, result } => ..., .Cleared { .. } => ... } }
```

Nothing here waits. `examples/selecting` shows it whole.

- `Clipboard` is the original's `createClipboard`: destinations `TerminalOnly`, `HostOnly`, `BestAvailable` and
  `AllAvailable`; in a remote terminal this machine's clipboard is left alone unless `allow_remote_host`; the terminal is
  written last, and with several copies under way the newest wins.
- The terminal's clipboard goes through OSC 52, which also works over SSH and inside tmux and screen. `opentui` alone does
  that: `Ui.copy_to_clipboard`, `Ui.clear_clipboard`, `Ui.can_copy`.
- `Host` is this machine's clipboard, the original's `createHostClipboard`. Write a layer for it to use another one. There are:
  - `Native(options)`, on a thread of its own: X11 and Wayland (`ext-data-control-v1`, `wlr-data-control-unstable-v1`, and under
    WSL a small focused window), spoken over their sockets with no library, and Windows. `HostOptions` has the limits of the
    original and `wayland_seat`. Text written to X11 or Wayland can be pasted for as long as the process runs.
  - `NoHost`, where every job ends `Unsupported`.
- Pictures are read as PNG, JPEG, WebP, GIF or any other type asked for. Where a PNG is wanted and only a BMP is there, it is
  converted; `bmp_to_png` does the same for bytes of your own.
- `opentui.clipboard.copy`, `read_text` and the other plain functions are for scripts: they run `wl-copy`, `xclip`, `xsel` or
  `pbcopy` and wait for them. What those copy stays after the process has ended.

## Differences from the original

- Answers come from `poll`, not from promises.
- On macOS, `Native` runs `pbcopy`, `pbpaste` and `osascript`. The original calls AppKit through an Objective-C file, which
  cannot be compiled here.
- Where neither X11 nor a Wayland data-control protocol is there (GNOME without Xwayland), `Native` tries `wl-copy` and
  `wl-paste`; the original answers `unsupported`.
- Other types than text and the four kinds of picture can be read too, and a BMP becomes a PNG on X11 and every Wayland
  compositor, not only under WSL.

## What was tried

X11 on Xvfb, with `xclip` and `xsel` on the other side; Wayland on sway 1.9 (wlr protocol), with `wl-copy` and `wl-paste`; the ext
protocol, two seats and the WSL window against `fake_compositor.py`. The Windows part compiles and links with MinGW and has not
been run. The macOS part has been neither compiled nor run. Tests that need Xvfb or Python pass without doing anything where
those are missing.

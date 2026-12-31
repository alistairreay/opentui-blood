# opentui.clipboard

Copying text to the terminal's clipboard, to this machine's, or to both, and reading this machine's.

```blood
let result = opentui.clipboard.copy(mut ui, "text", .BestAvailable)
let text = opentui.clipboard.read_text()
```

- The terminal's clipboard goes through OSC 52, which also works over SSH and inside tmux and screen. `opentui` alone does
  that: `Ui.copy_to_clipboard`, `Ui.clear_clipboard`, `Ui.can_copy`.
- This machine's goes through `wl-copy` and `wl-paste` (Wayland), `xclip` or `xsel` (X11), or `pbcopy` and `pbpaste` (macOS).
  In a remote terminal it is left alone unless `allow_remote_host`.

## Differences from the original

- The original talks to X11, Wayland, macOS and Windows itself; this needs one of those programs, and has no Windows.
- Calls block until the program ends, for at most `timeout_ms`, so there is no cancelling and no queue of operations.
- X11 images are read as `xclip` offers them, without conversion. Clearing needs `wl-copy` or `xsel`.

Tried with `xclip` and `xsel` on an X server. The Wayland and macOS commands have not been run.

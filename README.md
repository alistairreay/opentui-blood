# Omarchy screensaver, in Blood

A port of `omarchy-screensaver` 1.4.0, the native screensaver Omarchy 4.6 runs: one Wayland
overlay per display, 37 text effects from `ttfx` 0.5.1 at 120 steps a second, the same options,
art files, lock file and exit rules. It is pure Blood with no dependencies: it speaks the Wayland
protocol itself and rasterises the bundled font itself.

OpenTUI is not used. The original draws pixels to Wayland shared memory, not to a terminal.

## Build and try

Needs Blood 0.0.30.

```sh
blood build --release saver.main -o omarchy-screensaver
./omarchy-screensaver force                       # run it now; any key or mouse move ends it
./omarchy-screensaver force --effect matrix       # one effect
./omarchy-screensaver --help
```

The build targets x86-64-v3 (AVX2: Intel Haswell, AMD Zen or newer). For an older CPU, build
with `BLOOD_CPU=generic`.

## Use it as Omarchy's screensaver

Omarchy starts and stops the screensaver by its path, so it has to replace the packaged binary:

```sh
sudo install -m755 omarchy-screensaver /usr/lib/omarchy-screensaver/omarchy-screensaver
sudo pacman -S omarchy-screensaver   # to go back
```

A package update puts the original back. Idle timing, locking, the on/off toggle and the art
(`~/.config/omarchy/branding/screensaver.txt`) stay Omarchy's.

## Tests

```sh
blood check . && blood lint && blood test
blood run --release saver.tools.golden.main -- 200x50      # whole output against ttfx's hashes
blood build --release saver.main -o /tmp/ss
tools/overlay_test.py /tmp/ss                              # needs sway, grim and wtype
```

`golden` compares every frame of all 37 effects with the SHA-256 that ttfx publishes for seed 1
at 100x30, 200x50 and 400x100. All 111 matched on 1 January 2027.

## Not covered by those checks

- Nothing has run on a real Hyprland desktop: focus moving between displays, the real `hyprctl`,
  120 Hz screens, fractional scaling and touch are untested.
- ttfx's hashes are for text filling the canvas at 60 fps. Centred text on a larger canvas at
  120 Hz is covered by this port's own tests, not compared with the original, which was never
  built here.
- Glyph edges may differ very slightly from the original's font library (fontdue).

## Differences from the original

- A second buffer per display is allocated if the compositor is slow to return the first.
- A small `sh` process restores the cursor if the program crashes.
- `--help` and headless output name Blood as the backend; some error wording differs.

## Layout

`engine/` the effect engine, `effects/` one file per effect (see `PORTING.md`), `display/`
Wayland, rasteriser and program behaviour, `frame/` the grid between them. Licences and notices
for the originals and the font are in `licenses/` and `assets/`.

# Omarchy screensaver, in Blood

A port of `omarchy-screensaver` 1.4.0, the native screensaver Omarchy 4.6 runs: one Wayland
overlay per display, 37 text effects from `ttfx` 0.5.1 at 120 steps a second, the same options,
art files, lock file and exit rules. It is pure Blood with no dependencies: it speaks the Wayland
protocol itself and rasterises the bundled font itself.

OpenTUI is not used. The original draws pixels to Wayland shared memory, not to a terminal.

## Build and try

Built with Blood 0.0.30; 0.0.29 builds it too.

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

## Audio reactivity (experimental)

Off unless asked for. With it, effects dim slightly while music plays, return to full brightness on
each beat and run up to twice as fast with the bass. In silence the picture is exactly the usual one.

```sh
./omarchy-screensaver force --audio
# for the screensaver Omarchy starts by itself, which gets no arguments:
mkdir -p ~/.local/state/omarchy/toggles
touch ~/.local/state/omarchy/toggles/screensaver-audio    # rm it to switch off again
```

- It hears only what the default output plays (its monitor), never a microphone. Sound is measured
  and dropped; nothing is stored or sent.
- It speaks the PulseAudio protocol to `pipewire-pulse` or PulseAudio over the local socket, with no
  library and no helper program. Without a server it says nothing and carries on as usual, trying
  again every 5 seconds.
- Brightness never drops below 65 % or jumps, and there are at most three pulses a second. It has
  not been assessed for photosensitive epilepsy.
- An idle output may still go to sleep while it listens.
- Extra CPU while music plays, on one core of the test machine at 1920x1080 and 120 Hz: 0 to 1 % in
  the screensaver, 1 % in PulseAudio. None measurable in silence.

For other programs, such as a visualiser, `saver.audio.Listener` gives the same numbers:

```blood
let ears = saver.audio.Listener.new()
// Many times a second; never waits:
ears.poll()
let levels = ears.levels()    // level, bass, beat and 32 bands from 40 Hz to 16 kHz, all 0 to 1
```

`blood run --release saver.tools.levels.main -- 10` prints them for ten seconds.

## Touch Bar (experimental)

Off unless asked for, with `--touchbar` or the flag file
`~/.local/state/omarchy/toggles/screensaver-touchbar`. It has never run on a real Touch Bar, and
not every Mac setup can be drawn to: see [touchbar/README.md](touchbar/README.md). With T1Bridge, start it
as `tools/t1bridge-run ./omarchy-screensaver force --touchbar`.

## Tests

```sh
blood check . && blood lint && blood test
blood run --release saver.tools.golden.main -- 200x50      # whole output against ttfx's hashes
blood build --release saver.main -o /tmp/ss
tools/overlay_test.py /tmp/ss                              # needs sway, grim and wtype
blood build --release saver.tools.levels.main -o /tmp/levels
tools/audio_test.py /tmp/ss /tmp/levels                    # needs sway, grim, pulseaudio; pipewire too if there
```

`golden` compares every frame of all 37 effects with the SHA-256 that ttfx publishes for seed 1
at 100x30, 200x50 and 400x100. All 111 matched on 1 January 2027.

## Not covered by those checks

- Nothing has run on a real Hyprland desktop: focus moving between displays, the real `hyprctl`,
  120 Hz screens, fractional scaling and touch are untested.
- Audio reactivity has only heard generated tones and drum beats through null sinks, not real music
  or sound cards.
- ttfx's hashes are for text filling the canvas at 60 fps. Centred text on a larger canvas at
  120 Hz is covered by this port's own tests, not compared with the original, which was never
  built here.
- Glyph edges may differ very slightly from the original's font library (fontdue).

## Differences from the original

- A second buffer per display is allocated if the compositor is slow to return the first.
- A small `sh` process restores the cursor if the program crashes.
- Optional audio reactivity, which the original does not have.
- `--help` and headless output name Blood as the backend; some error wording differs.

## Layout

`engine/` the effect engine, `effects/` one file per effect (see `PORTING.md`), `display/`
Wayland, rasteriser and program behaviour, `audio/` listening and reacting to sound, `touchbar/` the
Touch Bar show, `frame/` the grid between them. Licences and notices
for the originals and the font are in `licenses/` and `assets/`.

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

That builds for the machine you are on, and a recent one: AVX2 on x86-64, ARMv8.2 on 64-bit ARM. The
next section has the flags for others.

## iPads and Macs

`tools/build-targets.sh` builds `build/omarchy-screensaver-TARGET` for each of these, or only for those
you name:

| Target | For | Built with |
|---|---|---|
| `ipad3` | iPad 3 (A5X) | `--target linux-armv7 --cpu cortex-a9`, NEON |
| `ipad-mini-2` | iPad mini 2 (A7), any other 64-bit ARM | `--target linux-arm64`, `BLOOD_CPU=generic` |
| `mac-arm` | Apple silicon Macs | `--target linux-arm64` |
| `mac-intel` | Intel Macs with AVX2, most from 2013 on | `--target linux-x64` |
| `mac-intel-old` | older Intel Macs | `--target linux-x64`, `BLOOD_CPU=generic` |

`BLOOD_CPU=generic` matters on the A7: by default Blood uses ARMv8.1 atomics, which it does not have.

Blood itself has no 32-bit ARM. For the iPad 3 use the port at
[alistairreay/blood](https://github.com/alistairreay/blood), tag `v0.0.29-linux-armv7-neon`,
whose release has a built compiler for x86-64 Linux:

```sh
BLOOD_ARMV7=/path/to/that/blood tools/build-targets.sh ipad3
tools/build-targets.sh ipad-mini-2 mac-arm
BLOOD_ARMV7=/path/to/that/blood tools/build-targets.sh --check     # all, and test them under qemu
```

`--check` looks for instructions the processor lacks, then runs the program, `golden` and `speed`. On
2 January 2027 all 37 effects matched ttfx's hashes at 100x30 and 200x50 on all five, so 32-bit ARM
computes the same picture. `tools/overlay_test.py` takes a wrapper script that starts qemu in place
of the binary, and passed for both iPads that way. None of this says how fast it is, and nothing has
run on the devices themselves.

In calls to C, use `CSize`, `CSsize`, `COff` and `CULong` for what is a word in C; the 32-bit compiler
refuses most plain `u64` and `i64`. Structures in `display/wayland/sys.blood` are laid out for both sizes.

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

## Drawing with the GPU (experimental)

Off unless asked for, because it has not run on a real GPU yet:

```sh
./omarchy-screensaver force --gpu        # --no-gpu overrides the file below
touch ~/.local/state/omarchy/toggles/screensaver-gpu    # for the one Omarchy starts
```

It draws with OpenGL ES 2 into buffers from GBM and hands them to the compositor as dmabufs, without
a copy. `libEGL.so.1`, `libGLESv2.so.2` and `libgbm.so.1` are opened at run time and only then, so
the program needs none of them. If anything is missing or fails, at the start or later, one line on
stderr says what and the CPU draws. The static (musl) build always draws on the CPU: it cannot open
libraries.

- The compositor has to offer `linux-dmabuf` version 4 and draw with a GPU itself (wlroots, labwc,
  Sway, Hyprland). One that draws in software, as Omarchy A does on iPads without the GPU desktop,
  offers none.
- Each frame is a clear and two draw calls at most: plain rectangles, then letters from one texture.
  Nothing blends and black is never drawn, which suits PowerVR and Apple GPUs. On the CPU that is
  about 0.1 ms a frame at 2048x1536 on the test machine, Mesa's share included and the kernel
  driver's not. Drawing on the CPU takes 0.1 to 0.6 ms on average there.
- Buffers are asked for as ones the display can show directly. On an iPad 3 the compositor then need
  not copy the screen, if the picture is not turned.
- Pixels are those of the CPU, except that edges of letters can be 1/255 off.
- `SSAVER_GPU_NODE=/dev/dri/renderD129` picks another device than the compositor's.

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
tools/gpu_check.sh 2048 1536 2 200                         # GPU pixels against the CPU's; needs Mesa
tools/gpu_test.py /tmp/ss                                  # GPU buffers and fallbacks; needs Mesa and cc
blood build --release saver.tools.levels.main -o /tmp/levels
tools/audio_test.py /tmp/ss /tmp/levels                    # needs sway, grim, pulseaudio; pipewire too if there
```

`golden` compares every frame of all 37 effects with the SHA-256 that ttfx publishes for seed 1
at 100x30, 200x50 and 400x100. All 111 matched on 1 January 2027.

## Not covered by those checks

- Nothing has run on a real Hyprland desktop: focus moving between displays, the real `hyprctl`,
  120 Hz screens, fractional scaling and touch are untested.
- GPU drawing was checked with Mesa's software OpenGL and a stand-in for the driver's buffers. Real
  drivers, waiting for the GPU between programs, direct display and speed are untested.
- Audio reactivity has only heard generated tones and drum beats through null sinks, not real music
  or sound cards.
- ttfx's hashes are for text filling the canvas at 60 fps. Centred text on a larger canvas at
  120 Hz is covered by this port's own tests, not compared with the original, which was never
  built here.
- Glyph edges may differ very slightly from the original's font library (fontdue).

## Differences from the original

- A second buffer per display is allocated if the compositor is slow to return the first.
- A small `sh` process restores the cursor if the program crashes.
- Only changed cells are redrawn, and the compositor is told of them in up to 64 pieces; the
  original redraws one rectangle around them all.
- Optional drawing with the GPU, which the original does not have.
- Optional audio reactivity, which the original does not have.
- `--help` and headless output name Blood as the backend; some error wording differs.

## Layout

`engine/` the effect engine, `effects/` one file per effect (see `PORTING.md`), `display/`
Wayland, rasteriser and program behaviour, `audio/` listening and reacting to sound, `touchbar/` the
Touch Bar show, `frame/` the grid between them. Licences and notices
for the originals and the font are in `licenses/` and `assets/`.

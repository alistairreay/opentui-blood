# Touch Bar

An optional second show on a MacBook Pro's Touch Bar: one line of text in the screensaver's
effects, and sound bars behind it when levels are given. The text is the first line of
`~/.config/omarchy/branding/touchbar.txt`, or "omarchy". `touchbar.blood` has the interface.

## What it can drive

It draws through one of two outputs. Where T1Bridge's socket, `/run/t1bridge/touchbar.sock`, is
there, it uses T1Bridge (below) and nothing else. Otherwise it drives the display itself.

For that, the strip has to be a display: the kernel's `appletbdrm` driver, which appears only when the
Touch Bar's USB device is in configuration 2. It starts in configuration 1, where the chip itself
draws the keys and no program can draw anything.

| Mac | Touch Bar | Works here |
|---|---|---|
| T2, 2018 to 2020 (`05ac:8302`), as Omarchy sets it up | built-in keys, configuration 1 | no |
| T2, configuration 2, Linux 6.15 or later | `appletbdrm` | yes, if nothing else holds it |
| T1, 2016 and 2017 (`05ac:8600`), standard kernel | configuration 1, no driver | no |
| T1 with T1Bridge running | T1Bridge has the display and shows our pictures | yes, once its own controls are stopped |
| T1, configuration 2, with a patched `appletbdrm` from outside the kernel | display | should, if nothing else holds it |

Two programs usually hold it. `tiny-dfr` does for as long as it runs. Hyprland takes every
display of its seat when it starts, this one too, unless a udev rule gives the strip a seat of its own
(tiny-dfr comes with one) or `AQ_DRM_DEVICES` names only the real graphics cards. With a seat of its
own, the strip is open only to root and the group `video`.

The screensaver changes none of this. If it cannot use the strip it says why, once, and goes on.

## T1Bridge

[T1Bridge](https://github.com/standardagents/t1bridge) runs the strip of the 2016 and 2017 Macs and
lets one program at a time draw on it. Normally that is its own controls, the user service
`t1-touchbar.service`. Everybody else waits in a queue, so the controls have to be stopped first. The
screensaver never does that itself; `tools/t1bridge-run` does, and starts them again when the
command ends, even if it crashes:

```sh
tools/t1bridge-run ./omarchy-screensaver force --touchbar
```

To have it each time Omarchy starts the screensaver (not tried on a real desktop yet), install the
program under a second name and put this script in its place, executable. Omarchy stops the
screensaver by its path, which both names contain. A package update undoes this.

```sh
#!/bin/sh
# /usr/lib/omarchy-screensaver/omarchy-screensaver
exec /usr/local/bin/t1bridge-run /usr/lib/omarchy-screensaver/omarchy-screensaver-blood "$@"
```

- It runs as you, never as root. You must be in the group `t1bridge` and be the one at the screen.
- If the strip is not free within three seconds it says so and leaves the queue.
- While it draws there is no Esc, no function or media key and no Touch ID picture on the strip, and
  touching the strip does not end the screensaver.
- On exit it blanks the strip, waiting at most a quarter of a second for that. After a crash T1Bridge
  lets its next client in at once, but the last picture stays until that one draws.
- If T1Bridge ends the connection, for example when another user comes to the screen, the show is over
  until the next start.

## How it behaves as a display

- It recognises the strip in sysfs and opens no other display.
- It never takes the strip from another program.
- Opening waits for the strip, normally for milliseconds, and up to about two seconds if it does not answer.
  After that only closing waits.
- On exit it puts back an earlier picture if there was one, and otherwise clears the strip. After a crash the
  kernel clears it.
- It does not touch the strip's brightness. At 0 (`/sys/class/backlight/appletb_backlight`) nothing shows.

## Try it

```sh
blood build --release saver.tools.touchbar.main -o /tmp/tb
/tmp/tb preview /tmp/strip.ppm 2008 60 10 rain bands   # pictures, no hardware needed
/tmp/tb live 20                                        # the real strip, sound made up
tools/touchbar_test.sh /tmp/tb                         # all system calls, against a stand-in
tools/t1bridge_test.sh /tmp/tb                         # the same with a stand-in for T1Bridge
```

With T1Bridge, the live one is `tools/t1bridge-run /tmp/tb live 20`.

Sources: Linux `drivers/gpu/drm/tiny/appletbdrm.c`, `drivers/hid/hid-appletb-{kbd,bl}.c` and
`drivers/gpu/drm/drm_auth.c`; `tiny-dfr`'s `display.rs` and udev rules; Hyprland's `aquamarine`; the Arch wiki
page MacBookPro14,2 for T1. For T1Bridge: `docs/interfaces.md` ("Touch Bar hardware IPC v1" and "Renderer
selection v1"), with `crates/t1-touchbar-hw/src/{wire,packet,service,frame_state}.rs` and
`crates/t1-platform/c/t1_frame_memfd.c`, at commit 81cbdf8.

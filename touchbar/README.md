# Touch Bar

An optional second show on a MacBook Pro's Touch Bar: one line of text in the screensaver's
effects, and sound bars behind it when levels are given. The text is the first line of
`~/.config/omarchy/branding/touchbar.txt`, or "omarchy". `touchbar.blood` has the interface.

## What it can drive

The strip has to be a display: the kernel's `appletbdrm` driver, which appears only when the
Touch Bar's USB device is in configuration 2. It starts in configuration 1, where the chip itself
draws the keys and no program can draw anything.

| Mac | Touch Bar | Works here |
|---|---|---|
| T2, 2018 to 2020 (`05ac:8302`), as Omarchy sets it up | built-in keys, configuration 1 | no |
| T2, configuration 2, Linux 6.15 or later | `appletbdrm` | yes, if nothing else holds it |
| T1, 2016 and 2017 (`05ac:8600`), standard kernel | configuration 1, no driver | no |
| T1, configuration 2, with a patched `appletbdrm` from outside the kernel | display | should, if nothing else holds it |

Two programs usually hold it. `tiny-dfr` does for as long as it runs. Hyprland takes every
display of its seat when it starts, this one too, unless a udev rule gives the strip a seat of its own
(tiny-dfr comes with one) or `AQ_DRM_DEVICES` names only the real graphics cards. With a seat of its
own, the strip is open only to root and the group `video`.

The screensaver changes none of this. If it cannot use the strip it says why, once, and goes on.

## How it behaves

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
```

Sources: Linux `drivers/gpu/drm/tiny/appletbdrm.c`, `drivers/hid/hid-appletb-{kbd,bl}.c` and
`drivers/gpu/drm/drm_auth.c`; `tiny-dfr`'s `display.rs` and udev rules; Hyprland's `aquamarine`; the Arch wiki
page MacBookPro14,2 for T1.

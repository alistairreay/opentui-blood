# post: filters and effects over a painted frame

OpenTUI's `packages/core/src/post` for the Blood port. Everything changes an `opentui.Buffer` in place, so it works on
a whole frame or inside one `Ui.draw`.

```blood
let vignette = post.VignetteEffect.new(0.8)
opentui.run(mut ui, .{ frame_events: true }) { mut ui, ev =>
    if ev is .Frame(_) { vignette.apply(mut ui.buffer) }
    .Continue
}
```

- Filters: `apply_scanlines`, `apply_invert`, `apply_noise`, `apply_chromatic_aberration`, `apply_ascii_art`,
  `apply_brightness`, `apply_gain`, `apply_saturation`, `BloomEffect`, and `color_matrix` / `color_matrix_uniform` with
  the original's 14 matrices (sepia, colour blindness, synthwave and so on).
- Effects that move: `DistortionEffect`, `VignetteEffect`, `CloudsEffect`, `FlamesEffect`, `CrtRollingBarEffect`,
  `RainbowTextEffect`. Pass the time since the last frame in the unit each one documents.

Two differences: randomness comes from a seed, so runs repeat unless you vary it, and a glitch that splits a wide
character blanks the halves. [parity3d](../parity3d/README.md) compares every filter with the original.

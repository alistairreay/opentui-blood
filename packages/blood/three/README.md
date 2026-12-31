# three: 3D scenes in the terminal

A software 3D renderer for the Blood port of OpenTUI, in place of `@opentui/three`. The original runs three.js on
WebGPU; three.js is a JavaScript library, so this package draws the triangles itself, on the CPU, and turns them into
quadrant characters the way the original does. Names, defaults and light units follow three.js.

```blood
let scene = three.Scene.new()
let checks = scene.add_texture(three.Texture.checkerboard())
let shape = scene.add_geometry(three.Geometry.r#box())
let cube = scene.add_mesh(shape, three.Material { map: .Some(checks) })
let _ = scene.add_directional_light(math.Vec3.ONE, 3.0, math.Vec3.new(2.0, 3.0, 4.0))
let camera = three.Camera.perspective(45.0)
camera.position = math.Vec3.new(0.0, 0.0, 3.0)

let view = three.View.new(mut ui, ui.root(), opentui.Layout { flex_grow: 1.0 })
// On each opentui Event.Tick:
scene.set_rotation(cube, 0.0, angle, 0.0)
view.draw(mut ui, scene, mut camera)
```

`blood run cube.main` shows a lit cube, a particle fountain and the `post` effects.

## What is here

- Shapes: box, plane, sphere, your own vertices, and OBJ files (one shape; materials are ignored).
- Objects in groups, with position, rotation, scale and visibility; perspective and orthographic cameras.
- `Basic`, `Lambert` and `Phong` materials, smooth or flat, see-through or cut out by alpha.
- Ambient, directional and point lights. As in three.js, a white surface needs an intensity of pi to look white.
- Textures from any format Blood's `image` package reads, or generated; nearest or linear, clamped or repeated.
- Sprites, sprite sheets, `SpriteAnimator`, `SpriteParticleGenerator` and `ExplosionManager`.
- 2x2 supersampling as OpenTUI's shader (`Gpu`, the default; it runs on the CPU here) or native code (`Cpu`) does it,
  or one pixel per cell; `Renderer.png` for screenshots; timings with `View.show_stats`.

## Differences from the original

- No physics explosions (they need the Rapier or Planck engines), custom shaders, shadows, fog, standard/PBR
  materials, or the rest of three.js.
- `uv_repeat` and `uv_offset` are on the material, not the texture.
- Colours come out as given. Like the original, nothing is converted back to sRGB, so `three.color("#...")`, which
  matches `new THREE.Color("#...")`, looks darker than the hex; use `math.Vec3.new(r, g, b)` for exact colours.

## Frame times

31 December 2026, 4-core Intel Xeon 2.10 GHz cloud VM (shared with other work at the time), Linux x64, Blood 0.0.28
`--release`, one thread. A rotating textured cube drawn into a cell buffer, 500 frames, median of three runs.

| Median (99th percentile)                     | 80x24           | 200x60          |
| -------------------------------------------- | --------------- | --------------- |
| Textured cube, unlit                         | 0.12 ms (0.18)  | 0.70 ms (0.77)  |
| Textured cube, Phong, three lights           | 0.37 ms (0.43)  | 2.28 ms (2.54)  |

These have no original beside them: that needs a GPU, and this machine has none. The parts that run on the CPU in both
can be compared (`bench3d/main.blood` against `bench3d/bench.ts`, `@opentui/core` 0.9.19, Bun 1.4.5):

| Median                          | Blood 80x24 | Original 80x24 | Blood 200x60 | Original 200x60 |
| ------------------------------- | ----------- | -------------- | ------------ | --------------- |
| Supersampling pixels to cells   | 0.10 ms     | 0.17 ms        | 0.66 ms      | 1.08 ms         |
| Colour matrix (`post`)          | 0.06 ms     | 0.04 ms        | 0.37 ms      | 0.25 ms         |
| Vignette (`post`)               | 0.09 ms     | 0.08 ms        | 0.55 ms      | 0.51 ms         |
| Clouds (`post`)                 | 0.26 ms     | 0.48 ms        | 1.68 ms      | 2.92 ms         |

[parity3d](../parity3d/README.md) checks the results against the original's.

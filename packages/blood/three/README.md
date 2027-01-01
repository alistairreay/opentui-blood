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

The examples: `blood run cube.main` (a lit cube, a particle fountain and the `post` effects), `physics.main` (crates that
pile up and burst), `star.main` (OpenTUI's golden star), `lights.main` (teapots under moving lights, in fog), `fractal.main`
(shaders as Blood functions and in WGSL) and `model.main -- thing.glb` (a viewer with shadows and picking).

## What is here

- Shapes: box, plane, sphere, cylinder, cone, torus, teapot, flat outlines with holes and curves, outlines pushed into solids
  (`Geometry.extrude`), your own vertices with colours, and `edges` and `wireframe` of any shape.
- Files: glTF and GLB with its node animations, bones, cameras and lights (`load_gltf`), OBJ with its MTL materials
  (`load_obj`), STL (`load_stl`), and pictures in any format Blood's `image` package reads (`Texture.from_file`).
- Objects in groups, with names, position, rotation, scale and visibility; instanced meshes, lines (solid or dashed), points
  and sprites; perspective and orthographic cameras.
- Materials: `Basic`, `Lambert`, `Phong`, `Standard` (roughness and metalness), `Toon` and `Normal`, smooth or flat, see-through,
  cut out or blended, with colour, normal, bump, specular, emissive, occlusion, roughness, metalness and alpha maps. One for
  each part of a shape, with `Object.materials`.
- Shaders (`Scene.add_shader`): Blood functions in place of a material's colour, normal, highlight, own light or last
  word for each pixel, or that move each corner, with uniforms and textures. `WgslTexture` runs a WGSL program into a texture.
- Ambient, hemisphere, directional, point and spot lights, kept to some materials with light groups, and shadows from
  the last three. As in three.js, a white surface needs an intensity of pi to look white. Fog, linear or exponential.
- Textures, loaded or generated: nearest or linear, clamped, repeated or mirrored, each with its own repeat, offset and
  rotation, and with mipmaps.
- Sprite sheets, `SpriteAnimator`, `SpriteParticleGenerator`, `ExplosionManager`, and `PhysicsExplosionManager`, whose
  pieces a `PhysicsWorld` moves: [`physics2d`](../physics2d/README.md), or your own engine through the trait. Where the
  original takes a `materialFactory`, these take a `material`. `SpriteResourceManager`, `InstanceManager` and `MeshPool`.
- `Raycaster`: what is under the mouse, or along any line.
- 2x2 supersampling as OpenTUI's shader (`Gpu`, the default; it runs on the CPU here) or native code (`Cpu`) does it,
  or one pixel per cell; `Renderer.png` for screenshots; timings with `View.show_stats`.

## Differences from the original

- It draws on the CPU, with one core. Blood can describe GPU work (its `gpu` package) but has nothing that carries it out
  outside its own windows, which on Linux need the `wgpu-native` library.
- Not here, of what three.js has: environment maps and the other image-based light, rect area lights, clearcoat and the
  rest of `MeshPhysicalMaterial`, morph targets, displacement maps, variance shadow maps, extruding along a path, tone
  mapping, and compressed (Draco, Meshopt, KTX2) glTF files. Without an environment, metals show only their lights.
- Shaders are Blood functions or WGSL, not TSL. A WGSL program is interpreted into a texture: keep it small. It has no
  textures or matrices and 256 loop rounds a pixel.
- Lit faces cast no shadows (`Material.shadow_side`), as in three.js's WebGL renderer, so that they need no bias.
- A light shines toward a place in the world, not toward an object, so a spot in a moving group keeps its aim.
- Square points are square on screen, not in pixels, which are half as wide as tall.
- `CELL_ASPECT_RATIO`, which despite its name is the whole picture's, counts only if you pass it on: `view.aspect =
  three.aspect_from_env()`.
- Colours come out as given. Like the original, nothing is converted back to sRGB, so `three.color("#...")`, which
  matches `new THREE.Color("#...")`, looks darker than the hex; use `math.Vec3.new(r, g, b)` for exact colours. The
  same goes for the pictures of glTF and OBJ files, which are converted as three.js converts them.

## Frame times

31 December 2026, 4-core Intel Xeon 2.10 GHz cloud VM (shared with other work at the time), Linux x64, Blood 0.0.28
`--release`, one thread. A rotating textured cube drawn into a cell buffer, 500 frames, median of three runs.

| Median (99th percentile)                     | 80x24           | 200x60          |
| -------------------------------------------- | --------------- | --------------- |
| Textured cube, unlit                         | 0.12 ms (0.18)  | 0.70 ms (0.77)  |
| Textured cube, Phong, three lights           | 0.37 ms (0.43)  | 2.28 ms (2.54)  |

What else costs, each added to the Phong cube (`blood build bench3d.more.main --release`; median of 300 frames):

| Median                                      | 80x24   | 200x60  |
| ------------------------------------------- | ------- | ------- |
| Phong                                       | 0.31 ms | 1.9 ms  |
| `Standard`                                  | 0.46 ms | 2.8 ms  |
| Normal map                                  | 0.50 ms | 3.0 ms  |
| Mipmaps, linear                             | 0.62 ms | 3.8 ms  |
| Fog                                         | 0.50 ms | 3.0 ms  |
| A shadow (512x512, `Pcf`)                   | 1.5 ms  | 9.2 ms  |
| A shader function with two sines, unlit     | 0.18 ms | 1.1 ms  |
| A teapot of 6,300 triangles                 | 0.88 ms | 3.2 ms  |
| 150 instances of a bevelled star            | 1.7 ms  | 3.0 ms  |

`fractal.main` goes round its loop 89 times for each pixel, and takes about 140 ms at 90x30, a quarter of that without
supersampling.

These have no original beside them: that needs a GPU, and this machine has none. The parts that run on the CPU in both
can be compared (`bench3d/main.blood` against `bench3d/bench.ts`, `@opentui/core` 0.9.19, Bun 1.4.5):

| Median                          | Blood 80x24 | Original 80x24 | Blood 200x60 | Original 200x60 |
| ------------------------------- | ----------- | -------------- | ------------ | --------------- |
| Supersampling pixels to cells   | 0.10 ms     | 0.17 ms        | 0.66 ms      | 1.08 ms         |
| Colour matrix (`post`)          | 0.06 ms     | 0.04 ms        | 0.37 ms      | 0.25 ms         |
| Vignette (`post`)               | 0.09 ms     | 0.08 ms        | 0.55 ms      | 0.51 ms         |
| Clouds (`post`)                 | 0.26 ms     | 0.48 ms        | 1.68 ms      | 2.92 ms         |

[parity3d](../parity3d/README.md) checks the results against the original's. [parity3d_more](../parity3d_more/README.md) does so for the other shapes,
model files and materials.

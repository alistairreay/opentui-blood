// The cases of `main.blood`, run with the original OpenTUI and printed in the same format.
// Run: bun cases.ts GROUP  (needs @opentui/core and three; see README.md)
import * as core from "@opentui/core"
import { ptr } from "bun:ffi"
import { writeSync } from "node:fs"
import * as THREE from "three"

const WIDTH = 40
const HEIGHT = 12
const owner = new core.ResourceContext({ objectCapacity: 1024, renderCellsMax: 100000 })

/** The generator behind Blood's `post.Random`, so both sides see the same "random" numbers. */
function mulberry32(seed: number): () => number {
  let a = seed | 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function sample(): core.OptimizedBuffer {
  const buffer = core.OptimizedBuffer.create(WIDTH, HEIGHT, "unicode", { owner, id: "parity" })
  const unit = mulberry32(42)
  const byte = () => Math.floor(unit() * 256)
  buffer.withBuffers(({ char, fg, bg, attributes }) => {
    for (let i = 0; i < WIDTH * HEIGHT; i++) {
      const f = [byte(), byte(), byte(), i % 7 === 0 ? 128 : 255]
      const b = [byte(), byte(), byte(), i % 5 === 0 ? 64 : 255]
      char[i] = 65 + (i % 26)
      fg.set(i % 3 === 0 ? [255, 255, 255, 255] : f, i * 4)
      bg.set(b, i * 4)
      attributes[i] = i % 4
    }
  })
  return buffer
}

const hex = (c: Uint16Array, i: number) =>
  [0, 1, 2, 3].map((k) => (c[i * 4 + k] & 0xff).toString(16).padStart(2, "0")).join("")

function dump(buffer: core.OptimizedBuffer): string {
  let out = ""
  buffer.withBuffers(({ char, fg, bg, attributes }) => {
    for (let i = 0; i < buffer.width * buffer.height; i++)
      out += `${char[i]} ${hex(fg, i)} ${hex(bg, i)} ${attributes[i] & 0xff}\n`
  })
  return out
}

const seeded = <T>(seed: number, make: () => T): T => {
  Math.random = mulberry32(seed)
  return make()
}
const mask = new Float32Array([1, 1, 0.5, 3, 2, 1, 99, 2, 1])

const filters: Record<string, (b: core.OptimizedBuffer) => void> = {
  scanlines: (b) => core.applyScanlines(b),
  "scanlines-3": (b) => core.applyScanlines(b, 0.35, 3),
  invert: (b) => core.applyInvert(b, 0.7),
  noise: (b) => seeded(7, () => core.applyNoise(b, 0.4)),
  chromatic: (b) => core.applyChromaticAberration(b, 3),
  ascii: (b) => core.applyAsciiArt(b),
  brightness: (b) => core.applyBrightness(b, 0.2),
  "brightness-mask": (b) => core.applyBrightness(b, -0.3, mask),
  gain: (b) => core.applyGain(b, 1.7),
  saturation: (b) => core.applySaturation(b, undefined, 0.4),
  bloom: (b) => new core.BloomEffect(0.6, 0.3, 2).apply(b),
  sepia: (b) => b.colorMatrixUniform(core.SEPIA_MATRIX, 1, 3),
  technicolor: (b) => b.colorMatrixUniform(core.TECHNICOLOR_MATRIX, 0.6, 1),
  vignette: (b) => new core.VignetteEffect(0.8).apply(b),
  clouds: (b) => seeded(11, () => new core.CloudsEffect(0.1, 0.5, 0.7, 0.9)).apply(b, 1.5),
  flames: (b) => seeded(11, () => new core.FlamesEffect(0.1, 0.5, 1)).apply(b, 1.5),
  crt: (b) => {
    const e = new core.CRTRollingBarEffect(0.5, 0.3, 0.6, 0.3)
    for (let i = 0; i < 30; i++) e.apply(b, 400)
  },
  rainbow: (b) => new core.RainbowTextEffect(0.5).apply(b, 3),
  distortion: (b) => {
    const e = seeded(3, () => new core.DistortionEffect({ glitchChancePerSecond: 40, maxGlitchLines: 6 }))
    for (let i = 0; i < 60; i++) e.apply(b, 0.05)
  },
}

const print = (text: string) => writeSync(1, text)

function filterCases() {
  for (const [name, apply] of Object.entries(filters)) {
    const buffer = sample()
    apply(buffer)
    print(`## ${name}\n${dump(buffer)}`)
  }
}

const fixed = (v: number) => String(Math.floor(v * 1000 + 0.5) + 0)

function geometryCases() {
  const shapes: Record<string, THREE.BufferGeometry> = {
    box: new THREE.BoxGeometry(1, 2, 3),
    "box-segments": new THREE.BoxGeometry(1, 1, 1, 3, 3, 3),
    plane: new THREE.PlaneGeometry(2, 1, 3, 2),
    sphere: new THREE.SphereGeometry(1.5, 12, 7),
  }
  for (const [name, g] of Object.entries(shapes)) {
    let out = `## ${name}\n`
    const { position: p, normal: n, uv } = g.attributes
    for (let i = 0; i < p.count; i++)
      out += [p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i), uv.getX(i), uv.getY(i)].map(fixed).join(" ") + "\n"
    for (const i of g.index!.array) out += `${i}\n`
    print(out)
  }
}

type V4 = [number, number, number, number]
const f = Math.fround

/** `shaders/supersampling.wgsl`, line by line in JavaScript, since there is no GPU to run it on. */
function shaderCells(pixels: Uint8Array, width: number, height: number, algorithm: number): Uint8Array {
  const quadrants = [32, 0x2597, 0x2596, 0x2584, 0x259d, 0x2590, 0x259e, 0x259f, 0x2598, 0x259a, 0x258c, 0x2599, 0x2580, 0x259c, 0x259b, 0x2588]
  const load = (x: number, y: number): V4 =>
    x >= width || y >= height ? [0, 0, 0, 1] : ([0, 1, 2, 3].map((k) => f(pixels[(y * width + x) * 4 + k] / 255)) as V4)
  const distance = (a: V4, b: V4) => {
    const d = [0, 1, 2].map((k) => f(a[k] - b[k]))
    return f(f(f(d[0] * d[0]) + f(d[1] * d[1])) + f(d[2] * d[2]))
  }
  const luminance = (c: V4) => f(f(f(f(0.2126) * c[0]) + f(f(0.7152) * c[1])) + f(f(0.0722) * c[2]))
  const blend = (a: V4, b: V4): V4 => {
    const alpha = f(f(a[3] + b[3]) - f(a[3] * b[3]))
    if (alpha === 0) return [0, 0, 0, 0]
    return [...[0, 1, 2].map((k) => f(f(f(a[k] * a[3]) + f(f(b[k] * b[3]) * f(1 - a[3]))) / alpha)), alpha] as V4
  }
  const cols = (width + 1) >> 1
  const rows = (height + 1) >> 1
  const out = new ArrayBuffer(cols * rows * 48)
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      let p = [load(x * 2, y * 2), load(x * 2 + 1, y * 2), load(x * 2, y * 2 + 1), load(x * 2 + 1, y * 2 + 1)]
      if (algorithm === 1) {
        const top = blend(p[0], p[1])
        const bottom = blend(p[2], p[3])
        p = [top, top, bottom, bottom]
      }
      let most = distance(p[0], p[1])
      let a = 0
      let b = 1
      for (let i = 0; i < 4; i++)
        for (let j = i + 1; j < 4; j++) {
          const d = distance(p[i], p[j])
          if (d > most) [a, b, most] = [i, j, d]
        }
      const [dark, bright] = luminance(p[a]) <= luminance(p[b]) ? [p[a], p[b]] : [p[b], p[a]]
      let bits = 0
      for (let i = 0; i < 4; i++) if (distance(p[i], dark) <= distance(p[i], bright)) bits |= 8 >> i
      const mean = () => blend(blend(p[0], p[1]), blend(p[2], p[3]))
      const at = (y * cols + x) * 48
      new Float32Array(out, at, 8).set([...(bits === 0 ? mean() : bright), ...(bits === 15 ? mean() : dark)])
      new Uint32Array(out, at + 32, 1)[0] = quadrants[bits]
    }
  return new Uint8Array(out)
}

function cellCases() {
  const unit = mulberry32(5)
  const byte = () => Math.floor(unit() * 256)
  const width = 31
  const height = 17
  const pixels = new Uint8Array(width * height * 4)
  let last = [0, 0, 0, 255]
  for (let i = 0; i < width * height; i++) {
    const kind = Math.floor(i / 9) % 4
    const near = byte() % 4
    if (kind === 1) last = [Math.floor(last[0] / 8) * 7 + near, last[1], last[2], 255]
    else if (kind === 2) last = [byte(), byte(), byte(), 255]
    else if (kind === 3) last = [byte(), byte(), byte(), byte()]
    pixels.set(last, i * 4)
  }
  const cases: [string, (b: core.OptimizedBuffer) => void][] = [
    ["cpu", (b) => b.drawSuperSampleBuffer(2, 1, ptr(pixels), pixels.length, "rgba8unorm", width * 4)],
    ["gpu", (b) => packed(b, 0)],
    ["gpu-squeezed", (b) => packed(b, 1)],
  ]
  const packed = (b: core.OptimizedBuffer, algorithm: number) => {
    const cells = shaderCells(pixels, width, height, algorithm)
    b.drawPackedBuffer(ptr(cells), cells.length, 2, 1, 16, 9)
  }
  for (const [name, draw] of cases) {
    const b = core.OptimizedBuffer.create(20, 12, "unicode", { owner, id: "cells" })
    b.clear(core.RGBA.fromInts(10, 20, 30, 255))
    draw(b)
    print(`## ${name}\n${dump(b)}`)
  }
}

const PIXEL_WIDTH = 96
const PIXEL_HEIGHT = 64
const gray = (v: number) => new THREE.Color(v, v, v)

function build(name: string): [THREE.Scene, THREE.Camera, THREE.DataTexture] {
  const scene = new THREE.Scene()
  const add = <T extends THREE.Object3D>(o: T, parent: THREE.Object3D = scene): T => (parent.add(o), o)
  const sun = (intensity: number, x: number, y: number, z: number, color = gray(1)) =>
    add(new THREE.DirectionalLight(color, intensity)).position.set(x, y, z)
  let camera: THREE.PerspectiveCamera | THREE.OrthographicCamera = new THREE.PerspectiveCamera(45, 1.5, 0.1, 100)
  camera.position.set(0, 0, 4)
  const data = new Uint8Array(64 * 64 * 4)
  for (let y = 0; y < 64; y++)
    for (let x = 0; x < 64; x++) {
      const c = ((x >> 3) + (y >> 3)) % 2 === 0 ? [1, 0.8, 0.2] : [0.1, 0.2, 0.6]
      data.set([...c.map((v) => Math.floor(v * 255)), 255], (y * 64 + x) * 4)
    }
  const map = new THREE.DataTexture(data, 64, 64)
  const cube = new THREE.BoxGeometry(1.5, 1.5, 1.5)
  if (name === "cube") {
    add(new THREE.Mesh(cube, new THREE.MeshBasicMaterial({ map }))).rotation.set(0.5, 0.7, 0.2)
  } else if (name === "lights") {
    camera.position.set(1.5, 1.2, 4)
    camera.lookAt(0, 0, 0)
    add(new THREE.AmbientLight(gray(0.35), 1))
    sun(2.2, 2.5, 2, 3, new THREE.Color(1, 0.95, 0.9))
    add(new THREE.PointLight(new THREE.Color(0.3, 0.5, 1), 12, 8)).position.set(-2, 1, 1.5)
    const group = add(new THREE.Group())
    group.position.set(-0.4, 0, 0)
    group.rotation.set(0, 0.4, 0)
    const red = new THREE.MeshPhongMaterial({ color: new THREE.Color(0.9, 0.3, 0.2), specular: gray(0.5), shininess: 40 })
    add(new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), red), group).scale.set(1, 0.8, 1)
    add(new THREE.Mesh(cube, new THREE.MeshLambertMaterial({ map })), group).position.set(1.6, 0.1, -0.8)
  } else if (name === "flat") {
    sun(3, 1, 2, 3)
    const material = new THREE.MeshLambertMaterial({ flatShading: true, emissive: new THREE.Color(0.05, 0, 0.1) })
    add(new THREE.Mesh(new THREE.SphereGeometry(1.3, 8, 6), material))
  } else if (name === "ortho") {
    camera = new THREE.OrthographicCamera(-3, 3, 2, -2, 0.1, 50)
    camera.position.set(3, 3, 5)
    camera.lookAt(0, 0, 0)
    sun(3, 1, 2, 3)
    add(new THREE.Mesh(cube, new THREE.MeshPhongMaterial({ specular: gray(0.3), color: new THREE.Color(0.2, 0.7, 0.4) })))
  } else if (name === "sprite") {
    const sprite = add(new THREE.Sprite(new THREE.SpriteMaterial({ map })))
    sprite.position.set(0.5, 0.25, 1)
    sprite.scale.set(1.2, 0.9, 1)
    add(new THREE.Mesh(cube, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 0.1, 0.1) }))).rotation.set(0.3, 0.3, 0)
  } else {
    camera.position.set(0.1, 0.2, 0.3)
    add(new THREE.Mesh(cube, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, map })))
  }
  scene.updateMatrixWorld(true)
  camera.updateMatrixWorld(true)
  return [scene, camera, map]
}

/** One pixel, by casting a ray with three.js and lighting the hit with its shaders' formulas. */
function shade(hit: THREE.Intersection, scene: THREE.Scene, ray: THREE.Ray): number[] {
  const m = (hit.object as THREE.Mesh).material as THREE.MeshPhongMaterial
  const base = m.color.clone()
  if (m.map) {
    const { data, width, height } = m.map.image
    const at = (Math.min(height - 1, Math.floor(hit.uv!.y * height)) * width + Math.min(width - 1, Math.floor(hit.uv!.x * width))) * 4
    base.multiply(new THREE.Color(data[at] / 255, data[at + 1] / 255, data[at + 2] / 255))
  }
  if ((m as any).isMeshBasicMaterial || (m as any).isSpriteMaterial) return base.toArray()
  const normals = new THREE.Matrix3().getNormalMatrix(hit.object.matrixWorld)
  const normal = (m.flatShading ? hit.face!.normal : hit.normal!).clone().applyMatrix3(normals).normalize()
  const view = ray.direction.clone().negate()
  const diffuse = new THREE.Color(0, 0, 0)
  const shine = new THREE.Color(0, 0, 0)
  scene.traverse((o) => {
    const l = o as THREE.PointLight
    if (!l.isLight) return
    const color = l.color.clone().multiplyScalar(l.intensity)
    if ((l as any).isAmbientLight) return void diffuse.add(color)
    const toward = l.position.clone()
    if (l.isPointLight) {
      toward.sub(hit.point)
      const d = toward.length()
      color.multiplyScalar((1 / Math.max(d ** l.decay, 0.01)) * THREE.MathUtils.clamp(1 - (d / l.distance) ** 4, 0, 1) ** 2)
    }
    toward.normalize()
    color.multiplyScalar(Math.max(0, normal.dot(toward)))
    diffuse.add(color)
    if (!(m as any).isMeshPhongMaterial) return
    const half = toward.clone().add(view).normalize()
    const vh = THREE.MathUtils.clamp(view.dot(half), 0, 1)
    const fresnel = 2 ** ((-5.55473 * vh - 6.98316) * vh)
    const lobe = ((0.25 / Math.PI) * (m.shininess * 0.5 + 1)) * Math.max(0, normal.dot(half)) ** m.shininess
    shine.add(m.specular.clone().multiplyScalar(1 - fresnel).add(gray(fresnel)).multiply(color).multiplyScalar(lobe))
  })
  return base.multiply(diffuse).multiplyScalar(1 / Math.PI).add(shine).add(m.emissive).toArray()
}

function pixelCases() {
  const caster = new THREE.Raycaster()
  for (const name of ["cube", "lights", "flat", "ortho", "sprite", "inside"]) {
    const [scene, camera] = build(name)
    let out = `## ${name}\n`
    for (let y = 0; y < PIXEL_HEIGHT; y++)
      for (let x = 0; x < PIXEL_WIDTH; x++) {
        caster.setFromCamera(new THREE.Vector2(((x + 0.5) / PIXEL_WIDTH) * 2 - 1, 1 - ((y + 0.5) / PIXEL_HEIGHT) * 2), camera)
        const hit = caster.intersectObjects(scene.children, true)[0]
        const c = hit ? shade(hit, scene, caster.ray) : [0, 0, 0]
        out += c.map((v) => Math.floor(Math.min(1, Math.max(0, v)) * 255 + 0.5)).join(" ") + "\n"
      }
    print(out)
  }
}

const groups: Record<string, () => void> = { filters: filterCases, geometry: geometryCases, cells: cellCases, pixels: pixelCases }
groups[process.argv[2] ?? "filters"]()

// Writes the files in fixtures/: a two-storey tower that turns, grows and bends, as glTF, and a house as OBJ and STL.
// Run: bun fixtures.ts
import { crc32, deflateSync } from "node:zlib"

const parts: Uint8Array[] = []
const views: object[] = []
const accessors: object[] = []
let size = 0
function put(data: ArrayBufferView, type: string, componentType: number, lanes: number, more: object = {}): number {
  const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
  const padded = new Uint8Array(Math.ceil(bytes.length / 4) * 4)
  padded.set(bytes)
  views.push({ buffer: 0, byteOffset: size, byteLength: bytes.length })
  parts.push(padded)
  size += padded.length
  accessors.push({ bufferView: views.length - 1, componentType, count: (data as Uint8Array).length / lanes, type, ...more })
  return accessors.length - 1
}
const f32 = (v: number[], type: string, lanes: number, more = {}) => put(new Float32Array(v), type, 5126, lanes, more)

// A square tube of two storeys; the upper ring follows the second bone.
const ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]]
const position: number[] = []
const uv: number[] = []
const color: number[] = []
const joints: number[] = []
const weights: number[] = []
for (let y = 0; y < 3; y++)
  for (const [i, [x, z]] of ring.entries()) {
    position.push(x * 0.5, y, z * 0.5)
    uv.push(Math.round((i / 4) * 65535), Math.round((y / 2) * 65535))
    color.push(255, y * 120, i * 80, 255)
    joints.push(0, 1, 0, 0)
    weights.push(...(y === 0 ? [1, 0, 0, 0] : y === 1 ? [0.5, 0.5, 0, 0] : [0, 1, 0, 0]))
  }
const tube: number[] = []
for (let y = 0; y < 2; y++)
  for (let i = 0; i < 4; i++) {
    const a = y * 4 + i
    const b = y * 4 + ((i + 1) % 4)
    tube.push(a, a + 4, b, b, a + 4, b + 4)
  }
const POSITION = f32(position, "VEC3", 3, { min: [-0.5, 0, -0.5], max: [0.5, 2, 0.5] })
const TEXCOORD_0 = put(new Uint16Array(uv), "VEC2", 5123, 2, { normalized: true })
const COLOR_0 = put(new Uint8Array(color), "VEC4", 5121, 4, { normalized: true })
const JOINTS_0 = put(new Uint8Array(joints), "VEC4", 5121, 4)
const WEIGHTS_0 = f32(weights, "VEC4", 4)
const indices = put(new Uint16Array(tube), "SCALAR", 5123, 1)
const strip = put(new Uint8Array([0, 1, 3, 2]), "SCALAR", 5121, 1)
const bind = f32([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -1, 0, 1], "MAT4", 16)
const times = f32([0, 1, 2], "SCALAR", 1, { min: [0], max: [2] })
const bend = f32([0, 0, 0, 1, 0, 0, Math.sin(0.5), Math.cos(0.5), 0, 0, 0, 1], "VEC4", 4)
const grow = f32([1, 1, 1, 2, 1, 1, 1, 3, 1], "VEC3", 3)
const curve = f32([0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 2, 0, 0, 0, 0, 0, -1, 0, 1, 0, 0, 0, 0, 0], "VEC3", 3)
const bin = new Uint8Array(size)
let at = 0
for (const p of parts) (bin.set(p, at), (at += p.length))

const doc = {
  asset: { version: "2.0" },
  extensionsUsed: ["KHR_lights_punctual", "KHR_materials_unlit"],
  extensions: { KHR_lights_punctual: { lights: [{ type: "spot", color: [1, 0.5, 0.2], intensity: 30, range: 9, spot: { innerConeAngle: 0.2, outerConeAngle: 0.6 } }] } },
  scene: 0,
  scenes: [{ nodes: [0, 4, 5] }],
  nodes: [
    { name: "tower", mesh: 0, skin: 0, translation: [0.5, -1, 0], children: [1] },
    { name: "foot", children: [2] },
    { name: "knee", translation: [0, 1, 0] },
    { name: "flag", mesh: 1, matrix: [0, 2, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 3, 0, 0, 1] },
    { name: "stand", translation: [0, 1, 0], rotation: [0, 0.3826834, 0, 0.9238795], scale: [1, 0.5, 2], children: [3] },
    { name: "eye", translation: [0, 2, 5], camera: 0, extensions: { KHR_lights_punctual: { light: 0 } } },
  ],
  cameras: [{ type: "perspective", perspective: { yfov: 0.9, znear: 0.2, zfar: 40, aspectRatio: 1.5 } }],
  skins: [{ inverseBindMatrices: bind, joints: [1, 2] }],
  materials: [
    { pbrMetallicRoughness: { baseColorFactor: [0.8, 0.4, 0.2, 1], metallicFactor: 0.25, roughnessFactor: 0.6 }, emissiveFactor: [0, 0.1, 0.2], doubleSided: true },
    { extensions: { KHR_materials_unlit: {} }, pbrMetallicRoughness: { baseColorFactor: [0, 1, 0, 0.5] }, alphaMode: "BLEND" },
  ],
  meshes: [
    { primitives: [{ attributes: { POSITION, TEXCOORD_0, COLOR_0, JOINTS_0, WEIGHTS_0 }, indices, material: 0 }] },
    { primitives: [{ attributes: { POSITION }, indices: strip, mode: 5, material: 1 }] },
  ],
  animations: [
    {
      name: "sway",
      samplers: [{ input: times, output: bend }, { input: times, output: grow, interpolation: "STEP" }, { input: times, output: curve, interpolation: "CUBICSPLINE" }],
      channels: [
        { sampler: 0, target: { node: 2, path: "rotation" } },
        { sampler: 1, target: { node: 3, path: "scale" } },
        { sampler: 2, target: { node: 4, path: "translation" } },
      ],
    },
  ],
  accessors,
  bufferViews: views,
}
const here = import.meta.dir + "/fixtures/"
await Bun.write(here + "tower.gltf", JSON.stringify({ ...doc, buffers: [{ byteLength: size, uri: "tower%20data.bin" }] }, null, 1) + "\n")
await Bun.write(here + "tower data.bin", bin)
let json = JSON.stringify({ ...doc, buffers: [{ byteLength: size }] })
json = json.padEnd(Math.ceil(json.length / 4) * 4)
const glb = new Uint8Array(28 + json.length + size)
const head = new DataView(glb.buffer)
for (const [i, v] of [0x46546c67, 2, glb.length, json.length, 0x4e4f534a].entries()) head.setUint32(i * 4, v, true)
glb.set(new TextEncoder().encode(json), 20)
head.setUint32(20 + json.length, size, true)
head.setUint32(24 + json.length, 0x004e4942, true)
glb.set(bin, 28 + json.length)
await Bun.write(here + "tower.glb", glb)

await Bun.write(
  here + "house.obj",
  `# a house of two materials
mtllib house.mtl
v -1 0 1
v 1 0 1
v 1 1 1
v -1 1 1
v 0 2 1
v -1 0 -1
v 1 0 -1
v 1 1 -1
v -1 1 -1
v 0 2 -1
vt 0 0
vt 1 0
vt 1 1
vt 0 1
vt 0.5 2
vn 0 0 1
usemtl wall paint
f 1/1/1 2/2/1 3/3/1 5/5/1 4/4/1
f 7/1 6/2 9/3 10/5 8/4
f 2//  7//  8//  3//
usemtl roof
f 3 8 10 5
f -6 -1 -2 -7
usemtl wall paint
f 6 1 4 9
`,
)
await Bun.write(
  here + "house.mtl",
  `newmtl wall paint
Kd 0.8 0.7 0.5
Ks 0.2 0.2 0.2
Ns 20
newmtl roof
Kd 0.6 0.1 0.1
Ke 0.1 0 0
d 0.75
map_Kd -s 2 3 1 -o 0.5 0 0 tiles.png
`,
)
const facets = [
  [[0, 0, 0], [0, 1, 0], [1, 0, 0]],
  [[0, 0, 0], [1, 0, 0], [0, 0, 1]],
  [[0, 0, 0], [0, 0, 1], [0, 1, 0]],
  [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
]
const normals = [[0, 0, -1], [0, -1, 0], [-1, 0, 0], [0.577, 0.577, 0.577]]
await Bun.write(
  here + "corner.stl",
  "solid corner\n" +
    facets.map((f, i) => ` facet normal ${normals[i].join(" ")}\n  outer loop\n${f.map((v) => `   vertex ${v.join(" ")}\n`).join("")}  endloop\n endfacet\n`).join("") +
    "endsolid corner\n",
)
const stl = new DataView(new ArrayBuffer(84 + 50 * facets.length))
new Uint8Array(stl.buffer).set(new TextEncoder().encode("solid but binary"))
stl.setUint32(80, facets.length, true)
for (const [i, f] of facets.entries()) for (const [k, v] of [normals[i], ...f].flat().entries()) stl.setFloat32(84 + i * 50 + k * 4, v, true)
await Bun.write(here + "corner-binary.stl", new Uint8Array(stl.buffer))

// Four by four tiles, red and brown, as a PNG.
const chunk = (type: string, data: Uint8Array) => {
  const body = new Uint8Array([...new TextEncoder().encode(type), ...data])
  const out = new DataView(new ArrayBuffer(body.length + 8))
  out.setUint32(0, data.length)
  new Uint8Array(out.buffer).set(body, 4)
  out.setUint32(body.length + 4, crc32(body))
  return new Uint8Array(out.buffer)
}
const rows = Array.from({ length: 4 }, (_, y) => [0, ...Array.from({ length: 4 }, (_, x) => ((x + y) % 2 ? [200, 60, 40, 255] : [90 + x * 10, 50, 30, 255])).flat()]).flat()
const png = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", new Uint8Array([0, 0, 0, 4, 0, 0, 0, 4, 8, 6, 0, 0, 0])), chunk("IDAT", deflateSync(new Uint8Array(rows))), chunk("IEND", new Uint8Array())]
await Bun.write(here + "tiles.png", new Blob(png))

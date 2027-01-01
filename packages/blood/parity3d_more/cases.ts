// The cases of `main.blood`, run with three.js and printed in the same format. Nothing here draws with a GPU: three.js
// makes the shapes, reads the files and casts the rays, and `shade` does what its node materials' shaders do.
// Run: bun cases.ts GROUP [FIXTURES]  (needs three; see README.md)
import { readFileSync, writeSync } from "node:fs"
import * as THREE from "three"
import { TeapotGeometry } from "three/addons/geometries/TeapotGeometry.js"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { MTLLoader } from "three/addons/loaders/MTLLoader.js"
import { OBJLoader } from "three/addons/loaders/OBJLoader.js"
import { STLLoader } from "three/addons/loaders/STLLoader.js"

const print = (text: string) => {
  const bytes = Buffer.from(text)
  for (let at = 0; at < bytes.length; ) at += writeSync(1, bytes, at)
}
const fixed = (v: number) => String(Math.floor(v * 1000 + 0.5) + 0)
const row = (...v: number[]) => v.map(fixed).join(" ") + "\n"
const vec = (v: THREE.Vector3 | THREE.Color) => ("isColor" in v ? [v.r, v.g, v.b] : [v.x, v.y, v.z]) as number[]

function rows(name: string, g: THREE.BufferGeometry, first = 0, indexed = false) {
  let out = `## ${name}\n`
  const { position: p, normal: n, uv } = g.attributes
  for (let i = first; i < p.count; i++)
    out += row(p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i), uv?.getX(i) ?? 0, uv?.getY(i) ?? 0)
  if (indexed) for (const i of g.index!.array) out += `${i}\n`
  print(out)
}

function amount(g: THREE.BufferGeometry, count: number): string {
  let area = 0
  let volume = 0
  const at = (i: number) => new THREE.Vector3().fromBufferAttribute(g.attributes.position, g.index ? g.index.getX(i) : i)
  for (let t = 0; t < count; t += 3) {
    const [a, b, c] = [at(t), at(t + 1), at(t + 2)]
    area += b.clone().sub(a).cross(c.clone().sub(a)).length() * 0.5
    volume += a.dot(b.clone().cross(c)) / 6
  }
  return row(area, volume)
}

function shapes() {
  rows("cylinder", new THREE.CylinderGeometry(0.5, 1, 2, 9, 2), 0, true)
  rows("wedge", new THREE.CylinderGeometry(1, 1, 1, 6, 1, true, 0.5, 2), 0, true)
  rows("cone", new THREE.ConeGeometry(0.15, 0.6, 8), 0, true)
  rows("torus", new THREE.TorusGeometry(1, 0.3, 7, 11), 0, true)
  const pot = (g: THREE.BufferGeometry, name: string) => {
    // It makes room for more triangles than it has, and leaves zeros.
    const used = Array.from(g.index!.array)
    while (used.length && used.slice(-3).every((v) => v === 0)) used.length -= 3
    g.setIndex(used)
    rows(name, g, 0, true)
  }
  pot(new TeapotGeometry(0.8, 4), "teapot")
  pot(new TeapotGeometry(1, 3, true, false, true, true, false), "teapot-tall")
  const star = new THREE.Shape()
  for (let i = 0; i < 10; i++) {
    const angle = (i * Math.PI) / 5 - Math.PI / 2
    const r = i % 2 === 0 ? 1 : 0.4
    if (i === 0) star.moveTo(Math.cos(angle) * r, Math.sin(angle) * r)
    else star.lineTo(Math.cos(angle) * r, Math.sin(angle) * r)
  }
  star.closePath()
  const solid = new THREE.ExtrudeGeometry(star, { depth: 0.3, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.08, bevelSegments: 5 })
  rows("star", solid, solid.groups[0].count)
  print(`## star-size\n${amount(solid, solid.groups[0].count)}${amount(solid, solid.attributes.position.count)}`)
  const plate = new THREE.Shape()
  plate.moveTo(-2, -1)
  plate.lineTo(2, -1)
  plate.lineTo(2, 1)
  plate.quadraticCurveTo(0, 2, -2, 1)
  for (const x of [-1, 1]) {
    const hole = new THREE.Path()
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + 0.1
      if (i === 0) hole.moveTo(x + 0.5 * Math.cos(a), 0.5 * Math.sin(a))
      else hole.lineTo(x + 0.5 * Math.cos(a), 0.5 * Math.sin(a))
    }
    plate.holes.push(hole)
  }
  const g = new THREE.ExtrudeGeometry(plate, { depth: 0.5, steps: 2, bevelEnabled: false })
  rows("plate", g, g.groups[0].count)
  const flat = new THREE.ShapeGeometry(plate)
  print(`## plate-size\n${amount(g, g.groups[0].count)}${amount(g, g.attributes.position.count)}${amount(flat, flat.index!.count)}`)
  const box = new THREE.BoxGeometry()
  print(`## lines\n${new THREE.EdgesGeometry(box).attributes.position.count}\n${new THREE.WireframeGeometry(box).attributes.position.count}\n`)
}

function material(m: any): string {
  const plain = m.isMeshBasicMaterial
  return [...vec(m.color), ...(plain ? [0, 0, 0] : vec(m.emissive)), m.opacity, plain ? null : m.metalness, plain ? null : m.roughness]
    .map((v) => (v === null ? "1000" : fixed(v)))
    .join(" ") + ` ${m.side} ${m.transparent ? 1 : 0}\n`
}

async function files(folder: string) {
  for (const name of ["tower.gltf", "tower.glb"]) {
    // Both hold the same; three.js gets the one that needs no fetching.
    const bytes = readFileSync(`${folder}/tower.glb`)
    const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)
    const gltf: any = await new Promise((done, fail) => new GLTFLoader().parse(data, "", done, fail))
    for (const seconds of [0, 0.7, 1.6, 9]) {
      const mixer = new THREE.AnimationMixer(gltf.scene)
      const action = mixer.clipAction(gltf.animations[0])
      action.setLoop(THREE.LoopOnce, 1)
      action.clampWhenFinished = true
      action.play()
      mixer.setTime(seconds)
      gltf.scene.updateMatrixWorld(true)
      let out = `## ${name} ${fixed(seconds)}\n`
      for (const node of ["tower", "flag"]) {
        const mesh = gltf.scene.getObjectByName(node) as THREE.SkinnedMesh
        mesh.skeleton?.update()
        const { uv, color } = mesh.geometry.attributes
        const p = new THREE.Vector3()
        for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
          mesh.getVertexPosition(i, p).applyMatrix4(mesh.matrixWorld)
          const c = color && node === "tower" ? [color.getX(i), color.getY(i), color.getZ(i)] : [1, 1, 1]
          out += row(...vec(p), uv && node === "tower" ? uv.getX(i) : 0, uv && node === "tower" ? uv.getY(i) : 0, ...c)
        }
        for (const i of mesh.geometry.index!.array) out += `${i}\n`
        out += material(mesh.material)
      }
      print(out)
      mixer.stopAllAction()
    }
    const c = gltf.cameras[0] as THREE.PerspectiveCamera
    c.coordinateSystem = THREE.WebGPUCoordinateSystem
    c.updateProjectionMatrix()
    c.updateMatrixWorld()
    const m = c.projectionMatrix.clone().multiply(c.matrixWorldInverse).elements
    print(`## ${name} camera\n${row(m[0], m[1], m[2])}${row(m[4], m[5], m[6])}${row(...vec(new THREE.Vector3().setFromMatrixPosition(c.matrixWorld)))}`)
  }
  const mtl = new MTLLoader().parse(readFileSync(`${folder}/house.mtl`, "utf8"), "")
  // No pictures can be decoded here; the texture's settings are what counts.
  mtl.loadTexture = () => new THREE.Texture({ width: 4, height: 4 } as any)
  const house = new OBJLoader().setMaterials(mtl).parse(readFileSync(`${folder}/house.obj`, "utf8")).children[0] as THREE.Mesh
  const { position: p, normal: n, uv } = house.geometry.attributes
  const list = house.material as THREE.MeshPhongMaterial[]
  const names = ["wall paint", "roof"]
  let out = "## house.obj\n"
  for (const g of house.geometry.groups) {
    out += `${g.start} ${g.count} ${names.indexOf(list[g.materialIndex!].name)}\n`
    for (let i = g.start; i < g.start + g.count; i++)
      out += row(p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i), uv.getX(i), uv.getY(i))
  }
  for (const name of names) {
    const m = list.find((v) => v.name === name)!
    out += row(...vec(m.color), ...vec(m.specular), ...vec(m.emissive), m.shininess, m.opacity)
    if (m.map) out += `4 4 ${row(m.map.repeat.x, m.map.repeat.y, m.map.offset.x, m.map.offset.y)}`
  }
  print(out)
  for (const name of ["corner.stl", "corner-binary.stl"]) {
    const bytes = readFileSync(`${folder}/${name}`)
    rows(name, new STLLoader().parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) as ArrayBuffer))
  }
}

const WIDTH = 96
const HEIGHT = 64
const gray = (v: number) => new THREE.Color(v, v, v)
const rgb = (r: number, g: number, b: number) => new THREE.Color(r, g, b)

function picture(width: number, height: number, f: (x: number, y: number) => number[]): THREE.DataTexture {
  const data = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) data.set([...f(x / width, y / height).map((v) => Math.floor(v * 255)), 255], (y * width + x) * 4)
  const t = new THREE.DataTexture(data, width, height)
  t.magFilter = THREE.LinearFilter
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}
const checker = () => picture(64, 64, (x, y) => ((Math.floor(x * 8) + Math.floor(y * 8)) % 2 === 0 ? [1, 0.8, 0.2] : [0.1, 0.2, 0.6]))

function build(name: string): [THREE.Scene, THREE.PerspectiveCamera] {
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(45, 1.5, 0.1, 100)
  camera.position.set(0, 0, 4)
  const add = <T extends THREE.Object3D>(o: T, x = 0, y = 0, z = 0): T => (scene.add(o), o.position.set(x, y, z), o)
  const sun = (intensity: number, x: number, y: number, z: number) => add(new THREE.DirectionalLight(gray(1), intensity), x, y, z)
  const ball = new THREE.SphereGeometry(1, 24, 16)
  const cube = new THREE.BoxGeometry(1.5, 1.5, 1.5)
  if (name === "standard") {
    add(new THREE.AmbientLight(gray(0.5)))
    sun(3, 2, 3, 4)
    add(new THREE.PointLight(rgb(0.3, 0.5, 1), 20), -2, 1, 2)
    for (const [i, [roughness, metalness]] of [[0.35, 0.9], [0.7, 0.1]].entries())
      add(new THREE.Mesh(ball, new THREE.MeshStandardMaterial({ color: rgb(0.9, 0.5, 0.3), roughness, metalness })), i * 2.2 - 1.1)
  } else if (name === "maps" || name === "bump") {
    const bumpy = picture(32, 32, (x, y) => [0.5 + 0.3 * Math.sin(x * 4 * Math.PI), 0.5 + 0.3 * Math.cos(y * 4 * Math.PI), 0.9])
    const ramp = picture(32, 32, (x, y) => [x, y, 1 - x])
    add(new THREE.AmbientLight(gray(1)))
    sun(2.5, 1, 2, 3)
    const color = rgb(0.7, 0.7, 0.8)
    const m =
      name === "maps"
        ? new THREE.MeshPhongMaterial({
            color, specular: gray(0.8), shininess: 20, normalMap: bumpy, specularMap: ramp, aoMap: ramp, aoMapIntensity: 0.8, emissive: rgb(0.2, 0.1, 0), emissiveMap: ramp, emissiveIntensity: 1.5,
          })
        : new THREE.MeshStandardMaterial({ color, bumpMap: bumpy, bumpScale: 20, roughnessMap: ramp, metalnessMap: ramp, metalness: 0.8, flatShading: true })
    add(new THREE.Mesh(cube, m)).rotation.set(0.5, 0.7, 0.2)
  } else if (name === "textures") {
    const map = checker()
    map.wrapS = THREE.MirroredRepeatWrapping
    map.repeat.set(2.5, 1.5)
    map.offset.set(0.2, 0.1)
    map.rotation = 0.4
    map.center.set(0.5, 0.5)
    const alphaMap = picture(16, 16, (x, y) => [0, 0.5 + 0.5 * Math.sin((x + y) * 2 * Math.PI), 0])
    add(new THREE.Mesh(cube, new THREE.MeshBasicMaterial({ map, alphaMap, alphaTest: 0.3, side: THREE.DoubleSide }))).rotation.set(0.4, 0.6, 0)
  } else if (name === "spots") {
    add(new THREE.HemisphereLight(rgb(0.5, 0.7, 1), rgb(0.4, 0.2, 0.1), 1), 0, 1, 0)
    const spot = add(new THREE.SpotLight(gray(1), 60, 8, 0.35, 0.5), 1, 1, 3)
    spot.target.position.set(0.3, 0, 0)
    spot.target.updateMatrixWorld()
    add(new THREE.Mesh(new THREE.PlaneGeometry(8, 6), new THREE.MeshLambertMaterial()), 0, 0, -1)
    add(new THREE.Mesh(ball, new THREE.MeshPhongMaterial({ color: rgb(0.9, 0.4, 0.4), specular: gray(0.4) })))
  } else if (name === "toon") {
    const gradientMap = picture(3, 1, (x) => [[60, 140, 255][Math.round(x * 3)] / 255, 0, 0])
    gradientMap.magFilter = THREE.NearestFilter
    sun(3, 2, 2, 3)
    add(new THREE.Mesh(ball, new THREE.MeshToonMaterial({ color: rgb(0.3, 0.8, 0.4), gradientMap })), -1.1)
    add(new THREE.Mesh(ball, new THREE.MeshNormalMaterial()), 1.1)
    camera.position.set(0.5, 0.5, 4)
    camera.lookAt(0, 0, 0)
  } else if (name === "fog") {
    scene.fog = new THREE.FogExp2(0, 0.15)
    scene.fog.color = rgb(0.5, 0.6, 0.7)
    const map = checker()
    map.magFilter = THREE.NearestFilter
    add(new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.MeshBasicMaterial({ map })), 0, -1, 0).rotation.set(-Math.PI / 2, 0, 0)
    add(new THREE.Mesh(cube, new THREE.MeshBasicMaterial({ color: rgb(1, 0, 0), fog: false })))
  } else if (name === "shadow") {
    sun(2, 2, 4, 2)
    add(new THREE.PointLight(rgb(1, 0.4, 0.2), 20), -2, 1.5, 1)
    add(new THREE.SpotLight(rgb(0.2, 0.4, 1), 40, 0, 0.6), 0, 3, 3)
    const ground = add(new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.MeshLambertMaterial()), 0, -1, 0)
    ground.rotation.set(-Math.PI / 2, 0, 0)
    ground.receiveShadow = true
    const box = add(new THREE.Mesh(cube, new THREE.MeshLambertMaterial()))
    box.rotation.set(0.4, 0.6, 0)
    box.scale.setScalar(0.7)
    box.castShadow = true
    camera.position.set(0, 2, 5)
    camera.lookAt(0, -0.5, 0)
  } else if (name === "instances") {
    add(new THREE.AmbientLight(gray(1)))
    sun(2, 1, 2, 3)
    const many = add(new THREE.InstancedMesh(cube, new THREE.MeshLambertMaterial(), 12))
    for (let i = 0; i < 12; i++) {
      const a = i * 0.5235988
      const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(a, a * 2, 0))
      const size = 0.2 + i * 0.02
      many.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(Math.cos(a) * 1.3, Math.sin(a) * 1.1, 0), turn, new THREE.Vector3(size, size, size)))
      many.setColorAt(i, rgb(1, i / 12, 0.3))
    }
    many.rotation.set(0, 0.3, 0)
  } else {
    const colors = [rgb(1, 0, 0), rgb(0, 1, 0), rgb(0, 0, 1)]
    add(new THREE.Mesh(new THREE.CylinderGeometry(0.4, 1, 1.6, 12), colors.map((color) => new THREE.MeshBasicMaterial({ color })))).rotation.set(0.9, 0, 0.3)
  }
  scene.updateMatrixWorld(true)
  camera.updateMatrixWorld(true)
  return [scene, camera]
}

/** Reads a texture as its own settings say, magnified. */
function sample(t: THREE.Texture, uv: THREE.Vector2): number[] {
  const { data, width, height } = t.image as any
  t.updateMatrix()
  const at = uv.clone().applyMatrix3(t.matrix)
  const wrap = (i: number, n: number, mode: number) => {
    if (mode === THREE.ClampToEdgeWrapping) return Math.min(n - 1, Math.max(0, i))
    const m = ((i % (2 * n)) + 2 * n) % (2 * n)
    return mode === THREE.RepeatWrapping ? m % n : m < n ? m : 2 * n - 1 - m
  }
  const texel = (x: number, y: number) => [0, 1, 2].map((k) => data[(wrap(y, height, t.wrapT) * width + wrap(x, width, t.wrapS)) * 4 + k] / 255)
  if (t.magFilter === THREE.NearestFilter) return texel(Math.floor(at.x * width), Math.floor(at.y * height))
  const [x, y] = [at.x * width - 0.5, at.y * height - 0.5]
  const [i, j] = [Math.floor(x), Math.floor(y)]
  const mix = (a: number[], b: number[], f: number) => a.map((v, k) => v + (b[k] - v) * f)
  return mix(mix(texel(i, j), texel(i + 1, j), x - i), mix(texel(i, j + 1), texel(i + 1, j + 1), x - i), y - j)
}

const clamp = (v: number) => Math.min(1, Math.max(0, v))

/** One pixel: what the shaders of three.js's node materials do with the hit. */
function shade(hit: THREE.Intersection, scene: THREE.Scene, camera: THREE.PerspectiveCamera, px: number, py: number, ray: THREE.Ray): number[] | null {
  const mesh = hit.object as THREE.Mesh
  const m = (Array.isArray(mesh.material) ? mesh.material[hit.face!.materialIndex] : mesh.material) as any
  const uv = hit.uv ?? new THREE.Vector2()
  let world = mesh.matrixWorld
  const base = m.color ? m.color.clone() : gray(1)
  if ((mesh as any).isInstancedMesh) {
    const own = new THREE.Matrix4()
    const tint = new THREE.Color()
    ;(mesh as THREE.InstancedMesh).getMatrixAt(hit.instanceId!, own)
    ;(mesh as THREE.InstancedMesh).getColorAt(hit.instanceId!, tint)
    world = world.clone().multiply(own)
    base.multiply(tint)
  }
  if (m.map) base.multiply(rgb(...(sample(m.map, uv) as [number, number, number])))
  if (m.alphaMap && sample(m.alphaMap, uv)[1] <= m.alphaTest) return null
  const depth = -hit.point.clone().applyMatrix4(camera.matrixWorldInverse).z
  const finish = (c: THREE.Color) => {
    const fog = scene.fog as THREE.FogExp2 | null
    if (fog && m.fog) c.lerp(fog.color, 1 - Math.exp(-((fog.density * depth) ** 2)))
    return c.toArray()
  }
  if (m.isMeshBasicMaterial) return finish(base)

  const turn = new THREE.Matrix3().getNormalMatrix(world)
  const face = hit.face!.normal.clone().applyMatrix3(turn).normalize()
  let normal = (m.flatShading ? hit.face!.normal : hit.normal!).clone().applyMatrix3(turn).normalize()
  const plain = normal.clone()
  // How things change over a pixel, by looking at the triangle's plane a little to the right and up.
  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(face, hit.point)
  const g = mesh.geometry
  const [a, b, c] = [hit.face!.a, hit.face!.b, hit.face!.c]
  const corner = (i: number) => new THREE.Vector3().fromBufferAttribute(g.attributes.position, i).applyMatrix4(world)
  const near = (dx: number, dy: number) => {
    const r = new THREE.Raycaster()
    r.setFromCamera(new THREE.Vector2(((px + dx) / WIDTH) * 2 - 1, 1 - ((py - dy) / HEIGHT) * 2), camera)
    const p = r.ray.intersectPlane(plane, new THREE.Vector3()) ?? hit.point
    const get = (name: string, v: any) =>
      THREE.Triangle.getInterpolation(p, corner(a), corner(b), corner(c), ...([a, b, c].map((i) => v.clone().fromBufferAttribute(g.attributes[name], i)) as [any, any, any]), v.clone())
    return { p, uv: get("uv", new THREE.Vector2()) as THREE.Vector2, n: (get("normal", new THREE.Vector3()) as unknown as THREE.Vector3).applyMatrix3(turn).normalize() }
  }
  const step = 0.01
  const [o, x, y] = [near(0, 0), near(step, 0), near(0, step)]
  const change = <T extends THREE.Vector2 | THREE.Vector3>(from: T, to: T): T => (to.clone() as any).sub(from).divideScalar(step)
  const [q0, q1] = [change(o.p, x.p), change(o.p, y.p)]
  const [st0, st1] = [change(o.uv, x.uv), change(o.uv, y.uv)]
  if (m.normalMap) {
    const n = sample(m.normalMap, uv).map((v) => v * 2 - 1)
    const q1perp = q1.clone().cross(normal)
    const q0perp = normal.clone().cross(q0)
    const T = q1perp.clone().multiplyScalar(st0.x).addScaledVector(q0perp, st1.x)
    const B = q1perp.clone().multiplyScalar(st0.y).addScaledVector(q0perp, st1.y)
    const scale = 1 / Math.sqrt(Math.max(T.dot(T), B.dot(B)))
    normal = T.multiplyScalar(n[0] * scale).addScaledVector(B, n[1] * scale).addScaledVector(normal, n[2]).normalize()
  } else if (m.bumpMap) {
    const height = sample(m.bumpMap, uv)[0]
    const dx = (sample(m.bumpMap, uv.clone().add(st0))[0] - height) * m.bumpScale
    const dy = (sample(m.bumpMap, uv.clone().add(st1))[0] - height) * m.bumpScale
    const [sx, sy] = [q0.clone().normalize(), q1.clone().normalize()]
    const R1 = sy.clone().cross(normal)
    const R2 = normal.clone().cross(sx)
    const det = sx.dot(R1)
    const slope = R1.multiplyScalar(dx).addScaledVector(R2, dy).multiplyScalar(Math.sign(det))
    normal = normal.clone().multiplyScalar(Math.abs(det)).sub(slope).normalize()
  }
  const toView = (v: THREE.Vector3) => v.clone().transformDirection(camera.matrixWorldInverse)
  if (m.isMeshNormalMaterial) {
    const n = toView(normal)
    return finish(new THREE.Color().setRGB(n.x * 0.5 + 0.5, n.y * 0.5 + 0.5, n.z * 0.5 + 0.5, THREE.SRGBColorSpace))
  }

  const view = ray.direction.clone().negate()
  const standard = m.isMeshStandardMaterial
  let specular = (m.specular ?? gray(0)).clone()
  let roughness = 1
  if (standard) {
    const metal = m.metalness * (m.metalnessMap ? sample(m.metalnessMap, uv)[2] : 1)
    roughness = Math.max(m.roughness * (m.roughnessMap ? sample(m.roughnessMap, uv)[1] : 1), 0.0525)
    if (!m.flatShading) {
      const spin = (to: THREE.Vector3) => toView(to).sub(toView(o.n)).divideScalar(step)
      roughness += Math.max(...[...spin(x.n).toArray(), ...spin(y.n).toArray()].map(Math.abs))
    }
    roughness = Math.min(1, roughness)
    specular = gray(0.04).lerp(base, metal)
    base.multiplyScalar(1 - metal)
  }
  const strength = m.specularMap ? sample(m.specularMap, uv)[0] : 1
  const ao = m.aoMap ? (sample(m.aoMap, uv)[0] - 1) * m.aoMapIntensity + 1 : 1
  const diffuse = gray(0)
  const gloss = gray(0)
  const blockers: THREE.Object3D[] = []
  scene.traverse((v) => void (v.castShadow && (v as any).isMesh && blockers.push(v)))
  scene.traverse((v) => {
    const l = v as any
    if (!l.isLight) return
    const color = l.color.clone().multiplyScalar(l.intensity)
    if (l.isAmbientLight) return void diffuse.add(color.multiplyScalar(ao))
    if (l.isHemisphereLight) {
      const up = l.position.clone().normalize()
      return void diffuse.add(l.groundColor.clone().lerp(l.color, 0.5 * normal.dot(up) + 0.5).multiplyScalar(l.intensity * ao))
    }
    const toward = l.position.clone()
    let far = Infinity
    if (!l.isDirectionalLight) {
      toward.sub(hit.point)
      far = toward.length()
      color.multiplyScalar((1 / Math.max(far ** l.decay, 0.01)) * (l.distance > 0 ? clamp(1 - (far / l.distance) ** 4) ** 2 : 1))
    }
    toward.normalize()
    if (l.isSpotLight) {
      const axis = l.position.clone().sub(l.target.position).normalize()
      color.multiplyScalar(THREE.MathUtils.smoothstep(toward.dot(axis), Math.cos(l.angle), Math.cos(l.angle * (1 - l.penumbra)) + 1e-9))
    }
    if (mesh.receiveShadow && blockers.length) {
      const caster = new THREE.Raycaster(hit.point, toward, 0.001, far)
      if (caster.intersectObjects(blockers, false).length) return
    }
    if (m.isMeshToonMaterial) return void diffuse.add(color.multiplyScalar(sample(m.gradientMap, new THREE.Vector2(plain.dot(toward) * 0.5 + 0.5, 0))[0]))
    const nl = clamp(normal.dot(toward))
    color.multiplyScalar(nl)
    diffuse.add(color)
    const half = toward.clone().add(view).normalize()
    const [nh, nv, vh] = [clamp(normal.dot(half)), clamp(normal.dot(view)), clamp(view.dot(half))]
    const fresnel = 2 ** ((-5.55473 * vh - 6.98316) * vh)
    const F = specular.clone().multiplyScalar(1 - fresnel).add(gray(fresnel))
    if (m.isMeshPhongMaterial) gloss.add(F.multiply(color).multiplyScalar((0.25 / Math.PI) * (m.shininess * 0.5 + 1) * nh ** m.shininess * strength))
    else if (standard) {
      const a2 = roughness ** 4
      const V = 0.5 / Math.max(nl * Math.sqrt(a2 + (1 - a2) * nv * nv) + nv * Math.sqrt(a2 + (1 - a2) * nl * nl), 1e-6)
      const D = a2 / (1 - nh * nh * (1 - a2)) ** 2 / Math.PI
      gloss.add(F.multiply(color).multiplyScalar(V * D))
    }
  })
  const out = base.multiply(diffuse).multiplyScalar(1 / Math.PI).add(gloss)
  if (m.emissive) {
    const glow = m.emissive.clone().multiplyScalar(m.emissiveIntensity)
    if (m.emissiveMap) glow.multiply(rgb(...(sample(m.emissiveMap, uv) as [number, number, number])))
    out.add(glow)
  }
  return finish(out)
}

function pixels() {
  const caster = new THREE.Raycaster()
  for (const name of ["standard", "maps", "bump", "textures", "spots", "toon", "fog", "shadow", "instances", "groups"]) {
    const [scene, camera] = build(name)
    let out = `## ${name}\n`
    for (let y = 0; y < HEIGHT; y++)
      for (let x = 0; x < WIDTH; x++) {
        caster.setFromCamera(new THREE.Vector2(((x + 0.5) / WIDTH) * 2 - 1, 1 - ((y + 0.5) / HEIGHT) * 2), camera)
        let c: number[] = [0, 0, 0]
        for (const hit of caster.intersectObjects(scene.children, true)) {
          const got = shade(hit, scene, camera, x + 0.5, y + 0.5, caster.ray)
          if (!got) continue
          c = got
          break
        }
        out += c.map((v) => Math.floor(clamp(v) * 255 + 0.5)).join(" ") + "\n"
      }
    print(out)
  }
}

const group = process.argv[2] ?? "shapes"
if (group === "files") await files(process.argv[3] ?? "fixtures")
else if (group === "pixels") pixels()
else shapes()

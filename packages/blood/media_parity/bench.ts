// The original's side of `bench.blood`. Usage: bun bench.ts <png> <jpeg> <mp3>
import { Audio, ImageRenderable, NativeImage } from "@opentui/core"
import { createTestRenderer } from "@opentui/core/testing"
import { readFileSync } from "node:fs"

const files = process.argv.slice(2, 5)
const median = (times: number[]) => Math.floor(times.sort((a, b) => a - b)[times.length >> 1] / 1000)

for (const file of files.slice(0, 2)) {
  const data = readFileSync(file)
  const times: number[] = []
  for (let i = 0; i < 15; i++) {
    const start = Bun.nanoseconds()
    const image = NativeImage.decode(data)
    image.raw() // PNG pixels are decoded on first use.
    times.push(Bun.nanoseconds() - start)
    image.dispose()
  }
  console.log(`decode ${file} median_us=${median(times)}`)
}
for (const [width, height] of [[80, 24], [200, 60]]) {
  const { renderer, renderOnce } = await createTestRenderer({ width, height })
  const node = new ImageRenderable(renderer, { width: "100%", height: "100%", fit: "fill", protocol: "blocks" })
  renderer.root.add(node)
  const times: number[] = []
  for (let i = 0; i < 220; i++) {
    const pixels = new Uint8Array(640 * 360 * 4)
    for (let at = 0; at < 640 * 360; at++) {
      pixels[at * 4] = at + i
      pixels[at * 4 + 1] = Math.floor(at / 640) + i
      pixels[at * 4 + 2] = i
      pixels[at * 4 + 3] = 255
    }
    const start = Bun.nanoseconds()
    const image = NativeImage.fromRgba(pixels, 640, 360)
    node.source = image
    image.dispose()
    await node.loadPromise
    await renderOnce()
    if (i >= 20) times.push(Bun.nanoseconds() - start)
  }
  console.log(`new 640x360 picture as blocks ${width}x${height} median_us=${median(times)}`)
  renderer.destroy()
}
const a = Audio.create()
a.startMixer()
const sound = (await a.loadSoundFile(files[2]))!
for (let i = 0; i < 32; i++) a.play(sound, { loop: true, volume: 0.1 })
const times: number[] = []
for (let i = 0; i < 500; i++) {
  const start = Bun.nanoseconds()
  a.mixFrames(480, 2)
  times.push(Bun.nanoseconds() - start)
}
console.log(`mix 10 ms of 32 voices median_us=${median(times)}`)
process.exit(0)

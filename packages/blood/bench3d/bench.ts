// The filters and supersampling of `main.blood`, timed with the original OpenTUI.
// Run: bun bench.ts  (needs @opentui/core; see parity3d/README.md)
import * as core from "@opentui/core"
import { ptr } from "bun:ffi"

const owner = new core.ResourceContext({ objectCapacity: 1024, renderCellsMax: 100000 })
for (const [cols, rows] of [[80, 24], [200, 60]]) {
  const b = core.OptimizedBuffer.create(cols, rows, "unicode", { owner, id: "bench" })
  b.withBuffers(({ char, fg, bg }) => {
    for (let i = 0; i < cols * rows; i++) {
      const v = (i * 37) % 256
      char[i] = 32
      fg.set([v, 255 - v, 128, 255], i * 4)
      bg.set([128, v, 255 - v, 255], i * 4)
    }
  })
  const pixels = new Uint8Array(cols * rows * 16)
  for (let i = 0; i < cols * rows * 4; i++) pixels.set([(i * 7) % 256, Math.floor(i / 50) % 256, 90, 255], i * 4)
  const vignette = new core.VignetteEffect(0.5)
  const clouds = new core.CloudsEffect()
  const cases: [string, () => void][] = [
    ["supersample", () => b.drawSuperSampleBuffer(0, 0, ptr(pixels), pixels.length, "rgba8unorm", cols * 8)],
    ["matrix", () => b.colorMatrixUniform(core.SEPIA_MATRIX, 1, 3)],
    ["vignette", () => vignette.apply(b)],
    ["clouds", () => clouds.apply(b, 0.03)],
  ]
  for (const [name, run] of cases) {
    const times: number[] = []
    for (let i = 0; i < 550; i++) {
      const start = Bun.nanoseconds()
      run()
      if (i >= 50) times.push(Bun.nanoseconds() - start)
    }
    times.sort((x, y) => x - y)
    console.log(`${name} ${cols}x${rows} median_us=${Math.floor(times[250] / 1000)} p99_us=${Math.floor(times[495] / 1000)}`)
  }
}

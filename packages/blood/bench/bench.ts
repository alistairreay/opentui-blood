// The original OpenTUI side of the benchmark: the screen `main.blood` builds, drawn by @opentui/core.
// Run with `BENCH_MODE`, `BENCH_COLS` and `BENCH_ROWS`, as documented in bench/README.md.
import { BoxRenderable, ScrollBoxRenderable, SelectRenderable, TextRenderable } from "@opentui/core"
import { createTestRenderer } from "@opentui/core/testing"

const WARMUP = 200
const FRAMES = 2000
const mode = process.env.BENCH_MODE ?? "frames"
const cols = Number(process.env.BENCH_COLS ?? 80)
const rows = Number(process.env.BENCH_ROWS ?? 24)

function build(ctx: any) {
  const root = ctx.root
  const add = <T>(parent: any, node: T): T => (parent.add(node), node)
  const header = add(root, new BoxRenderable(ctx, { border: true, borderStyle: "rounded", title: "Dashboard", height: 3 }))
  const title = add(header, new TextRenderable(ctx, { content: "OpenTUI benchmark" }))
  const body = add(root, new BoxRenderable(ctx, { flexDirection: "row", flexGrow: 1 }))
  const side = add(body, new BoxRenderable(ctx, { border: true, title: "Services", width: 24 }))
  const options = Array.from({ length: 20 }, (_, i) => ({ name: `service ${i}`, description: `replica set ${i}` }))
  add(side, new SelectRenderable(ctx, { options, flexGrow: 1 }))
  const main = add(body, new BoxRenderable(ctx, { flexGrow: 1 }))
  const logs = add(main, new ScrollBoxRenderable(ctx, { border: true, title: "Log", stickyScroll: true, stickyStart: "bottom", flexGrow: 1 }))
  for (let i = 0; i < 100; i++) logs.add(new TextRenderable(ctx, { content: `line ${i}: the quick brown fox jumps over the lazy dog` }))
  const status = add(root, new TextRenderable(ctx, { content: "tick 0", height: 1, flexShrink: 0 }))
  return { status, title, logs }
}

async function timeFrames(change: string) {
  const { renderer, renderOnce } = await createTestRenderer({ width: cols, height: rows })
  const scene = build(renderer)
  const times: number[] = []
  let cells = 0
  for (let i = 0; i < WARMUP + FRAMES; i++) {
    const start = Bun.nanoseconds()
    if (change === "line") scene.status.content = `tick ${i}`
    if (change === "all") renderer.setBackgroundColor(i % 2 === 0 ? "#101020" : "#201010")
    if (change === "scroll") scene.logs.scrollBy(i % 2 === 0 ? -1 : 1)
    if (change === "layout") scene.title.content = i % 2 === 0 ? "OpenTUI benchmark, resized" : "OpenTUI benchmark"
    await renderOnce()
    const took = Bun.nanoseconds() - start
    if (i >= WARMUP) {
      times.push(took)
      cells += renderer.getStats().cellsUpdated
    }
  }
  renderer.destroy()
  times.sort((a, b) => a - b)
  const us = (q: number) => Math.floor(times[Math.floor(times.length * q)] / 1000)
  console.log(`${change} ${cols}x${rows} median_us=${us(0.5)} p99_us=${us(0.99)} cells_per_frame=${Math.floor(cells / FRAMES)}`)
}

if (mode === "first" || mode === "dump") {
  const { renderer, renderOnce, captureCharFrame } = await createTestRenderer({ width: cols, height: rows })
  build(renderer)
  await renderOnce()
  if (mode === "dump") {
    await renderOnce()
    process.stdout.write(captureCharFrame())
  } else console.log("drawn")
  renderer.destroy()
} else {
  for (const change of ["none", "line", "all", "scroll", "layout"]) await timeFrames(change)
}
process.exit(0)

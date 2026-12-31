// The original's side of `bench.blood`. Usage: bun bench.ts <patch file>, from a folder with @opentui/core 0.9.19
// installed. Writes the patch (200 hunks, 3,000 lines) first if the file is not there.
import { existsSync, readFileSync, writeFileSync } from "node:fs"

const from = (name: string): string => import.meta.resolve(name, `file://${process.cwd()}/x`)
const { DiffRenderable, ScrollBarRenderable } = await import(from("@opentui/core"))
const { createTestRenderer } = await import(from("@opentui/core/testing"))
const file = process.argv[2]
if (!existsSync(file)) {
  const lines = ["--- a/server.ts", "+++ b/server.ts"]
  for (let h = 0; h < 200; h++) {
    const at = h * 40 + 1
    lines.push(`@@ -${at},11 +${at},11 @@`)
    for (let i = 0; i < 4; i++) lines.push(`   const before${i} = await load(options.path, { retries: ${h}, timeout: ${i} })`)
    for (let i = 0; i < 4; i++) lines.push(`-  if (request.method === "GET" && request.url.startsWith("/api/${h}/${i}")) return handler(request)`)
    for (let i = 0; i < 4; i++) lines.push(`+  if (isRead(request) && routes.has(request.url)) return routes.get(request.url)!(request, response, ${i})`)
    for (let i = 0; i < 3; i++) lines.push(`   log("after", ${i})`)
  }
  writeFileSync(file, lines.join("\n") + "\n")
}
const patch = readFileSync(file, "utf8")
const median = (times: number[]) => Math.floor(times.sort((a, b) => a - b)[times.length >> 1] / 1000)
const size = { width: 120, height: 40 }

for (const view of ["unified", "split"] as const) {
  const opens: number[] = []
  for (let i = 0; i < 15; i++) {
    const start = Bun.nanoseconds()
    const t = await createTestRenderer(size)
    t.renderer.root.add(new DiffRenderable(t.renderer, { diff: patch, view, wrapMode: "word", flexGrow: 1 }))
    await t.renderOnce()
    // A split view lines its panes up after the first frame.
    if (view === "split") await t.renderOnce()
    opens.push(Bun.nanoseconds() - start)
    t.renderer.destroy()
  }
  console.log(`open ${view} median_us=${median(opens)}`)
  const t = await createTestRenderer(size)
  t.renderer.root.add(new DiffRenderable(t.renderer, { diff: patch, view, syncScroll: true, wrapMode: "word", flexGrow: 1 }))
  for (const wheel of [false, true]) {
    const frames: number[] = []
    for (let i = 0; i < 600; i++) {
      const start = Bun.nanoseconds()
      if (wheel) await t.mockMouse.scroll(20, 10, "down")
      await t.renderOnce()
      if (i >= 100) frames.push(Bun.nanoseconds() - start)
    }
    console.log(`${wheel ? "scroll" : "redraw"} ${view} median_us=${median(frames)}`)
  }
  t.renderer.destroy()
}
const t = await createTestRenderer(size)
const bar = new ScrollBarRenderable(t.renderer, { orientation: "vertical", height: "100%" })
bar.scrollSize = 5000
bar.viewportSize = 40
t.renderer.root.add(bar)
await t.renderOnce()
await t.mockMouse.pressDown(119, 0)
const frames: number[] = []
for (let i = 0; i < 600; i++) {
  const start = Bun.nanoseconds()
  await t.mockMouse.moveTo(119, i % 40)
  await t.renderOnce()
  if (i >= 100) frames.push(Bun.nanoseconds() - start)
}
console.log(`drag scrollbar median_us=${median(frames)}`)
process.exit(0)

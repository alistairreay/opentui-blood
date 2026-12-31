// The scenes of `images.blood`, drawn by @opentui/core. Usage: bun images.ts <images/fixtures>
import { BoxRenderable, ImageRenderable, TextRenderable } from "@opentui/core"
import { createTestRenderer } from "@opentui/core/testing"

const dir = process.argv[2]
const files = ["photo.png", "alpha.png", "photo.webp", "photo.gif", "photo.jpg", "turned.jpg"]
const sizes = [[40, 12], [17, 9], [9, 20], [60, 5]]
const hex = (c: any) => {
  const [r, g, b, a] = c.toInts()
  return a === 0 ? "none" : [r, g, b, a].map((v: number) => v.toString(16).padStart(2, "0")).join("")
}

async function show(name: string, file: string, width: number, height: number, options: any, plain: boolean) {
  const { renderer, renderOnce, captureSpans } = await createTestRenderer({ width, height })
  let parent: any = renderer.root
  if (!plain) {
    parent = new BoxRenderable(renderer, { width: "100%", height: "100%", border: true, backgroundColor: "#203040" })
    renderer.root.add(parent)
  }
  const image = new ImageRenderable(renderer, { source: `${dir}/${file}`, width: "100%", height: "100%", protocol: "blocks", ...options })
  parent.add(image)
  if (!plain) renderer.root.add(new TextRenderable(renderer, { content: "over", position: "absolute", left: 3, top: 2, bg: "#ff0000" }))
  await image.loadPromise
  if (image.loadError) throw image.loadError
  await renderOnce()
  console.log(`## ${name}`)
  for (const line of captureSpans().lines) {
    const cells: string[] = []
    for (const span of line.spans)
      for (const ch of span.text) cells.push(`${ch}|${ch === " " ? "-" : hex(span.fg)}|${hex(span.bg)}`)
    console.log(cells.join("\t"))
  }
  renderer.destroy()
}

const crop = { left: 10, top: 5, width: 50, height: 41 }
for (const file of files) {
  for (const [w, h] of sizes) {
    for (const fit of ["fit", "cover", "fill"]) await show(`${file} ${fit} ${w}x${h}`, file, w, h, { fit }, true)
    await show(`${file} crop ${w}x${h}`, file, w, h, { crop }, true)
  }
  await show(`${file} box`, file, 40, 14, {}, false)
  await show(`${file} faded`, file, 40, 14, { opacity: 0.4 }, false)
}
process.exit(0)

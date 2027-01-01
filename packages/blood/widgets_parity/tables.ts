// Random text tables, selected in with the mouse.
// Usage: bun tables.ts <folder> <seed> [scenes]  (see README.md)
import { TextRenderable, TextTableRenderable } from "@opentui/core"
import { ManualClock, createTestRenderer } from "@opentui/core/testing"
import { cells, escape, seeded, write } from "./common.ts"

const [folder, seedText, scenesText = "150"] = process.argv.slice(2)
const { below, chance, pick } = seeded(seedText)
const script: string[] = []
const result: string[] = []
const line = (...parts: unknown[]) => script.push(parts.map((p) => escape(String(p))).join("|"))
const WORDS = ["alpha", "beta", "a", "x=1;", "(call)", "漢", "カナ", "café", "👍", "foo_bar", "end.", "long-hyphen", "\n", ""]
const words = () => Array.from({ length: below(4) }, () => pick(WORDS)).join(" ").replaceAll(" \n ", "\n").replaceAll(",", "").replaceAll(";", "")

for (let n = 0; n < Number(scenesText); n++) {
  const [width, height] = [20 + below(40), 8 + below(12)]
  const clock = new ManualClock()
  const { renderer, renderOnce, captureSpans, mockMouse } = await createTestRenderer({ width, height, clock })
  let selected = ""
  renderer.on("selection", (s: any) => (selected = s.getSelectedText()))
  line("scene", width, height)
  result.push(`## scene ${n}`)
  const [rows, columns] = [1 + below(4), 1 + below(4)]
  const content = Array.from({ length: rows }, () => Array.from({ length: columns }, words))
  const o = {
    w: 10 + below(width - 10), wrap: pick(["word", "char", "none"]), mode: pick(["content", "full"]), padX: below(2), padY: pick([0, 0, 1]), border: chance(0.7), outer: chance(0.8), gap: below(3),
    bg: pick(["", "#3366ff"]), fg: pick(["", "#101010"]), align: pick(["left", "center", "right"]),
  }
  line("table", Object.values(o).join(","), content.map((r) => r.join(",")).join(";"))
  const f = new TextTableRenderable(renderer, {
    width: o.w, wrapMode: o.wrap as any, columnWidthMode: o.mode as any, cellPaddingX: o.padX, cellPaddingY: o.padY, border: o.border, outerBorder: o.outer, columnGap: o.gap, flexShrink: 0,
    selectionBg: o.bg || undefined, selectionFg: o.fg || undefined, columnAlignments: [o.align as any], content: content.map((r) => r.map((text) => [{ __isChunk: true as const, text }])),
  })
  renderer.root.add(f)
  renderer.root.add(new TextRenderable(renderer, { content: "text below it", flexShrink: 0 }))
  const show = async () => {
    await renderOnce()
    result.push(`text ${escape(f.getSelectedText())} ${f.hasSelection()} ${f.getSelection() && f.getSelection()!.start < f.getSelection()!.end ? `${f.getSelection()!.start}-${f.getSelection()!.end}` : "none"}`)
    const s = renderer.getSelection()
    result.push(s ? `selection ${s.anchor.x},${s.anchor.y} ${s.focus.x},${s.focus.y} ${s.bounds.x},${s.bounds.y},${s.bounds.width},${s.bounds.height} ${s.isDragging} ${s.behavior} ${s.touchedRenderables.length} ${s.selectedRenderables.length}` : "selection none")
    cells(captureSpans, result)
  }
  line("show")
  await show()
  const spot = () => [below(width), below(Math.min(height, f.height + 2))]
  for (let i = 0; i < 6; i++) {
    const [x, y] = spot()
    const clicks = pick([1, 1, 1, 2, 3])
    clock.advance(1000)
    let [lx, ly] = [x, y]
    for (let c = 0; c < clicks; c++) {
      line("press", x, y)
      await mockMouse.pressDown(x, y)
      if (c === clicks - 1) {
        line("show")
        result.push(`# press ${x} ${y} ${clicks}`)
        await show()
        for (let d = below(4); d > 0; d--) {
          ;[lx, ly] = spot()
          line("drag", lx, ly)
          await mockMouse.moveTo(lx, ly)
          line("show")
          result.push(`# drag ${lx} ${ly}`)
          await show()
        }
      }
      selected = ""
      line("release", lx, ly)
      await mockMouse.release(lx, ly)
      clock.advance(20)
    }
    line("show")
    result.push(`# release`, `event ${escape(selected)}`)
    await show()
  }
  renderer.destroy()
}
write(folder, "tables", script, result)
process.exit(0)

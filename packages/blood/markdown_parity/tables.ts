// Draws random text tables in random boxes with the original and writes every cell.
// Usage: bun tables.ts <output folder> [seed] [count], from a folder with @opentui/core 0.9.19 installed.
import { writeFileSync } from "node:fs"
import { core, dump, random, testing } from "./dump.ts"

const [out, seedText, countText] = process.argv.slice(2)
const { chance, int, pick } = random(Number(seedText ?? 1))
const words = ["a", "an", "table", "of", "words", "authentication", "deny-by-default", "src/index.ts", "漢字", "🎉", "x", "value", "supercalifragilistic", "1,024", "(ok)", "é"]
const text = (most: number) => Array.from({ length: int(0, most) }, () => pick(words)).join(pick([" ", " ", "  ", "\n"]))
const span = (most: number) => ({
  text: text(most),
  fg: pick(["", "", "#ff8800", "#5555ff80"]),
  bg: pick(["", "", "", "#303030"]),
  attrs: pick([0, 0, 1, 4, 8]),
})
const rowsOf = (rows: number, columns: number, most: number) =>
  Array.from({ length: rows }, () =>
    Array.from({ length: chance(0.1) ? int(0, columns) : columns }, () => Array.from({ length: int(0, 2) }, () => span(most))),
  )
const chunks = (rows: any[][][]) =>
  rows.map((row) =>
    row.map((cell) =>
      cell.map((s: any) => ({
        __isChunk: true, text: s.text, attributes: s.attrs,
        fg: s.fg ? core.parseColor(s.fg) : undefined, bg: s.bg ? core.parseColor(s.bg) : undefined,
      })),
    ),
  )

const script: unknown[] = []
const log: string[] = []
for (let i = 0; i < Number(countText ?? 200); i++) {
  const columns = int(1, 5)
  const c = {
    width: int(8, 90), height: int(6, 40), box: int(4, 80), boxed: chance(0.6), border: chance(0.3), row: chance(0.3),
    stretch: chance(0.7), before: chance(0.3), table_width: pick([0, 0, 0, int(5, 60)]), rows: rowsOf(int(0, 6), columns, pick([1, 3, 8])),
    again: chance(0.3) ? rowsOf(int(1, 5), columns, 4) : [], wrap: pick(["word", "word", "char", "none"]), mode: pick(["full", "content"]),
    fitter: pick(["proportional", "balanced"]), align: Array.from({ length: int(0, columns) }, () => pick(["left", "center", "right"])),
    pad: int(0, 1), pad_x: pick([-1, -1, 0, 1, 2]), pad_y: pick([-1, -1, 0, 1]), gap: int(0, 3), show: chance(0.85), inner: chance(0.7),
    outer: pick([-1, -1, 0, 1]), style: pick(["single", "double", "rounded", "heavy"]), border_color: pick(["", "#808080", "#80808080"]),
    border_bg: pick(["", "", "#101040"]), background: pick(["", "", "#202020"]), fg: pick(["", "#eeeeee"]), bg: pick(["", "", "#400000"]), attrs: pick([0, 0, 1]),
  }
  script.push(c)
  const { renderer, renderOnce, captureSpans } = await testing.createTestRenderer({ width: c.width, height: c.height })
  let parent: any = renderer.root
  if (c.boxed) {
    parent = new core.BoxRenderable(renderer, {
      width: c.box, border: c.border, flexDirection: c.row ? "row" : "column", alignItems: c.stretch ? "stretch" : "flex-start",
    })
    renderer.root.add(parent)
  }
  if (c.before) parent.add(new core.TextRenderable(renderer, { content: "above" }))
  const table = new core.TextTableRenderable(renderer, {
    content: chunks(c.rows), wrapMode: c.wrap as any, columnWidthMode: c.mode as any, columnFitter: c.fitter as any, columnAlignments: c.align as any,
    cellPadding: c.pad, cellPaddingX: c.pad_x < 0 ? undefined : c.pad_x, cellPaddingY: c.pad_y < 0 ? undefined : c.pad_y, columnGap: c.gap,
    showBorders: c.show, border: c.inner, outerBorder: c.outer < 0 ? undefined : c.outer === 1, borderStyle: c.style as any,
    borderColor: c.border_color || undefined, borderBackgroundColor: c.border_bg || undefined, backgroundColor: c.background || undefined,
    fg: c.fg || undefined, bg: c.bg || undefined, attributes: c.attrs, ...(c.table_width ? { width: c.table_width } : {}),
  })
  parent.add(table)
  await renderOnce()
  if (c.again.length > 0) {
    table.content = chunks(c.again)
    await renderOnce()
  }
  log.push(`## ${i}`, dump(captureSpans()))
  renderer.destroy()
}
writeFileSync(`${out}/tables-script.json`, JSON.stringify(script))
writeFileSync(`${out}/tables-original.txt`, log.join("\n") + "\n")
process.exit(0)

// The scenes of `scenes.blood`, built with the original OpenTUI and dumped in the same format.
// Run: bun parity/scenes.ts  (needs @opentui/core; see parity/README.md)
import {
  ASCIIFontRenderable, BoxRenderable, CodeRenderable, InputRenderable, ScrollBoxRenderable, SelectRenderable,
  SliderRenderable, TabSelectRenderable, TextRenderable, TextareaRenderable,
} from "@opentui/core"
import { createTestRenderer } from "@opentui/core/testing"

type Build = (ctx: any, root: any) => void
type Scene = { name: string; width: number; height: number; build: Build }

const box = (ctx: any, parent: any, o: any) => { const n = new BoxRenderable(ctx, o); parent.add(n); return n }
const text = (ctx: any, parent: any, o: any) => { const n = new TextRenderable(ctx, o); parent.add(n); return n }

const choices = ["Alpha", "Beta", "Gamma", "Delta", "Epsilon", "Zeta", "Eta"].map((name) => ({
  name, description: `${name} description`,
}))

// A scroll box between two lines of text; `wrap` also puts it inside a growing box.
const squeeze = (c: any, r: any, count: number, wrap: boolean) => {
  text(c, r, { content: "top" })
  const parent = wrap ? box(c, r, { flexGrow: 1 }) : r
  const s = new ScrollBoxRenderable(c, { border: true, stickyScroll: true, stickyStart: "bottom" })
  parent.add(s)
  for (let i = 0; i < count; i++) s.add(new TextRenderable(c, { content: `item ${i}` }))
  text(c, r, { content: "bottom" })
}

export const scenes: Scene[] = [
  { name: "box-title", width: 30, height: 7, build: (c, r) => {
    const b = box(c, r, { border: true, title: "Settings", padding: 1, width: 24, height: 6 })
    text(c, b, { content: "Hello from OpenTUI" })
  } },
  { name: "border-styles", width: 44, height: 5, build: (c, r) => {
    const row = box(c, r, { flexDirection: "row", gap: 1, height: 4 })
    for (const borderStyle of ["single", "double", "rounded", "heavy"] as const)
      box(c, row, { borderStyle, width: 10, height: 4, title: borderStyle, titleAlignment: "center" })
  } },
  { name: "partial-sides", width: 30, height: 6, build: (c, r) => {
    const row = box(c, r, { flexDirection: "row", gap: 2, height: 5 })
    box(c, row, { border: ["left"], width: 5, height: 5 })
    box(c, row, { border: ["top", "bottom"], width: 8, height: 5 })
    box(c, row, { border: ["top", "left"], width: 8, height: 5, borderColor: "#00ff00" })
  } },
  { name: "flex-grow", width: 40, height: 4, build: (c, r) => {
    const row = box(c, r, { flexDirection: "row", width: "100%", height: 3 })
    box(c, row, { border: true, flexGrow: 1 })
    box(c, row, { border: true, flexGrow: 2 })
    box(c, row, { border: true, flexGrow: 1, flexBasis: 0 })
  } },
  { name: "justify", width: 30, height: 8, build: (c, r) => {
    for (const justifyContent of ["flex-start", "center", "flex-end", "space-between", "space-around", "space-evenly"] as const) {
      const row = box(c, r, { flexDirection: "row", justifyContent, height: 1, width: 30 })
      for (const s of ["aa", "bbb", "c"]) text(c, row, { content: s })
    }
  } },
  { name: "align-center", width: 30, height: 9, build: (c, r) => {
    const b = box(c, r, { border: true, width: 30, height: 9, alignItems: "center", justifyContent: "center" })
    text(c, b, { content: "centered" })
    box(c, b, { border: true, width: 12, height: 3, marginTop: 1 })
  } },
  { name: "wrap-words", width: 18, height: 10, build: (c, r) => {
    text(c, r, { content: "The quick brown fox jumps over the lazy dog, twice-over: supercalifragilisticexpialidocious/path.ts end" })
  } },
  { name: "wrap-char", width: 10, height: 6, build: (c, r) => {
    text(c, r, { content: "abcdefghij klmnopqrstuvwxyz  0123", wrapMode: "char" })
  } },
  { name: "truncate", width: 16, height: 2, build: (c, r) => {
    text(c, r, { content: "a-very-long-file-name.tsx", wrapMode: "none", truncate: true })
  } },
  { name: "overlay", width: 24, height: 6, build: (c, r) => {
    text(c, r, { content: "background text here\nand a second line\nthird" })
    box(c, r, { position: "absolute", left: 4, top: 1, width: 12, height: 3, backgroundColor: "#0000ff80", border: true, borderColor: "#ffffff80" })
    box(c, r, { position: "absolute", left: 14, top: 0, width: 8, height: 4, backgroundColor: "#ff0000", opacity: 0.5 })
  } },
  { name: "wide-chars", width: 14, height: 4, build: (c, r) => {
    const b = box(c, r, { border: true, width: 14, height: 4 })
    text(c, b, { content: "漢字テキスト café 👍" })
  } },
  { name: "percent-minmax", width: 40, height: 8, build: (c, r) => {
    const row = box(c, r, { flexDirection: "row", width: "100%", height: "50%" })
    box(c, row, { border: true, width: "25%" })
    box(c, row, { border: true, width: "25%", minWidth: 14 })
    box(c, row, { border: true, flexGrow: 1, maxWidth: 6 })
  } },
  { name: "flex-wrap", width: 22, height: 8, build: (c, r) => {
    const row = box(c, r, { flexDirection: "row", flexWrap: "wrap", gap: 1, width: 22 })
    for (let i = 0; i < 7; i++) box(c, row, { border: true, width: 6, height: 3, title: "" })
  } },
  { name: "select", width: 30, height: 9, build: (c, r) => {
    const s = new SelectRenderable(c, { options: choices, height: 8, width: 28, showScrollIndicator: true })
    r.add(s)
    s.setSelectedIndex(4)
  } },
  { name: "tab-select", width: 40, height: 4, build: (c, r) => {
    const s = new TabSelectRenderable(c, { options: choices, width: 40, tabWidth: 12 })
    r.add(s)
    s.setSelectedIndex(1)
  } },
  { name: "input", width: 24, height: 3, build: (c, r) => {
    const a = new InputRenderable(c, { placeholder: "Your name", width: 20 })
    const b = new InputRenderable(c, { value: "Ada Lovelace", width: 20, backgroundColor: "#222222", textColor: "#eeeeee" })
    r.add(a)
    r.add(b)
  } },
  { name: "textarea", width: 16, height: 5, build: (c, r) => {
    r.add(new TextareaRenderable(c, { initialValue: "first line is long enough to wrap\nsecond\nthird", width: 16, height: 5 }))
  } },
  { name: "slider", width: 24, height: 7, build: (c, r) => {
    r.add(new SliderRenderable(c, { orientation: "horizontal", value: 33, min: 0, max: 100, width: 20, height: 1 }))
    r.add(new SliderRenderable(c, { orientation: "horizontal", value: 100, min: 0, max: 100, viewPortSize: 40, width: 20, height: 1 }))
    r.add(new SliderRenderable(c, { orientation: "vertical", value: 70, min: 0, max: 100, width: 2, height: 5 }))
  } },
  { name: "scrollbox", width: 22, height: 7, build: (c, r) => {
    const s = new ScrollBoxRenderable(c, { width: 20, height: 6 })
    r.add(s)
    for (let i = 0; i < 20; i++) s.add(new TextRenderable(c, { content: `item number ${i}` }))
  } },
  { name: "font-tiny", width: 40, height: 3, build: (c, r) => { r.add(new ASCIIFontRenderable(c, { text: "Blood 42", font: "tiny" })) } },
  { name: "font-block", width: 60, height: 7, build: (c, r) => { r.add(new ASCIIFontRenderable(c, { text: "TUI!", font: "block", color: ["#ff0000", "#00ff00"] })) } },
  { name: "font-slick", width: 60, height: 7, build: (c, r) => { r.add(new ASCIIFontRenderable(c, { text: "OK", font: "slick" })) } },
  { name: "font-shade", width: 60, height: 8, build: (c, r) => { r.add(new ASCIIFontRenderable(c, { text: "OK", font: "shade" })) } },
  { name: "font-huge", width: 60, height: 12, build: (c, r) => { r.add(new ASCIIFontRenderable(c, { text: "Hi", font: "huge" })) } },
  { name: "font-grid", width: 60, height: 8, build: (c, r) => { r.add(new ASCIIFontRenderable(c, { text: "ab", font: "grid" })) } },
  { name: "font-pallet", width: 60, height: 8, build: (c, r) => { r.add(new ASCIIFontRenderable(c, { text: "ab", font: "pallet" })) } },
  { name: "scrollbox-squeeze", width: 20, height: 10, build: (c, r) => squeeze(c, r, 30, false) },
  { name: "scrollbox-fit", width: 20, height: 10, build: (c, r) => squeeze(c, r, 6, false) },
  { name: "scrollbox-short", width: 20, height: 10, build: (c, r) => squeeze(c, r, 2, false) },
  { name: "scrollbox-nested", width: 20, height: 10, build: (c, r) => squeeze(c, r, 30, true) },
]

const hex = (c: any) => {
  const [r, g, b, a] = c.toInts()
  return a === 0 ? "none" : [r, g, b, a].map((v: number) => v.toString(16).padStart(2, "0")).join("")
}

export function dumpCell(ch: string, fg: string, bg: string, attr: number): string {
  // A blank shows no foreground unless an attribute draws on it.
  if (ch === " " && (attr & (8 | 32 | 128)) === 0) fg = "-"
  return `${ch}|${fg}|${bg}|${attr}`
}

async function main() {
  const only = process.argv[2]
  for (const scene of scenes) {
    if (only && scene.name !== only) continue
    const { renderer, renderOnce, captureSpans } = await createTestRenderer({ width: scene.width, height: scene.height })
    scene.build(renderer, renderer.root)
    await renderOnce()
    await renderOnce()
    const frame = captureSpans()
    console.log(`## ${scene.name}`)
    for (const line of frame.lines) {
      const cells: string[] = []
      for (const span of line.spans) {
        const fg = hex(span.fg)
        const bg = hex(span.bg)
        for (const { segment } of new Intl.Segmenter().segment(span.text)) {
          cells.push(dumpCell(segment, fg, bg, span.attributes & 0xff))
        }
      }
      console.log(cells.join("\t"))
    }
    renderer.destroy()
  }
  process.exit(0)
}

main()

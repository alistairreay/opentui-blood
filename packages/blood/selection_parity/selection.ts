// Builds random screens of text with the original OpenTUI, drags, clicks and types over them, and writes the script and
// what came of it. `main.blood` replays the script. Usage: bun selection.ts <folder> <seed> [scenes] [tables]  (see README.md)
import { writeFileSync } from "node:fs"
import {
  ASCIIFontRenderable, BoxRenderable, CodeRenderable, ScrollBoxRenderable, SyntaxStyle, TextRenderable, TextTableRenderable, TextareaRenderable,
} from "@opentui/core"
import { ManualClock, createTestRenderer } from "@opentui/core/testing"

const [folder, seedText, scenesText = "150", tables] = process.argv.slice(2)
let state = Number(seedText) * 2654435761 + 1
const random = () => {
  state = (state + 0x6d2b79f5) | 0
  let t = Math.imul(state ^ (state >>> 15), 1 | state)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const below = (n: number) => Math.floor(random() * n)
const pick = <T>(list: readonly T[]) => list[below(list.length)]
const chance = (p: number) => random() < p

const WORDS = ["alpha", "beta", "a", "src/lib.ts", "x=1;", "(call)", "漢", "カ", "café", "👍", "$PATH", "'q'", "supercalifragilistic", "end.", "漢字漢字", "日本語のテキスト", "a  b", "  "]
const COLORS = ["", "", "#3366ff", "#ff000080", "#101010"]

const words = (n: number, breaks: boolean) => {
  let out = chance(0.1) ? "  " : ""
  for (let i = 0; i < n; i++) out += pick(WORDS) + (i === n - 1 ? "" : breaks && chance(0.25) ? pick(["\n", "\n\n"]) : pick([" ", " ", " ", "\t"]))
  return out
}
const escape = (s: string) => s.replaceAll("\\", "\\\\").replaceAll("\n", "\\n").replaceAll("\t", "\\t")

const script: string[] = []
const result: string[] = []
const hex = (c: any) => {
  const [r, g, b, a] = c.toInts()
  return a === 0 ? "none" : [r, g, b, a].map((v: number) => v.toString(16).padStart(2, "0")).join("")
}
const or = (v: string) => v || undefined

for (let n = 0; n < Number(scenesText); n++) {
  const width = 16 + below(24)
  const height = 6 + below(8)
  const clock = new ManualClock()
  const { renderer, renderOnce, captureSpans, mockMouse, mockInput } = await createTestRenderer({ width, height, clock, kittyKeyboard: true })
  const events: string[] = []
  renderer.on("selection", (s: any) => events.push(`event ${escape(s.getSelectedText())}`))
  const line = (...parts: unknown[]) => script.push(parts.join("|"))
  line("scene", width, height)
  result.push(`## scene ${n}`)
  const nodes: any[] = [renderer.root]
  const parents = [0]
  const areas: any[] = []
  const add = (parent: number, node: any, holds = false) => {
    nodes[parent].add(node)
    nodes.push(node)
    if (holds) parents.push(nodes.length - 1)
  }
  const count = 2 + below(6)
  for (let i = 0; i < count; i++) {
    const parent = pick(parents)
    const kind = below(tables ? 18 : 12)
    if (kind < 2) {
      const dir = pick(["row", "column"] as const)
      const border = chance(0.4)
      line("box", parent, dir, border ? 1 : 0)
      add(parent, new BoxRenderable(renderer, { flexDirection: dir, border, flexShrink: 0 }), true)
    } else if (kind < 8) {
      const [content, wrapMode] = [words(1 + below(9), true), pick(["word", "word", "char", "none"] as const)]
      const textAlign = pick(["left", "left", "center", "right"] as const)
      const truncate = wrapMode === "none" && chance(0.5)
      const selectable = chance(0.9)
      const [selectionBg, selectionFg, fg, bg] = [pick(COLORS), pick(COLORS), pick(["", "#aabbcc"]), pick(["", "", "#224466"])]
      line("text", parent, wrapMode, textAlign, truncate ? 1 : 0, selectable ? 1 : 0, selectionBg, selectionFg, fg, bg, escape(content))
      add(parent, new TextRenderable(renderer, {
        content, wrapMode, textAlign, truncate, selectable, flexShrink: 0,
        selectionBg: or(selectionBg), selectionFg: or(selectionFg), fg: or(fg), bg: or(bg),
      }))
    } else if (kind > 11) {
      const [wrapMode, widthMode, align] = [pick(["word", "word", "char", "none"] as const), pick(["content", "full"] as const), pick(["left", "center", "right"] as const)]
      const [pad, border, selectable, selectionBg, selectionFg] = [below(2), chance(0.8), chance(0.9), pick(COLORS), pick(COLORS)]
      const columns = 1 + below(3)
      const cells = Array.from({ length: 1 + below(3) }, () => Array.from({ length: columns }, () => words(1 + below(4), chance(0.3))))
      line("table", parent, wrapMode, widthMode, align, pad, border ? 1 : 0, selectable ? 1 : 0, selectionBg, selectionFg, ...cells.map((row) => row.map(escape).join("\x1f")))
      add(parent, new TextTableRenderable(renderer, {
        content: cells.map((row) => row.map((text) => [{ __isChunk: true as const, text }])),
        wrapMode, columnWidthMode: widthMode, columnAlignments: Array.from({ length: columns }, () => align), cellPadding: pad, border, selectable,
        selectionBg: or(selectionBg), selectionFg: or(selectionFg), flexShrink: 0,
      }))
    } else if (kind === 8) {
      const [content, wrapMode] = [words(2 + below(8), true), pick(["none", "word"] as const)]
      line("code", parent, wrapMode, escape(content))
      add(parent, new CodeRenderable(renderer, { content, wrapMode, fg: "#e6edf3", syntaxStyle: SyntaxStyle.create(renderer.nativeScene), flexShrink: 0 }))
    } else if (kind === 9) {
      const [text, font] = [pick(["Hi", "a b", "OK"]), pick(["tiny", "tiny", "block"] as const)]
      const [selectionBg, selectionFg] = [pick(COLORS), pick(COLORS).slice(0, 7)]
      line("font", parent, font, selectionBg, selectionFg, text)
      add(parent, new ASCIIFontRenderable(renderer, { text, font, selectionBg: or(selectionBg), selectionFg: or(selectionFg) }))
    } else if (kind === 10) {
      const [content, w, h, bg] = [words(3 + below(9), true).replaceAll("\t", " "), 8 + below(10), 2 + below(3), pick(["", "#222244"])]
      line("area", parent, w, h, bg, escape(content))
      const area = new TextareaRenderable(renderer, { initialValue: content, width: w, height: h, backgroundColor: or(bg), flexShrink: 0 })
      add(parent, area)
      areas.push(nodes.length - 1)
    } else {
      const h = 3 + below(4)
      line("scroll", parent, h)
      add(parent, new ScrollBoxRenderable(renderer, { height: h, flexShrink: 0 }), true)
    }
  }
  // Pressing a scroll bar scrolls in the original, which is not what this compares.
  const onScrollbar = (x: number, y: number) =>
    nodes.some((node) => {
      if (!(node instanceof ScrollBoxRenderable)) return false
      const bar = node.verticalScrollBar
      return bar.visible && x >= bar.x && x < bar.x + bar.width && y >= bar.y && y < bar.y + bar.height
    })
  const show = async () => {
    await renderOnce()
    await renderOnce()
    result.push(...events.splice(0))
    const selection = renderer.getSelection()
    result.push(selection ? `selected ${escape(selection.getSelectedText())}` : "nothing")
    const cursor = nodes.find((node) => node instanceof TextareaRenderable && node.focused) as TextareaRenderable | undefined
    if (cursor) result.push(`cursor ${cursor.cursorOffset}`)
    for (const row of captureSpans().lines) {
      const cells: string[] = []
      for (const span of row.spans) {
        const [fg, bg] = [hex(span.fg), hex(span.bg)]
        for (const { segment } of new Intl.Segmenter().segment(span.text)) {
          cells.push(segment === " " ? ` |-|${bg}` : `${segment}|${fg}|${bg}`)
        }
      }
      result.push(cells.join("\t"))
    }
  }
  line("show")
  await show()
  let held = false
  const steps = 10 + below(12)
  let [x, y] = [below(width), below(height)]
  for (let i = 0; i < steps; i++) {
    const roll = random()
    if (held && roll < 0.65) {
      ;[x, y] = chance(0.5) ? [below(width), below(height)] : [Math.min(width - 1, Math.max(0, x + below(5) - 2)), Math.min(height - 1, Math.max(0, y + below(3) - 1))]
      line("drag", x, y)
      await mockMouse.moveTo(x, y)
    } else if (held) {
      line("release", x, y)
      await mockMouse.release(x, y)
      held = false
    } else if (roll < 0.7) {
      const again = chance(0.55)
      if (!again) [x, y] = [below(width), below(height)]
      if (onScrollbar(x, y)) continue
      const ctrl = chance(0.12)
      const wait = chance(0.2) ? 600 : 50
      clock.advance(wait)
      // Take the time as passed, or a drag at the edge of a text field scrolls for all of it at once.
      await renderOnce()
      line("clock", wait)
      line("press", x, y, ctrl ? 1 : 0)
      await mockMouse.pressDown(x, y, 0, { modifiers: { ctrl } })
      held = true
    } else if (roll < 0.76) {
      const [bg, fg] = [pick(COLORS), pick(COLORS)]
      line("colors", bg, fg)
      renderer.setSelectionColors(or(bg), or(fg))
    } else if (roll < 0.82) {
      const direction = pick(["up", "down"] as const)
      ;[x, y] = [below(width), below(height)]
      if (areas.length) continue
      line("wheel", x, y, direction)
      await mockMouse.scroll(x, y, direction)
    } else if (areas.length) {
      const index = pick(areas)
      if (!nodes[index].focused) {
        line("focus", index)
        nodes[index].focus()
      }
      const key = pick(["left", "right", "up", "down", "home", "end", "x", "backspace", "super+a"])
      const shift = !["x", "backspace", "super+a"].includes(key) && chance(0.75)
      line("key", (shift ? "shift+" : "") + key)
      if (key === "x") mockInput.pressKey("x")
      else if (key === "backspace") mockInput.pressBackspace()
      else if (key === "super+a") mockInput.pressKey("a", { super: true })
      else if (key === "home" || key === "end") mockInput.pressKey(key.toUpperCase() as any, { shift })
      else mockInput.pressArrow(key as any, { shift })
    } else continue
    line("show")
    result.push(`# ${script[script.length - 2]}`)
    await show()
  }
  renderer.destroy()
}
writeFileSync(`${folder}/selection-script.txt`, script.join("\n") + "\n")
writeFileSync(`${folder}/selection-original.txt`, result.join("\n") + "\n")
process.exit(0)

// Random `Text`s and the trees of nodes in them, and the `TextBuffer` and its view, changed in every way.
// Usage: bun text.ts <folder> <seed> [scenes]  (see README.md)
import {
  OptimizedBuffer, RGBA, StyledText, SyntaxStyle, TextBuffer, TextBufferView, TextNodeRenderable, TextRenderable,
} from "@opentui/core"
import { createTestRenderer } from "@opentui/core/testing"
import { cells, escape, seeded, write } from "./common.ts"

const [folder, seedText, scenesText = "150"] = process.argv.slice(2)
const { below, chance, pick } = seeded(seedText)
const script: string[] = []
const result: string[] = []
const line = (...parts: unknown[]) => script.push(parts.map((p) => escape(String(p))).join("|"))
const WORDS = ["alpha", "beta", "a", "src/lib.ts", "x=1;", "(call)", "漢", "カナ", "café", "👍", "foo_bar", "end.", "漢字abc", "a  b", "long-hyphen", "“q”", "supercalifragilistic"]
const words = (n: number, breaks = true) => {
  let out = ""
  for (let i = 0; i < n; i++) out += pick(WORDS) + (i === n - 1 ? "" : breaks && chance(0.25) ? pick(["\n", "\n\n"]) : pick([" ", " ", " ", "\t", ""]))
  return out
}
const COLORS = ["", "", "#ff2200", "#00aa44", "#8888ff"]
const or = (v: string) => v || undefined
const color = (v: string) => (v ? RGBA.fromHex(v) : undefined)
// Every style function in turn, and text, as chunks and as the script's own words for them.
const chunks = (n: number) => {
  const list = []
  for (let i = 0; i < n; i++) list.push({ text: words(1 + below(3)), fg: pick(COLORS), bg: pick(COLORS), attributes: pick([0, 0, 1, 2, 4, 8]) })
  return list
}
const packed = (list: any[]) => list.map((c) => `${c.fg},${c.bg},${c.attributes},${c.text.replaceAll(",", "")}`).join("~~")
const clean = (list: any[]) => list.map((c) => ({ ...c, text: c.text.replaceAll(",", "") }))
const styled = (list: any[]) => new StyledText(clean(list).map((c) => ({ __isChunk: true, text: c.text, fg: color(c.fg), bg: color(c.bg), attributes: c.attributes })) as any)

for (let n = 0; n < Number(scenesText); n++) {
  const [width, height] = [12 + below(28), 4 + below(8)]
  const { renderer, renderOnce, captureSpans, mockMouse } = await createTestRenderer({ width, height })
  line("scene", width, height)
  result.push(`## scene ${n}`)
  const tree = chance(0.4)
  const o = {
    w: chance(0.3) ? "auto" : 6 + below(width - 6), h: chance(0.4) ? "auto" : 1 + below(height), wrap: pick(["word", "word", "char", "none"]), align: pick(["left", "left", "center", "right"]),
    truncate: chance(0.2), fg: pick(COLORS), bg: pick(COLORS), attrs: pick([0, 0, 1, 4]), tab: pick(["", "", "→", "漢"]), tabColor: pick(["", "#ff0000"]), pad: pick([0, 0, 1]),
  }
  const content = tree ? "" : words(1 + below(12))
  line("text", Object.values(o).join(","), content)
  const f: any = new TextRenderable(renderer, {
    width: o.w as any, height: o.h as any, flexShrink: 0, wrapMode: o.wrap as any, textAlign: o.align as any, truncate: o.truncate, fg: or(o.fg), bg: or(o.bg),
    attributes: o.attrs, tabIndicator: or(o.tab), tabIndicatorColor: or(o.tabColor), padding: o.pad, ...(tree ? {} : { content }),
  } as any)
  renderer.root.add(f)
  const nodes: TextNodeRenderable[] = []
  const show = async () => {
    await renderOnce()
    await renderOnce()
    const info = f.lineInfo
    result.push(`text ${escape(f.plainText)} ${f.textLength} lines ${f.lineCount} ${f.virtualLineCount}`)
    result.push(`lines ${info.lineStartCols} ${info.lineWidthCols} ${info.lineSources} ${info.lineWraps} ${info.lineWidthColsMax}`)
    result.push(`scroll ${f.scrollX},${f.scrollY} of ${f.scrollWidth},${f.scrollHeight} to ${f.maxScrollX},${f.maxScrollY}`)
    cells(captureSpans, result)
  }
  line("show")
  await show()
  for (let i = 0; i < 8 + below(20); i++) {
    const before = script.length
    const roll = below(tree ? 100 : 50)
    if (roll < 4 && !tree) {
      const text = words(1 + below(12))
      line("set", text)
      f.content = text
    } else if (roll < 8 && !tree) {
      const list = chunks(1 + below(4))
      line("styled", packed(list))
      f.content = styled(list)
    } else if (roll < 13) {
      const c = pick(COLORS)
      line("fg", c)
      f.fg = or(c)
    } else if (roll < 16) {
      const c = pick(COLORS)
      line("bg", c)
      f.bg = or(c)
    } else if (roll < 19) {
      const a = pick([0, 1, 4, 8])
      line("attrs", a)
      f.attributes = a
    } else if (roll < 23) {
      const w = pick(["word", "char", "none"])
      line("wrap", w)
      f.wrapMode = w
    } else if (roll < 26) {
      const a = pick(["left", "center", "right"])
      line("align", a)
      f.textAlign = a
    } else if (roll < 28) {
      const t = chance(0.5)
      line("truncate", t ? 1 : 0)
      f.truncate = t
    } else if (roll < 31) {
      const [t, c] = [pick(["→", "漢", "a"]), pick(["#ff0000", "#00ff00"])]
      line("tab", t, c)
      f.tabIndicator = t
      f.tabIndicatorColor = c
    } else if (roll < 37) {
      const [x, y] = [below(30), below(8)]
      line("scroll", x, y)
      f.scrollX = x
      f.scrollY = y
    } else if (roll < 46) {
      const [x, y, dir] = [below(Math.max(1, f.width)), below(Math.max(1, f.height)), pick(["up", "down", "down", "left", "right"] as const)]
      line("wheel", x, y, dir)
      await mockMouse.scroll(x, y, dir)
    } else if (roll < 50) {
      const [w, h] = [6 + below(width - 6), 1 + below(height)]
      line("size", w, h)
      f.width = w
      f.height = h
    } else {
      const named = (k: number) => (k < 0 ? f.textNode : nodes[k])
      const any = () => below(nodes.length + 1) - 1
      const inside = (node: any, other: any) => {
        for (let at = node; at; at = at.parent) if (at === other) return true
        return false
      }
      const p = any()
      const count = named(p).children.length
      const at = below(count + 1)
      if (roll < 66 || nodes.length < 2) {
        const c = chunks(1)[0]
        line("node", packed([c]), chance(0.6) ? p : -2)
        const node = TextNodeRenderable.fromString(clean([c])[0].text, { fg: or(c.fg), bg: or(c.bg), attributes: c.attributes })
        nodes.push(node)
        if (!script.at(-1)!.endsWith("|-2")) named(p).add(node)
      } else if (roll < 72) {
        const text = words(1 + below(3))
        line("add-text", p, text, at)
        named(p).add(text, at)
      } else if (roll < 76) {
        const list = chunks(1 + below(3))
        line("add-spans", p, packed(list), at)
        named(p).add(styled(list), at)
      } else if (roll < 84) {
        const c = below(nodes.length)
        if (inside(named(p), nodes[c])) continue
        line("add", p, c, at)
        named(p).add(nodes[c], at)
      } else if (roll < 88) {
        const c = nodes.findIndex((x) => x.parent === named(p))
        if (c < 0) continue
        line("remove", p, c)
        named(p).remove(nodes[c])
      } else if (roll < 92) {
        if (count === 0) continue
        const index = below(count)
        const c = chance(0.5) ? below(nodes.length) : -1
        if (c >= 0 && (inside(named(p), nodes[c]) || named(p).children[index] === nodes[c])) continue
        const text = words(2)
        line("replace", p, c, text, index)
        named(p).replace(c >= 0 ? nodes[c] : text, index)
      } else if (roll < 95) {
        const anchor = nodes.findIndex((x) => x.parent === named(p))
        const c = chance(0.5) ? below(nodes.length) : -1
        if (anchor < 0 || (c >= 0 && inside(named(p), nodes[c]))) continue
        const text = words(2)
        line("before", p, c, text, anchor)
        named(p).insertBefore(c >= 0 ? nodes[c] : text, nodes[anchor])
      } else if (roll < 96) {
        line("clear", p)
        named(p).clear()
      } else {
        const k = below(nodes.length)
        const [a, b, c] = [pick(COLORS), pick(COLORS), pick([0, 1, 4])]
        line("style", k, a, b, c)
        nodes[k].fg = or(a)
        nodes[k].bg = or(b)
        nodes[k].attributes = c
      }
    }
    if (script.length === before) continue
    line("show")
    result.push(`# ${script[script.length - 2]}`)
    await show()
  }

  // The same kind of text with no renderable.
  line("buffer", width, height)
  result.push("## scene buffer")
  const buffer = TextBuffer.create("unicode", renderer.nativeScene)
  const view = TextBufferView.create(buffer)
  const style = SyntaxStyle.create(renderer.nativeScene)
  const ids = [
    style.registerStyle("red", { fg: RGBA.fromHex("#ff2200") }), style.registerStyle("blue", { bg: RGBA.fromHex("#0000aa") }),
    style.registerStyle("loud", { fg: RGBA.fromHex("#ffff00"), bg: RGBA.fromHex("#550055"), bold: true }),
  ]
  buffer.setSyntaxStyle(style)
  const target = OptimizedBuffer.create(width, height, "unicode", { owner: renderer.nativeScene } as any)
  let selected = false
  let sized = false
  let spans = false
  let behavior = "cell"
  for (let i = 0; i < 10 + below(20); i++) {
    const before = script.length
    const roll = i === 0 ? below(6) : below(100)
    if (roll < 8) {
      const text = words(1 + below(10))
      line("set", text)
      buffer.setText(text)
      spans = false
    } else if (roll < 18) {
      const text = words(1 + below(4))
      line("append", text)
      buffer.append(text)
    } else if (roll < 26) {
      const list = chunks(1 + below(4))
      line("styled", packed(list))
      buffer.setStyledText(styled(list))
      spans = true
    } else if (roll < 30) {
      const [a, b, c] = [pick(["#ff2200", "#00aa44"]), pick(["#111111", "#222222"]), pick([0, 1])]
      line("defaults", a, b, c)
      buffer.setDefaultFg(RGBA.fromHex(a))
      buffer.setDefaultBg(RGBA.fromHex(b))
      buffer.setDefaultAttributes(c)
    } else if (roll < 42) {
      const hl = { start: below(12), end: 5 + below(30), styleId: pick(ids), priority: below(3), hlRef: 1 + below(3) }
      if (hl.start >= hl.end) continue
      const l = below(buffer.getLineCount())
      const whole = chance(0.5)
      line(whole ? "hl-range" : "hl", l, hl.start, hl.end, ids.indexOf(hl.styleId) + 1, hl.priority, hl.hlRef)
      if (whole) buffer.addHighlightByCharRange(hl)
      else buffer.addHighlight(l, hl)
    } else if (roll < 45) {
      const ref = 1 + below(3)
      line("hl-remove", ref)
      buffer.removeHighlightsByRef(ref)
    } else if (roll < 47) {
      if (spans) continue // the styles of the text would go too
      const l = below(buffer.getLineCount())
      line("hl-clear", l)
      buffer.clearLineHighlights(l)
    } else if (roll === 47) {
      if (spans) continue
      line("hl-none")
      buffer.clearAllHighlights()
    } else if (roll < 51) {
      if (spans) continue // the original keeps the styles at the old columns
      const t = pick([2, 4, 3, 8])
      line("tab-width", t)
      buffer.setTabWidth(t)
    } else if (roll === 51) {
      if (spans) continue // the styles stay for the next text
      line("clear")
      buffer.clear()
    } else if (roll === 52) {
      line("reset")
      buffer.reset()
      buffer.setSyntaxStyle(style)
    } else if (roll < 58) {
      const m = pick(["word", "char", "none"])
      line("wrap", m)
      view.setWrapMode(m as any)
    } else if (roll < 63) {
      if (sized) continue
      const w = pick([0, 8, 12, 20])
      line("wrap-width", w)
      view.setWrapWidth(w || null)
    } else if (roll < 66) {
      const a = pick(["left", "center", "right"])
      line("align", a)
      view.setTextAlign(a as any)
    } else if (roll < 68) {
      const t = chance(0.5)
      line("truncate", t ? 1 : 0)
      view.setTruncate(t)
    } else if (roll < 74) {
      const [x, y, w, h] = [chance(0.7) ? 0 : below(6), below(4), 4 + below(width), 1 + below(height)]
      line("viewport", x, y, w, h)
      view.setViewport(x, y, w, h)
      sized = true
    } else if (roll < 77) {
      line("tab", "→", "#00ff00")
      view.setTabIndicator("→")
      view.setTabIndicatorColor(RGBA.fromHex("#00ff00"))
    } else if (roll < 82) {
      const [a, b] = [below(20), 1 + below(20)]
      if (a + b > buffer.getPlainText().length) continue
      view.setSelection(a, a + b, RGBA.fromHex("#3366ff"), RGBA.fromHex("#101010"))
      // An end inside a wide character moves in the original. The script keeps to ends between two.
      if (view.getSelection()?.start !== a || view.getSelection()?.end !== a + b) {
        line("unselect")
        view.resetSelection()
      } else line("select", a, a + b)
      selected = false
    } else if (roll < 88) {
      const c = [below(width), below(height), below(width), below(height)]
      const kind = pick(["cell", "cell", "word", "line"])
      line("cells", ...c, kind)
      view.setLocalSelection(c[0], c[1], c[2], c[3], undefined, undefined, kind as any)
      selected = !!view.getSelection()
      behavior = kind
    } else if (roll < 92) {
      if (!selected) continue
      const c = [below(width), below(height)]
      line("extend", ...c)
      view.updateLocalSelection(0, 0, c[0], c[1], undefined, undefined, behavior as any)
    } else if (roll < 94) {
      line("unselect")
      view.resetSelection()
      selected = false
    } else {
      const w = pick([0, 5, 10, 30])
      line("measure", w)
      const m = view.measureForDimensions(w, 5)!
      result.push(`measured ${m.lineCount} ${m.widthColsMax}`)
    }
    if (script.length === before) continue
    // A selection keeps to the text it was made on.
    if (/^(set|append|styled|clear|reset|tab-width)/.test(script.at(-1)!)) {
      line("unselect")
      view.resetSelection()
      selected = false
    }
    line("show")
    result.push(`# ${script[script.length - 2]}`)
    result.push(`text ${escape(buffer.getPlainText())} ${buffer.length} ${buffer.byteSize} lines ${buffer.getLineCount()} ${view.getVirtualLineCount()} tab ${buffer.getTabWidth()}`)
    for (const info of [view.lineInfo, view.logicalLineInfo]) result.push(`lines ${info.lineStartCols} ${info.lineWidthCols} ${info.lineSources} ${info.lineWraps} ${info.lineWidthColsMax}`)
    const s = view.getSelection()
    result.push(s && s.start < s.end ? `selected ${s.start}-${s.end} ${escape(view.getSelectedText())}` : "selected none")
    target.clear(RGBA.fromHex("#000000"))
    target.drawTextBuffer(view, 1, 0)
    cells(() => ({ lines: target.getSpanLines() }) as any, result)
  }
  renderer.destroy()
}
write(folder, "text", script, result)
process.exit(0)

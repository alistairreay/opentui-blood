// Random text fields, edited and changed in every way, with the original. `main.blood` repeats the script.
// Usage: bun editor.ts <folder> <seed> [scenes]  (see README.md)
import { InputRenderable, RGBA, StyledText, SyntaxStyle, TextRenderable, TextareaRenderable } from "@opentui/core"
import { ManualClock, createTestRenderer } from "@opentui/core/testing"
import { cells, escape, seeded, write } from "./common.ts"

const [folder, seedText, scenesText = "150"] = process.argv.slice(2)
const { below, chance, pick } = seeded(seedText)
const script: string[] = []
const result: string[] = []
const line = (...parts: unknown[]) => script.push(parts.map((p) => escape(String(p))).join("|"))
const WORDS = ["alpha", "beta", "a", "src/lib.ts", "x=1;", "(call)", "漢", "カナ", "café", "👍", "foo_bar", "end.", "漢字abc", "a  b", "\x07", "\x85", "long-hyphen", "“q”", "supercalifragilistic"]
const words = (n: number, breaks: boolean) => {
  let out = ""
  for (let i = 0; i < n; i++) out += pick(WORDS) + (i === n - 1 ? "" : breaks && chance(0.25) ? pick(["\n", "\n\n"]) : pick([" ", " ", " ", "\t", ""]))
  return out
}
const ACTIONS = ["left", "right", "up", "down", "line-home", "line-end", "visual-line-home", "visual-line-end", "buffer-home", "buffer-end", "word-forward", "word-backward"]
const SELECTABLE = ACTIONS
const EDITS = ["delete-line", "delete-to-line-end", "delete-to-line-start", "backspace", "delete", "newline", "undo", "redo", "delete-word-forward", "delete-word-backward", "select-all", "undo", "undo", "redo"]
const methods: Record<string, string> = {
  "left": "moveCursorLeft", "right": "moveCursorRight", "up": "moveCursorUp", "down": "moveCursorDown", "line-home": "gotoLineHome", "line-end": "gotoLineEnd",
  "visual-line-home": "gotoVisualLineHome", "visual-line-end": "gotoVisualLineEnd", "buffer-home": "gotoBufferHome", "buffer-end": "gotoBufferEnd",
  "word-forward": "moveWordForward", "word-backward": "moveWordBackward", "delete-line": "deleteLine", "delete-to-line-end": "deleteToLineEnd",
  "delete-to-line-start": "deleteToLineStart", "backspace": "deleteCharBackward", "delete": "deleteChar", "newline": "newLine", "undo": "undo", "redo": "redo",
  "delete-word-forward": "deleteWordForward", "delete-word-backward": "deleteWordBackward", "select-all": "selectAll",
}
const or = (v: string) => v || undefined
const spot = (p: any) => `${p.row}:${p.col}:${p.offset}`

for (let n = 0; n < Number(scenesText); n++) {
  const [width, height] = [16 + below(24), 5 + below(8)]
  const clock = new ManualClock()
  const { renderer, renderOnce, captureSpans, mockMouse } = await createTestRenderer({ width, height, clock, kittyKeyboard: true })
  line("scene", width, height)
  result.push(`## scene ${n}`)
  const events: string[] = []
  let known = ""
  let mouse = false
  const single = chance(0.2)
  const o = {
    w: chance(0.5) ? 8 + below(width - 8) : width, h: single ? 1 : 1 + below(height), wrap: single ? "none" : pick(["word", "word", "char", "none"]),
    margin: pick([0.2, 0.2, 0, 0.5, 0.35]), occupancy: chance(0.3) ? "boundary" : "cell", bg: pick(["", "#222244"]), fg: pick(["", "#aabbcc"]),
    fbg: pick(["", "#442222"]), ffg: pick(["", "#ddeeff"]), attrs: pick([0, 0, 0, 1, 2]), tab: pick(["", "", "→", "漢"]), tabColor: pick(["", "#ff0000"]),
    sbg: pick(["", "#3366ff"]), sfg: pick(["", "#101010"]), cursor: chance(0.9) ? 1 : 0, max: single && chance(0.5) ? 8 + below(20) : 1000,
  }
  const value = chance(0.15) ? "" : words(1 + below(single ? 5 : 14), !single)
  // Wrapping splits what a placeholder shows for a control character here, and not in the original.
  const placeholder = (chance(0.5) ? words(1 + below(3), !single && chance(0.3)) : "").replace(/[\x07\x85]/g, "")
  const styledPlaceholder = !single && chance(0.3)
  line("field", single ? "input" : "area", Object.values(o).join(","), value, placeholder, styledPlaceholder ? 1 : 0)
  const style = SyntaxStyle.create(renderer.nativeScene)
  const ids = [
    style.registerStyle("red", { fg: RGBA.fromHex("#ff2200") }), style.registerStyle("blue", { bg: RGBA.fromHex("#0000aa") }),
    style.registerStyle("loud", { fg: RGBA.fromHex("#ffff00"), bg: RGBA.fromHex("#550055"), bold: true }), style.registerStyle("lined", { underline: true }),
  ]
  const common = {
    width: o.w, height: o.h, flexShrink: 0, scrollMargin: o.margin, selectionOccupancy: o.occupancy as any, backgroundColor: or(o.bg), textColor: or(o.fg),
    focusedBackgroundColor: or(o.fbg), focusedTextColor: or(o.ffg), attributes: o.attrs, tabIndicator: or(o.tab), tabIndicatorColor: or(o.tabColor),
    selectionBg: or(o.sbg), selectionFg: or(o.sfg), showCursor: !!o.cursor, syntaxStyle: style,
    onCursorChange: (e: any) => events.push(`cursor ${e.line} ${e.visualColumn}`),
  }
  const split = (text: string) => new StyledText([
    { __isChunk: true, text: text.slice(0, 3), fg: RGBA.fromHex("#00ff88") }, { __isChunk: true, text: text.slice(3), bg: RGBA.fromHex("#333333"), attributes: 1 },
  ] as any)
  const f: any = single
    ? new InputRenderable(renderer, { ...common, value, placeholder, maxLength: o.max } as any)
    : new TextareaRenderable(renderer, { ...common, wrapMode: o.wrap as any, initialValue: value, placeholder: styledPlaceholder ? split(placeholder) : placeholder } as any)
  renderer.root.add(f)
  renderer.root.add(new TextRenderable(renderer, { content: "below the field", selectable: false, flexShrink: 0 }))
  const show = async () => {
    await renderOnce()
    await renderOnce()
    const last = events.splice(0)
    // The original also tells of a cursor that stayed where it was, and not of one that the mouse, or going up or down, moved.
    if (last.length && last.at(-1) !== known && !mouse) result.push(last.at(-1)!)
    known = `cursor ${f.logicalCursor.row} ${f.logicalCursor.col}`
    const selection = f.getSelection()
    const v = f.visualCursor
    result.push(`text ${escape(f.plainText)}`)
    result.push(`at ${spot(f.logicalCursor)} ${v.visualRow}:${v.visualCol} sel ${selection && selection.start < selection.end ? `${selection.start}-${selection.end} ${escape(f.getSelectedText())}` : "none"}`)
    result.push(`undo ${f.editBuffer.canUndo()} ${f.editBuffer.canRedo()} words ${spot(f.editBuffer.getNextWordBoundary())} ${spot(f.editBuffer.getPrevWordBoundary())} eol ${spot(f.editBuffer.getEOL())}`)
    const info = f.lineInfo
    // An empty field's lines are those of its placeholder in the original.
    if (f.plainText !== "") result.push(`lines ${f.lineCount} ${info.lineStartCols} ${info.lineWidthCols} ${info.lineSources} ${info.lineWraps} ${info.lineWidthColsMax}`)
    cells(captureSpans, result)
  }
  line("show")
  await renderOnce()
  events.length = 0
  known = `cursor ${f.logicalCursor.row} ${f.logicalCursor.col}`
  await show()
  const marks: number[] = []
  let held = false
  let chosen = false
  let [x, y] = [0, 0]
  const steps = 10 + below(25)
  for (let i = 0; i < steps; i++) {
    const roll = held ? 90 + below(5) : below(100)
    // The original can leave the cursor inside a tab or a wide character; here it is always between two.
    const between = () => f.editBuffer.stringIndexToCellOffset(below(f.plainText.length + 3))
    const spot = () => f.editBuffer.offsetToPosition(between())
    const before = script.length
    if (roll < 22) {
      const [name, select] = [pick(SELECTABLE), chance(0.35)]
      line("act", (select ? "select-" : "") + name)
      f[methods[name]]({ select })
    } else if (roll < 42) {
      const name = pick(EDITS)
      // A range that the app chose stays over text that changes under it, or past its end.
      if (chosen) {
        line("unselect")
        f.clearSelection()
        chosen = false
      }
      // These leave a selection over text that is gone.
      if ((name === "delete-to-line-end" || name === "delete-to-line-start") && f.hasSelection()) continue
      line("act", name)
      f[methods[name]]()
    } else if (roll < 50) {
      const text = words(1 + below(2), !single && chance(0.3))
      line("insert", text)
      f.insertText(text)
    } else if (roll < 53) {
      const { row: l, col: c } = chance(0.1) ? { row: below(6), col: 200 } : spot()
      line("cursor", l, c)
      f.setCursor(l, c)
    } else if (roll < 56) {
      const at = between()
      line("offset", at)
      f.cursorOffset = at
    } else if (roll === 56) {
      const l = below(f.lineCount + 2)
      line("goto", l)
      f.gotoLine(l)
    } else if (roll < 60) {
      const [a, b] = [between(), between()]
      if (f.plainText === "") continue
      const inclusive = chance(0.5)
      if (a === b || (!inclusive && a > b)) continue
      line(inclusive ? "choose-inclusive" : "choose", a, b)
      chosen = true
      if (inclusive) f.setSelectionInclusive(a, b)
      else f.setSelection(a, b)
    } else if (roll === 60) {
      line("unselect")
      f.clearSelection()
    } else if (roll === 61) {
      line("delete-selection")
      f.deleteSelection()
    } else if (roll < 64) {
      const a = spot()
      const b = spot()
      if (!a || !b || f.hasSelection()) continue
      line("delete-range", a.row, a.col, b.row, b.col)
      f.deleteRange(a.row, a.col, b.row, b.col)
    } else if (roll === 64) {
      if (f.hasSelection()) continue
      const text = words(1 + below(8), !single)
      if (single) continue
      line("replace", text)
      f.replaceText(text)
    } else if (roll === 65) {
      if (f.hasSelection()) continue
      const text = words(1 + below(8), !single)
      line("set", text)
      if (single) f.value = text
      else f.setText(text)
    } else if (roll === 66) {
      if (f.hasSelection()) continue
      line("clear")
      f.clear()
    } else if (roll < 69) {
      const [a, b] = [below(40), below(40)]
      line("range", a, b)
      result.push(`range ${escape(f.getTextRange(a, b))}`)
    } else if (roll < 72) {
      const hl = { start: below(20), end: below(30), styleId: pick(ids), priority: below(3), hlRef: below(3) + 1 }
      const l = below(f.lineCount)
      const whole = chance(0.5)
      line(whole ? "hl-range" : "hl", l, hl.start, hl.end, ids.indexOf(hl.styleId) + 1, hl.priority, hl.hlRef)
      if (whole) f.addHighlightByCharRange(hl)
      else f.addHighlight(l, hl)
    } else if (roll === 72) {
      const ref = 1 + below(3)
      line("hl-remove", ref)
      f.removeHighlightsByRef(ref)
    } else if (roll === 73) {
      const l = below(f.lineCount)
      line("hl-clear", l)
      f.clearLineHighlights(l)
    } else if (roll < 77) {
      const start = below(30)
      const m = { start, end: start + below(10), virtual: chance(0.4), styleId: pick([0, ...ids]), priority: below(3) }
      line("mark", m.start, m.end, m.virtual ? 1 : 0, m.styleId === 0 ? 0 : ids.indexOf(m.styleId) + 1, m.priority)
      marks.push(f.extmarks.create(m))
    } else if (roll === 77) {
      const o2 = pick(["cell", "boundary"])
      line("occupancy", o2)
      f.selectionOccupancy = o2
    } else if (roll === 78 && !single) {
      const w = pick(["word", "char", "none"])
      // The original leaves text that wraps from now on scrolled sideways.
      if (f.editorView.getViewport().offsetX > 0) continue
      line("wrap", w)
      f.wrapMode = w
    } else if (roll === 79) {
      const m = pick([0.2, 0, 0.5, 0.35])
      line("margin", m)
      f.scrollMargin = m
    } else if (roll === 80) {
      if (f.focused) {
        line("blur")
        f.blur()
      } else {
        line("focus")
        f.focus()
      }
    } else if (roll === 81) {
      const [w, h] = [6 + below(width - 6), single ? 1 : 1 + below(height)]
      line("size", w, h)
      f.width = w
      f.height = h
    } else if (roll < 86) {
      ;[x, y] = [below(o.w), below(o.h)]
      const dir = pick(["up", "down", "down", "left", "right"] as const)
      line("wheel", x, y, dir)
      await mockMouse.scroll(x, y, dir)
    } else if (roll < 90 && roll >= 86) {
      const c = pick(["#778899", "#112200"])
      line("color", c)
      f.textColor = c
    } else if (held && chance(0.4)) {
      line("release", x, y)
      await mockMouse.release(x, y)
      // Until the empty selection of a click goes, text that the app inserts can leave the view in the original.
      if (!f.hasSelection()) {
        line("unselect")
        f.clearSelection()
      }
      held = false
    } else if (held) {
      ;[x, y] = [below(f.width), below(f.height)]
      line("drag", x, y)
      await mockMouse.moveTo(x, y)
    } else {
      // An empty field's placeholder can be selected in the original.
      if (f.plainText === "") continue
      ;[x, y] = [below(f.width), below(f.height)]
      clock.advance(600)
      await renderOnce()
      line("press", x, y)
      await mockMouse.pressDown(x, y)
      held = true
    }
    if (script.length === before) continue
    mouse = /^(press|drag|release|wheel|act.(select-)?(up|down|visual-line-end)$)/.test(script.at(-1)!)
    line("show")
    result.push(`# ${script[script.length - 2]}`)
    await show()
    if (marks.length) {
      const all = f.extmarks.getAll().map((m: any) => `${marks.indexOf(m.id)}:${m.start}-${m.end}`)
      result.push(`marks ${all.sort().join(" ")}`)
    }
  }
  renderer.destroy()
}
write(folder, "editor", script, result)
process.exit(0)

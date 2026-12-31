// Builds fixed and random screens of diffs, line-number gutters and scrollbars with the original, works them with the
// mouse, keys and changed options, and writes a script of what it did and every cell it drew.
// Usage: bun scenes.ts <output folder> [seed] [count], from a folder with @opentui/core 0.9.19 installed.
import { writeFileSync } from "node:fs"

const from = (name: string): string => import.meta.resolve(name, `file://${process.cwd()}/x`)
const core = await import(from("@opentui/core"))
const { createTestRenderer } = await import(from("@opentui/core/testing"))
const { BoxRenderable, CodeRenderable, DiffRenderable, LineNumberRenderable, ScrollBarRenderable, ScrollBoxRenderable, SyntaxStyle, TextRenderable, TextareaRenderable } = core
const [out, seedText, countText] = process.argv.slice(2)

let seed = Number(seedText ?? 1)
const rand = (): number => {
  seed = (seed + 0x6d2b79f5) | 0
  let v = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  v = (v + Math.imul(v ^ (v >>> 7), 61 | v)) ^ v
  return ((v ^ (v >>> 14)) >>> 0) / 4294967296
}
const int = (low: number, high: number): number => low + Math.floor(rand() * (high - low + 1))
const pick = <T>(list: readonly T[]): T => list[int(0, list.length - 1)]!
const maybe = (chance: number): boolean => rand() < chance

const script: string[] = []
const log: string[] = []
type Options = Record<string, string | number | boolean>
const escape = (v: unknown): string => String(v).replaceAll("\\", "\\\\").replaceAll("\n", "\\n").replaceAll("\t", "\\t").replaceAll("\r", "\\r")
const say = (op: string, o: Options = {}): void => {
  script.push([op, ...Object.entries(o).map(([k, v]) => `${k}=${escape(v)}`)].join("\t"))
}

const hex = (c: any): string => {
  const [r, g, b, a] = c.toInts()
  return a === 0 ? "none" : [r, g, b, a].map((v: number) => v.toString(16).padStart(2, "0")).join("")
}
let t: any
let extra: () => string = () => ""
// A patch that does not parse is shown highlighted, and the two highlighters have different colours.
let plain: () => boolean = () => false
async function dump(): Promise<void> {
  for (let i = 0; i < 12; i++) {
    await t.renderOnce()
    await Promise.resolve()
  }
  say("dump")
  log.push(`== ${extra()}`)
  for (const line of t.captureSpans().lines) {
    const cells: string[] = []
    for (const span of line.spans)
      for (const { segment } of new Intl.Segmenter().segment(span.text))
        cells.push(segment === " " ? ` |${hex(span.bg)}` : `${segment}|${plain() ? "*" : hex(span.fg)}|${hex(span.bg)}`)
    log.push(cells.join("\t"))
  }
}
async function start(name: string, width: number, height: number): Promise<any> {
  t?.renderer.destroy()
  t = await createTestRenderer({ width, height })
  extra = () => ""
  plain = () => false
  say("scene", { name, width, height })
  log.push(`## ${name}`)
  return t.renderer
}

const WORDS = ["const", "x", "=", "value;", "return", "a.b(c)", "日本語", "hello,", "world", "{", "}", "the-long-hyphenated-word", "supercalifragilisticexpialidocious", "é", "👍", "if", "(n", ">", "10)"]
const line = (): string => {
  if (maybe(0.12)) return ""
  const indent = " ".repeat(pick([0, 0, 2, 4])) + (maybe(0.06) ? "\t" : "")
  return indent + Array.from({ length: maybe(0.2) ? int(8, 24) : int(1, 6) }, () => pick(WORDS)).join(" ")
}
function patch(): string {
  const lines = maybe(0.5) ? ["--- a/file.ts", "+++ b/file.ts"] : maybe(0.5) ? ["diff --git a/x b/x", "index 1..2 100644", "--- a/x", "+++ b/x"] : []
  let at = pick([1, 1, 8, 95, 998])
  let shift = 0
  for (let h = int(1, 3); h > 0; h--) {
    const body: string[] = []
    for (let k = int(1, 5); k > 0; k--) {
      const block = pick(["context", "context", "change", "add", "remove"])
      if (block === "context") for (let n = int(1, 3); n > 0; n--) { const l = line(); body.push(l === "" && maybe(0.5) && (n > 1 || k > 1) ? "" : ` ${l}`) }
      if (block === "change" || block === "remove") for (let n = int(1, 4); n > 0; n--) body.push(`-${line()}`)
      if (block === "change" || block === "add") for (let n = int(1, 4); n > 0; n--) body.push(`+${line()}`)
    }
    const old = body.filter((l) => l[0] !== "+").length
    const now = body.filter((l) => l[0] !== "-").length
    const range = (start: number, count: number) => (count === 1 && maybe(0.5) ? `${start}` : `${count === 0 ? start - 1 : start},${count}`)
    lines.push(`@@ -${range(at, old)} +${range(at + shift, now)} @@${maybe(0.3) ? " function f() {" : ""}`, ...body)
    if (h === 1 && maybe(0.2)) lines.push("\\ No newline at end of file")
    at += old + int(3, 30)
    shift += now - old
  }
  return lines.join("\n") + (maybe(0.8) ? "\n" : "")
}

const COLORS = ["#203040", "#80402080", "#aa5500", "transparent", "red", "#0f0"]
const COLOR_KEYS = ["fg", "lineNumberFg", "lineNumberBg", "addedBg", "removedBg", "contextBg", "addedContentBg", "removedContentBg", "contextContentBg", "addedSignColor", "removedSignColor", "addedLineNumberBg", "removedLineNumberBg"]
function diffOptions(all: boolean): Options {
  const o: Options = {}
  if (all || maybe(0.4)) o.view = pick(["unified", "split", "split"])
  if (all || maybe(0.4)) o.wrapMode = pick(["none", "word", "char"])
  if (all || maybe(0.2)) o.syncScroll = maybe(0.5)
  if (maybe(0.2)) o.showLineNumbers = maybe(0.5)
  if (all && maybe(0.5)) o.paddingLeft = int(0, 3)
  if (all && maybe(0.5)) o.paddingRight = int(0, 3)
  if (all && maybe(0.3)) o.minDigits = int(1, 5)
  for (const key of COLOR_KEYS) if (maybe(0.15)) o[key] = pick(COLORS)
  return o
}
const nest = ({ paddingLeft, paddingRight, minDigits, ...o }: any): any => {
  if (paddingLeft !== undefined || paddingRight !== undefined || minDigits !== undefined) o.gutter = { paddingLeft, paddingRight, minDigits }
  return o
}

async function diffScene(name: string, options: Options, width: number, height: number, inScroll: boolean): Promise<void> {
  const ctx = await start(name, width, height)
  let parent: any = ctx.root
  if (inScroll) {
    parent = new ScrollBoxRenderable(ctx, { height, scrollX: false })
    ctx.root.add(parent)
  }
  const above = maybe(0.3)
  if (above) parent.add(new TextRenderable(ctx, { content: "above" }))
  // Widths leave every pane some text: with none, the original keeps sizes from before it ran out of room.
  // With panes of n and a half columns the original measures text narrower than it draws it, and adds blank rows at the
  // end. So a diff that sets its own height gets an even width.
  const size = inScroll ? { width: 2 * int(15, 45) } : { flexGrow: 1 }
  say("diff", { ...options, inScroll, above, ...size })
  const view: any = new DiffRenderable(ctx, { ...nest(options), ...size })
  parent.add(view)
  plain = () => view._parseError !== null
  extra = () => `${view.getHunkRowOffsets().join(",")} ${view.height}`
  await dump()
  for (let step = int(1, 6); step > 0; step--) {
    const what = pick(["wheel", "wheel", "set", "diff", "resize"])
    if (what === "wheel") {
      const [x, y, direction, times] = [int(0, width - 1), int(0, height - 1), pick(["up", "down", "down", "down", "left", "right", "right"]), int(1, 6)]
      say("wheel", { x, y, direction, times })
      for (let i = 0; i < times; i++) await t.mockMouse.scroll(x, y, direction)
    } else if (what === "resize") {
      width = int(30, 110)
      height = int(4, 30)
      say("resize", { width, height })
      t.resize(width, height)
      if (inScroll) parent.height = height
    } else {
      const o: Options = what === "set" ? diffOptions(false) : { diff: patch() }
      say("set", o)
      Object.assign(view, nest(o))
    }
    await dump()
  }
}

async function linesScene(name: string): Promise<void> {
  const [width, height] = [int(16, 70), int(4, 24)]
  const ctx = await start(name, width, height)
  const count = maybe(0.2) ? int(95, 130) : int(1, 14)
  const content = Array.from({ length: count }, line).join("\n").replaceAll("\t", " ")
  const target = pick(["code", "code", "textarea", "text"])
  const o: Options = { target, content, wrapMode: pick(["none", "word", "char"]), padding: target === "textarea" ? 0 : pick([0, 0, 1]) }
  if (maybe(0.4)) o.lineNumberOffset = pick([3, 99, 1000])
  if (maybe(0.3)) o.minWidth = int(0, 9)
  if (maybe(0.3)) o.paddingRight = int(0, 3)
  if (maybe(0.3)) o.fg = pick(COLORS)
  if (maybe(0.3)) o.bg = pick(COLORS)
  if (maybe(0.1)) o.showLineNumbers = false
  say("lines", o)
  const { target: _, content: __, wrapMode, padding, ...own } = o as any
  const settings = { wrapMode, padding, flexGrow: 1, flexShrink: 1 }
  const child: any =
    target === "code" ? new CodeRenderable(ctx, { ...settings, content, syntaxStyle: SyntaxStyle.create(ctx.nativeScene) })
    : target === "text" ? new TextRenderable(ctx, { ...settings, content })
    : new TextareaRenderable(ctx, { ...settings, scrollMargin: 0, initialValue: content })
  const view: any = new LineNumberRenderable(ctx, own)
  view.add(child)
  if (own.showLineNumbers === false) view.showLineNumbers = false
  ctx.root.add(view)
  // The end of wrapped text and the start of the rest: in between, the two keep the cursor in view differently.
  if (target === "textarea" && wrapMode !== "none") child.gotoBufferEnd()
  await dump()
  for (let step = int(1, 6); step > 0; step--) {
    for (let n = int(1, 4); n > 0; n--) {
      const at = int(0, Math.min(count, 20) - 1)
      const what = pick(["color", "color", "sign", "sign", "hide", "number", "offset", "range", "uncolor", "unsign", "show", "wheel"])
      if (what === "color") {
        const c: Options = { line: at, gutter: maybe(0.7) ? pick(COLORS) : "", content: maybe(0.5) ? pick(COLORS) : "" }
        say(what, c)
        const { gutter, content } = c as any
        if (gutter && !content) view.setLineColor(at, gutter)
        else view.setLineColor(at, { gutter: gutter || undefined, content: content || undefined })
      } else if (what === "sign") {
        const c: any = { line: at, before: pick(["", "!", "⚠", "ab"]), beforeColor: pick(["", ...COLORS]), after: pick(["", " +", " ~", "日"]), afterColor: pick(["", ...COLORS]) }
        say(what, c)
        view.setLineSign(at, { before: c.before || undefined, beforeColor: c.beforeColor || undefined, after: c.after || undefined, afterColor: c.afterColor || undefined })
      } else if (what === "hide") {
        say(what, { line: at })
        view.setHideLineNumbers(new Set([at]))
      } else if (what === "number") {
        const number = pick([7, 420, 12345])
        say(what, { line: at, number })
        view.setLineNumbers(new Map([[at, number]]))
      } else if (what === "offset") {
        const offset = pick([0, 5, 9990])
        say(what, { offset })
        view.lineNumberOffset = offset
      } else if (what === "range") {
        const color = pick(COLORS)
        say(what, { line: at, last: at + 3, color })
        view.highlightLines(at, at + 3, color)
      } else if (what === "uncolor") {
        say(what, { line: at, last: at + 1 })
        view.clearHighlightLines(at, at + 1)
      } else if (what === "unsign") {
        say(what, { line: at })
        view.clearLineSign(at)
      } else if (what === "show") {
        const show = maybe(0.7)
        say(what, { show })
        view.showLineNumbers = show
      } else if (target === "code") {
        const [x, y, direction, times] = [int(0, width - 1), int(0, height - 1), pick(["up", "down", "down", "right"]), int(1, 6)]
        await dump()
        say("wheel", { x, y, direction, times })
        for (let i = 0; i < times; i++) await t.mockMouse.scroll(x, y, direction)
      }
    }
    await dump()
  }
}

// The original cuts a new viewport to the old range, so let that range be wide.
function resize(bar: any, scrollSize: number, viewportSize: number): void {
  bar.scrollSize = 100000
  bar.viewportSize = viewportSize
  bar.scrollSize = scrollSize
}

async function barScene(name: string): Promise<void> {
  const [width, height] = [int(6, 40), int(4, 24)]
  const ctx = await start(name, width, height)
  const vertical = maybe(0.6)
  const o: Options = { vertical, showArrows: maybe(0.6), scrollSize: int(1, 300), viewportSize: int(1, 60) }
  if (maybe(0.3)) o.width = int(1, 4)
  if (maybe(0.3)) o.trackColor = pick(COLORS)
  if (maybe(0.3)) o.thumbColor = pick(["#ff00ff", "blue"])
  if (maybe(0.3)) o.arrowColor = pick(["#ff00ff", "blue"])
  if (maybe(0.3)) o.arrowBackground = pick(["#223344", "#0f0"])
  say("bar", o)
  const arrowOptions: any = {}
  if (o.arrowColor) arrowOptions.foregroundColor = o.arrowColor
  if (o.arrowBackground) arrowOptions.backgroundColor = o.arrowBackground
  const row = new BoxRenderable(ctx, { flexDirection: vertical ? "row" : "column", flexGrow: 1 })
  ctx.root.add(row)
  row.add(new BoxRenderable(ctx, { flexGrow: 1 }))
  const bar: any = new ScrollBarRenderable(ctx, {
    orientation: vertical ? "vertical" : "horizontal",
    showArrows: o.showArrows as boolean,
    ...(vertical && o.width ? { width: o.width as number } : {}),
    trackOptions: { ...(o.trackColor ? { backgroundColor: o.trackColor as string } : {}), ...(o.thumbColor ? { foregroundColor: o.thumbColor as string } : {}) },
    ...(Object.keys(arrowOptions).length ? { arrowOptions } : {}),
  })
  resize(bar, o.scrollSize as number, o.viewportSize as number)
  row.add(bar)
  extra = () => `${bar.scrollPosition} ${bar.visible}`
  await dump()
  let down: { x: number; y: number } | null = null
  for (let step = int(3, 12); step > 0; step--) {
    const what = pick(["press", "press", "key", "key", "by", "position", "size"])
    if (what === "press" || down) {
      const at = vertical ? { x: bar.x + int(0, Math.max(bar.width - 1, 0)), y: int(0, height - 1) } : { x: int(0, width - 1), y: bar.y }
      const kind = down ? pick(["drag", "drag", "release"]) : "press"
      say("mouse", { kind, ...at })
      if (kind === "press") await t.mockMouse.pressDown(at.x, at.y)
      if (kind === "drag") await t.mockMouse.moveTo(at.x, at.y)
      if (kind === "release") await t.mockMouse.release(at.x, at.y)
      down = kind === "release" ? null : at
    } else if (what === "key") {
      const key = pick(["up", "down", "j", "k", "h", "l", "left", "right", "pageup", "pagedown", "home", "end", "x"])
      say("key", { key })
      bar.handleKeyPress({ name: key })
    } else if (what === "by") {
      const [delta, unit] = [pick([1, -3, 0.25, -0.5, 7]), pick(["absolute", "viewport", "content", "step"])]
      say("by", { delta, unit })
      bar.scrollBy(delta, unit)
    } else if (what === "position") {
      const position = int(-5, 200)
      say("position", { position })
      bar.scrollPosition = position
    } else {
      const [scrollSize, viewportSize] = [int(1, 300), int(1, 60)]
      say("size", { scrollSize, viewportSize })
      resize(bar, scrollSize, viewportSize)
    }
    await dump()
  }
}

const SAMPLE = `--- a/calculator.js
+++ b/calculator.js
@@ -1,9 +1,14 @@
 class Calculator {
   add(a, b) {
     return a + b;
   }

-  subtract(a, b) {
-    return a - b;
+  subtract(a, b, c = 0) {
+    return a - b - c;
+  }
+
+  multiply(a, b) {
+    return a * b;
   }
 }
\\ No newline at end of file
`
for (const view of ["unified", "split"])
  for (const wrapMode of ["none", "word"])
    await diffScene(`sample-${view}-${wrapMode}`, { diff: SAMPLE, view, wrapMode }, 60, 20, false)
for (const [name, diff] of Object.entries({
  empty: "", prose: "not a diff at all", counts: "--- a\n+++ b\n@@ -1,3 +1,3 @@\n a\n-b\n+c\n", strange: "@@ -1,2 +1,2 @@\n a\n*b\n+c\n",
  header: "--- a/only\n@@ -1 +1 @@\n-a\n+b\n", ranges: "@@ nothing @@\n+x\n", later: "--- a\n+++ b\n@@ -1 +1 @@\n-a\n+b\n--- c\n+++ d\n@@ -1,9 +1 @@\n-a\n+b\n",
})) {
  await diffScene(name, { diff, view: "split", wrapMode: "none" }, 60, 12, false)
}
for (let i = 0; i < Number(countText ?? 60); i++) {
  await diffScene(`diff-${i}`, { diff: patch(), ...diffOptions(true) }, int(30, 110), int(4, 30), maybe(0.3))
  await linesScene(`lines-${i}`)
  await barScene(`bar-${i}`)
}
writeFileSync(`${out}/diff-script.txt`, script.join("\n") + "\n")
writeFileSync(`${out}/diff-original.txt`, log.join("\n") + "\n")
process.exit(0)

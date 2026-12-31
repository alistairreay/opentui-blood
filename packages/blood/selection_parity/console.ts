// Runs random logs, keys and mouse events through the original's console overlay and writes the script and every screen.
// `main.blood` replays the script. Usage: bun console.ts <folder> <seed> [sessions]  (see README.md)
import { writeFileSync } from "node:fs"
import { BoxRenderable, ConsolePosition, TextRenderable } from "@opentui/core"
import { createTestRenderer } from "@opentui/core/testing"

const [folder, seedText, sessionsText = "60"] = process.argv.slice(2)
let state = Number(seedText) * 2654435761 + 7
const random = () => {
  state = (state + 0x6d2b79f5) | 0
  let t = Math.imul(state ^ (state >>> 15), 1 | state)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const below = (n: number) => Math.floor(random() * n)
const pick = <T>(list: readonly T[]) => list[below(list.length)]
const chance = (p: number) => random() < p
const WORDS = ["started", "GET", "/index.html", "200", "slow", "a", "\t", "\n", "error:", "\x1b[31m", "retrying"]
const WIDE = ["漢字", "👍", "é"]
const escape = (s: string) => s.replaceAll("\\", "\\\\").replaceAll("\n", "\\n").replaceAll("\t", "\\t").replaceAll("\x1b", "\\e")
const hex = (c: any) => {
  const [r, g, b, a] = c.toInts()
  return a === 0 ? "none" : [r, g, b, a].map((v: number) => v.toString(16).padStart(2, "0")).join("")
}
// The original's ManualClock revives a repeating timer that stops itself, which the system's timers do not.
class TestClock {
  time = 0
  next = 1
  timers = new Map<number, { at: number; every: number; run: () => void }>()
  now = () => this.time
  setTimeout = (run: () => void, ms: number) => (this.timers.set(this.next, { at: this.time + ms, every: 0, run }), this.next++)
  setInterval = (run: () => void, ms: number) => (this.timers.set(this.next, { at: this.time + ms, every: ms, run }), this.next++)
  clearTimeout = (id: any) => void this.timers.delete(id)
  clearInterval = (id: any) => void this.timers.delete(id)
  advance(ms: number) {
    const end = this.time + ms
    for (;;) {
      const due = [...this.timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0]
      if (!due) break
      const [id, timer] = due
      this.time = timer.at
      if (timer.every) timer.at += timer.every
      else this.timers.delete(id)
      timer.run()
    }
    this.time = end
  }
}
const real = globalThis.console
const script: string[] = []
const result: string[] = []
const line = (...parts: unknown[]) => script.push(parts.join("|"))

for (let n = 0; n < Number(sessionsText); n++) {
  let [width, height] = [30 + below(50), 10 + below(16)]
  const clock = new TestClock() as any
  const position = pick(["top", "bottom", "left", "right"] as const)
  const size = 20 + below(70)
  // Wide characters only where nothing is copied: the original counts them in UTF-16 units there, not cells.
  const wide = n % 3 === 0
  const copies: string[] = []
  const { renderer, renderOnce, captureSpans, mockMouse, mockInput, resize } = await createTestRenderer({
    width, height, clock, kittyKeyboard: true, consoleMode: "console-overlay",
    consoleOptions: { position: position as ConsolePosition, sizePercent: size, onCopySelection: (text: string) => copies.push(text) },
  })
  const con = renderer.console
  con.clear()
  ;(con as any).formatTimestamp = () => "12:34:56"
  const back = new BoxRenderable(renderer, { border: true, width: "100%", height: "100%", backgroundColor: "#203040" })
  back.add(new TextRenderable(renderer, { content: "behind the console ".repeat(40), fg: "#ffcc00", selectable: false }))
  renderer.root.add(back)
  line("console", width, height, position, size)
  result.push(`## scene ${n}`)
  let held = false
  for (let i = 0; i < 40; i++) {
    const roll = random()
    const { x: bx, y: by, width: bw, height: bh } = con.bounds
    if (i === 0) {
      line("toggle")
      con.toggle()
    } else if (roll < 0.35) {
      const level = pick(["log", "info", "warn", "error", "debug"] as const)
      const text = Array.from({ length: 1 + below(9) }, () => pick(wide ? [...WORDS, ...WIDE] : WORDS)).join(" ")
      line("log", level, escape(text))
      console[level](text)
    } else if (roll < 0.6 && !held) {
      const [key, name] = pick([
        ["ARROW_UP", "up"], ["ARROW_DOWN", "down"], ["ARROW_UP", "shift+up"], ["ARROW_DOWN", "shift+down"], ["p", "ctrl+p"],
        ["o", "ctrl+o"], ["+", "+"], ["-", "-"], ["c", "ctrl+shift+c"], ["ESCAPE", "escape"],
      ] as const)
      if (key === "ESCAPE" && chance(0.6)) continue
      line("key", name)
      mockInput.pressKey(key as any, { ctrl: name.includes("ctrl"), shift: name.includes("shift") })
    } else if (roll < 0.64) {
      line("toggle")
      con.toggle()
    } else if (roll < 0.67 && !held) {
      ;[width, height] = [30 + below(50), 10 + below(16)]
      line("resize", width, height)
      resize(width, height)
    } else if (roll < 0.7) {
      line("scroll", bx, by, "down")
      await mockMouse.scroll(bx, by, "down")
    } else if (roll < 0.74) {
      line("scroll", bx, by, "up")
      await mockMouse.scroll(bx, by, "up")
    } else if (!wide && con.visible) {
      const [x, y] = [bx + below(bw), by + below(bh)]
      if (!held) {
        line("press", x, y, 0)
        await mockMouse.pressDown(x, y)
        held = true
      } else if (chance(0.7)) {
        line("drag", x, y)
        await mockMouse.moveTo(x, y)
        const ms = 25 + below(6) * 50
        line("clock", ms)
        clock.advance(ms)
      } else {
        line("release", x, y)
        await mockMouse.release(x, y)
        held = false
      }
    } else continue
    line("show")
    result.push(`# ${script[script.length - 2]}`)
    await renderOnce()
    await renderOnce()
    result.push(...copies.splice(0).map((text) => `copied ${escape(text)}`))
    result.push(`visible ${con.visible}`)
    for (const row of captureSpans().lines) {
      const cells: string[] = []
      for (const span of row.spans) {
        const [fg, bg] = [hex(span.fg), hex(span.bg)]
        for (const { segment } of new Intl.Segmenter().segment(span.text)) cells.push(segment === " " ? ` |-|${bg}` : `${segment}|${fg}|${bg}`)
      }
      result.push(cells.join("\t"))
    }
  }
  renderer.destroy()
}
globalThis.console = real
writeFileSync(`${folder}/console-script.txt`, script.join("\n") + "\n")
writeFileSync(`${folder}/console-original.txt`, result.join("\n") + "\n")
process.exit(0)

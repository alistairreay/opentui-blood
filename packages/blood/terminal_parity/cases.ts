// What the original OpenTUI makes of `cases.txt`, printed as `main.blood` prints the Blood port's.
import { readFileSync } from "node:fs"
import { EmbeddedTerminalRenderable, KeyEvent } from "@opentui/core"
import { createTestRenderer } from "@opentui/core/testing"

const unescape = (s: string) =>
  s.replaceAll("\\e", "\x1b").replaceAll("\\r", "\r").replaceAll("\\n", "\n").replaceAll("\\t", "\t")
    .replaceAll("\\a", "\x07").replaceAll("\\u0301", "\u0301").replaceAll("\\\\", "\\")
const show = (b: Uint8Array) =>
  [...b].map((c) => (c >= 0x20 && c < 0x7f ? String.fromCharCode(c) : `<${c}>`)).join("")

function keyEvent(spec: string) {
  const parts = spec.split("+")
  const name = parts.pop()!
  const has = (m: string) => parts.includes(m)
  const [ctrl, shift, meta] = [has("ctrl"), has("shift"), has("meta")]
  const superKey = has("super")
  const keypad: Record<string, string> = { decimal: ".", divide: "/", multiply: "*", minus: "-", plus: "+", equal: "=", separator: "," }
  const pad = /^kp[0-9]$/.test(name) ? name[2]! : name.startsWith("kp") ? keypad[name.slice(2)] : undefined
  const typed = pad ? pad : name === "space" ? " " : name.length === 1 ? (shift ? name.toUpperCase() : name) : ""
  const sequence = ctrl || meta || superKey || !typed ? "\x1b" : typed
  return new KeyEvent({ name, ctrl, shift, meta, option: false, sequence, raw: sequence, super: superKey, number: false, eventType: "press", source: "raw" } as any)
}

if (process.argv[2] === "bench") {
  const listing = (lines: number) =>
    Array.from({ length: lines }, (_, n) =>
      `\x1b[1;34mdir-${n}\x1b[0m  \x1b[32mrun-${n}.sh\x1b[0m  plain file ${n}  \x1b[38;5;208morange\x1b[0m\r\n`).join("")
  const { renderer, renderOnce } = await createTestRenderer({ width: 120, height: 40 })
  const t = new EmbeddedTerminalRenderable(renderer, { cols: 120, rows: 40 })
  renderer.root.add(t)
  await renderOnce()
  const chunk = listing(1000)
  const began = performance.now()
  for (let i = 0; i < 200; i++) t.write(chunk)
  const fed = performance.now()
  const screenful = listing(40)
  for (let i = 0; i < 1000; i++) {
    t.write(screenful)
    await renderOnce()
  }
  const drawn = performance.now()
  console.log(`feed ${Math.trunc((chunk.length * 200) / 1e6)} MB: ${Math.round(fed - began)} ms`)
  console.log(`1000 full redraws at 120x40: ${Math.round(drawn - fed)} ms`)
  process.exit(0)
}

for (const line of readFileSync(process.argv[2]!, "utf8").split("\n")) {
  if (!line) continue
  const f = line.split("\t")
  const grid = f[0] === "grid"
  const [cols, rows] = grid ? [Number(f[2]), Number(f[3])] : [20, 5]
  const { renderer, renderOnce, captureSpans } = await createTestRenderer({ width: cols, height: rows })
  let sent: number[] = []
  const t = new EmbeddedTerminalRenderable(renderer, { cols, rows, onData: (d) => sent.push(...d) })
  renderer.root.add(t)
  t.focus()
  await renderOnce()
  sent = []
  t.write(unescape(f[grid ? 4 : 1]!))
  console.log(`## ${line}`)
  if (grid) {
    await renderOnce()
    captureSpans().lines.forEach((l: any, y: number) => {
      let x = 0
      for (const span of l.spans) {
        const rgba = (c: any) => c.toInts().join(",")
        for (const { segment } of new Intl.Segmenter().segment(span.text)) {
          const attrs = span.attributes & 0xff
          const fg = segment === " " && (attrs & (8 | 32 | 128)) === 0 ? "-" : rgba(span.fg)
          console.log(`${x},${y} [${segment}] ${fg} ${rgba(span.bg)} ${attrs}`)
          x += Bun.stringWidth(segment)
        }
      }
    })
    const c = t.screen().cursor
    console.log(`cursor ${c.x} ${c.y} ${c.visible}`)
  } else if (f[0] === "key") console.log(show(t.encodeKey(keyEvent(f[2]!))))
  else if (f[0] === "paste") console.log(show(t.encodePaste(new TextEncoder().encode(unescape(f[2]!)))))
  else if (f[0] === "mouse") {
    const [kind, button, x, y] = f[2]!.split(" ")
    const scroll = kind!.startsWith("scroll") ? { direction: kind!.slice(6), delta: 1 } : undefined
    const type = { press: "down", release: "up", drag: "drag", move: "move" }[kind!] ?? "scroll"
    ;(t as any).forwardMouse(
      { type, button: Number(button), x: Number(x), y: Number(y), modifiers: {}, scroll, isDragging: kind === "drag",
        preventDefault() {}, stopPropagation() {} },
      kind === "press" || scroll ? "press" : kind === "release" ? "release" : "motion",
    )
    console.log(show(new Uint8Array(sent)))
  } else console.log(show(new Uint8Array(sent)))
  renderer.destroy()
}
process.exit(0)

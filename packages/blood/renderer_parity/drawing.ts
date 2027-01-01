// Random drawing on OpenTUI's own buffers. `drawing.blood` draws the same. Usage: bun drawing.ts [cases]
import { BorderCharArrays, OptimizedBuffer, RGBA, ResourceContext } from "@opentui/core"

let state = 1
const roll = (n: number) => {
  state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff
  return (state >>> 8) % n
}
const words = ["hello", "a longer line of text", "日本語 text", "x", "e\u0301clair", "tab le", "👩‍🚀 up"]
const styles = ["single", "double", "rounded", "heavy"] as const
const color = (see: boolean) => {
  const [r, g, b] = [roll(256), roll(256), roll(256)]
  return RGBA.fromInts(r, g, b, see ? [255, 255, 128, 0][roll(4)] : 255)
}
const owner = new ResourceContext({ objectCapacity: 4096, renderCellsMax: 1_000_000 })
const sheet = (w: number, h: number) => OptimizedBuffer.create(w, h, "unicode", { owner })
const hex = (c: RGBA) => (c.a === 0 ? "none" : c.toInts().map((v) => v.toString(16).padStart(2, "0")).join(""))

function draw(b: OptimizedBuffer, depth: number): string {
  const op = roll(depth > 0 ? 11 : 10)
  const x = roll(24) - 4
  const y = roll(10) - 2
  if (op === 0) b.drawTextFit(words[roll(words.length)], x, y, roll(12), color(false), color(true), roll(2) === 1)
  else if (op === 1) {
    const columns = [x]
    const rows = [y]
    for (let i = 0; i < 2; i++) {
      columns.push(columns[i] + 2 + roll(5))
      rows.push(rows[i] + 1 + roll(3))
    }
    const args = { chars: BorderCharArrays[styles[roll(4)]], fg: color(false), bg: color(true), shape: roll(3) }
    grid(b, columns, rows, args)
  } else if (op === 2) {
    const [width, height] = [1 + roll(12), 1 + roll(6)]
    const borderStyle = styles[roll(4)]
    const title = words[roll(4)]
    b.drawBox({ x, y, width, height, border: true, borderStyle, title, borderColor: color(false), backgroundColor: color(true), shouldFill: true })
  } else if (op === 3) b.fillRect(x, y, roll(12), roll(6), color(true))
  else if (op === 4 || op === 5) {
    const [w, h] = [1 + roll(9), 1 + roll(5)]
    const values = Float32Array.from({ length: w * h }, () => roll(20) / 16)
    if (op === 4) b.drawGrayscaleBuffer(x, y, values, w, h, color(false), color(true))
    else b.drawGrayscaleBufferSupersampled(x, y, values, w, h, color(false), color(true))
  } else if (op === 6) {
    const [w, h] = [1 + roll(9), 1 + roll(7)]
    const data = Uint8Array.from({ length: w * h * 4 }, (_, i) => (i % 4 === 3 ? [255, 255, 90, 0][roll(4)] : roll(256)))
    b.drawSuperSampleBuffer(x, y, data, data.length, roll(2) === 1 ? "rgba8unorm" : "bgra8unorm", w * 4)
  } else if (op === 7) {
    const [w, h] = [1 + roll(6), 1 + roll(4)]
    const view = new DataView(new ArrayBuffer(w * h * 48))
    for (let i = 0; i < w * h; i++) {
      for (let k = 0; k < 8; k++) view.setFloat32(i * 48 + k * 4, roll(17) / 16, true)
      view.setUint32(i * 48 + 32, [0, 65, 0x2580, 0x2588, 0x65e5, 10][roll(6)], true)
    }
    b.drawPackedBuffer(new Uint8Array(view.buffer), w * h * 48, x, y, w, h)
  } else if (op === 8) {
    b.pushScissorRect(x, y, roll(16), roll(8))
    for (let i = 0; i < 2; i++) draw(b, 0)
    b.popScissorRect()
  } else if (op === 9) {
    b.pushOpacity(roll(5) / 4)
    for (let i = 0; i < 2; i++) draw(b, 0)
    b.popOpacity()
  } else {
    const other = sheet(1 + roll(12), 1 + roll(5))
    other.clear(color(true))
    for (let i = 0; i < 2; i++) draw(other, 0)
    const blend = roll(2) === 1
    other.setRespectAlpha(blend)
    if (roll(2) === 1) b.drawFrameBuffer(x, y, other)
    else {
      const [sx, sy, sw, sh] = [roll(6), roll(3), 1 + roll(6), 1 + roll(3)]
      b.drawFrameBuffer(x, y, other, sx, sy, sw, sh)
    }
    other.destroy()
  }
  return String(op)
}

// Draws a grid, its columns and rows given by their lines.
function grid(b: OptimizedBuffer, columns: number[], rows: number[], a: { chars: Uint32Array; fg: RGBA; bg: RGBA; shape: number }) {
  const inner = a.shape !== 1
  const outer = a.shape !== 2

  b.drawGrid({ borderChars: a.chars, borderFg: a.fg, borderBg: a.bg, columnOffsets: Int32Array.from(columns), rowOffsets: Int32Array.from(rows), drawInner: inner, drawOuter: outer })
}

for (let n = 1; n <= Number(process.argv[2] ?? 500); n++) {
  state = n * 7919
  const b = sheet(20, 8)
  b.clear(color(true))
  const ops = []
  for (let i = 0; i < 4; i++) ops.push(draw(b, 1))
  for (const [y, line] of b.getSpanLines().entries()) {
    console.log(`${n}/${ops} ${y}: ${line.spans.map((s) => `${s.text.replaceAll("\0", " ")}|${hex(s.fg)}|${hex(s.bg)}|${s.attributes}`).join(" ~ ")}`)
  }
  b.destroy()
}

// Replays the extmark scripts of `extmarks.txt` through the original and prints the state after each step.
// See README.md. `bun extmarks.ts make <seed> <count>` writes such a file.
import { TextareaRenderable } from "@opentui/core"
import { createTestRenderer } from "@opentui/core/testing"
import { readFileSync } from "node:fs"

if (process.argv[2] === "make") {
  let seed = Number(process.argv[3])
  const next = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2147483648) >> 8) % n
  const texts = ["hello @anna and @bob ok", "one two three\\nfour five six\\nseven", "\u4f60\u597d world \u{1f600} x", "ab\\n\\ncd"]
  for (let i = 0; i < Number(process.argv[4]); i++) {
    const text = texts[next(texts.length)]
    const size = [...text.replaceAll("\\n", "\n")].length + 4
    console.log(`text ${text}`)
    for (let k = next(4) + 1; k > 0; k--) {
      const start = next(size)
      console.log(`mark ${start} ${start + next(7)} ${next(3) > 0 ? "virtual" : "plain"} ${next(3)}`)
    }
    for (let k = 0; k < 14; k++) {
      const op = ["left", "right", "right", "left", "up", "down", "backspace", "delete", "type x", "type yz", "undo", "redo", "home", "end", "offset"][next(15)]
      console.log(op === "offset" ? `offset ${next(size)}` : op)
      if (next(9) === 0) {
        const start = next(size)
        console.log(`mark ${start} ${start + next(5)} virtual 0`)
      }
    }
  }
  process.exit(0)
}

const { renderer, renderOnce } = await createTestRenderer({ width: 40, height: 10 })
let area: TextareaRenderable | null = null
for (const line of readFileSync(process.argv[2], "utf8").trimEnd().split("\n")) {
  const [op, ...rest] = line.split(" ")
  if (op === "text") {
    area?.destroy()
    area = new TextareaRenderable(renderer, { width: 12, height: 6, wrapMode: "none", initialValue: rest.join(" ").replaceAll("\\n", "\n") })
    renderer.root.add(area)
    area.focus()
    area.extmarks
    await renderOnce()
  }
  const a = area!
  if (op === "mark") a.extmarks.create({ start: Number(rest[0]), end: Number(rest[1]), virtual: rest[2] === "virtual", priority: Number(rest[3]) })
  if (op === "left") a.moveCursorLeft()
  if (op === "right") a.moveCursorRight()
  if (op === "up") a.moveCursorUp()
  if (op === "down") a.moveCursorDown()
  if (op === "home") a.gotoBufferHome()
  if (op === "end") a.gotoBufferEnd()
  if (op === "backspace") a.deleteCharBackward()
  if (op === "delete") a.deleteChar()
  if (op === "undo") a.undo()
  if (op === "redo") a.redo()
  if (op === "type") a.insertText(rest[0])
  if (op === "offset") a.cursorOffset = Number(rest[0])
  const marks = a.extmarks.getAll().map((m) => `${m.id}:${m.start}-${m.end}${m.virtual ? "v" : ""}`)
  console.log(`${line} | ${JSON.stringify(a.plainText)} @${a.cursorOffset} ${marks.join(" ")}`)
}
process.exit(0)

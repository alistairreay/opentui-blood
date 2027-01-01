// Lays out random texts with the original OpenTUI and writes them with what they look like, for `main.blood` to repeat.
// Usage: bun wrap.ts <folder> <seed> [cases]  (see README.md)
import { writeFileSync } from "node:fs"
import { BoxRenderable, StyledText, TextRenderable, TextareaRenderable, createTextAttributes } from "@opentui/core"
import { createTestRenderer } from "@opentui/core/testing"

const [folder, seedText, casesText = "2000"] = process.argv.slice(2)
let state = Number(seedText) * 2654435761 + 1
const random = () => {
  state = (state + 0x6d2b79f5) | 0
  let t = Math.imul(state ^ (state >>> 15), 1 | state)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const below = (n: number) => Math.floor(random() * n)
const pick = <T>(list: readonly T[]) => list[below(list.length)]

const PARTS = [
  " ", " ", "  ", "   ", "\t", "\n", "a", "bc", "word", "longerword", "漢", "漢字", "日本語のテキスト", "カ", "ー", "・", "한국어", "、", "。", "「", "」",
  "a.b", "(x)", "end.", "x,y", "src/lib.ts", "-", "--", "é", "e\u0301", "👍", "👩‍💻", "’", "“", "”", "\u00a0", "\u200b", "\u3000", "\u00ad", "が", "か\u3099", "!?", "{", "}", "'q'", "_", "9",
]
const escape = (s: string) => s.replaceAll("|", "\\p").replaceAll("\n", "\\n").replaceAll("\t", "\\t")

const script: string[] = []
const result: string[] = []
const { renderer, renderOnce, captureCharFrame, resize } = await createTestRenderer({ width: 20, height: 6 })
for (let n = 0; n < Number(casesText); n++) {
  const width = 1 + below(18)
  const height = 3 + below(6)
  resize(width, height)
  let content = ""
  for (let i = 0, count = 1 + below(12); i < count; i++) content += pick(PARTS)
  const area = random() < 0.3
  const wrapMode = pick(["word", "word", "word", "char", "none"] as const)
  const truncate = !area && random() < 0.3
  let node
  let cut = 0
  if (area) {
    node = new TextareaRenderable(renderer, { initialValue: content, wrapMode, width: "100%", height: "100%" })
  } else {
    // Cut between two clusters, so that no cluster has two styles.
    const clusters = [...new Intl.Segmenter("en", { granularity: "grapheme" }).segment(content)].map((s) => s.segment)
    const head = clusters.slice(0, below(clusters.length + 1)).join("")
    cut = Buffer.byteLength(head)
    const bold = createTextAttributes({ bold: true })
    const chunks = [{ __isChunk: true as const, text: head }, { __isChunk: true as const, text: content.slice(head.length), attributes: bold }]
    node = new TextRenderable(renderer, { content: new StyledText(chunks.filter((c) => c.text)), wrapMode, truncate, width: "100%", height: "100%" })
  }
  renderer.root.add(node)
  await renderOnce()
  script.push([area ? "area" : "text", wrapMode, truncate ? 1 : 0, width, height, escape(content), cut].join("|"))
  result.push(captureCharFrame().replaceAll("\n", "/"))
  renderer.root.remove(node)
  node.destroy()
}
renderer.destroy()
writeFileSync(`${folder}/wrap-script.txt`, script.join("\n") + "\n")
writeFileSync(`${folder}/wrap-original.txt`, result.join("\n") + "\n")

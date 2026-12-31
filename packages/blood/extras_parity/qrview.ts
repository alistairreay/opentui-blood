// Draws QR code renderables in random containers with the original and writes every cell.
// Usage: bun qrview.ts <output folder> [seed], from a folder with @opentui/core and @opentui/qrcode 0.9.19 installed.
import { writeFileSync } from "node:fs"

const from = (name: string): string => import.meta.resolve(name, `file://${process.cwd()}/x`)
const { BoxRenderable, TextRenderable } = await import(from("@opentui/core"))
const { createTestRenderer } = await import(from("@opentui/core/testing"))
const { QRCodeRenderable } = await import(from("@opentui/qrcode"))
const [out, seedText] = process.argv.slice(2)

let seed = Number(seedText ?? 1)
const rand = (): number => {
  seed = (seed * 1103515245 + 12345) % 2147483648
  return seed / 2147483648
}
const int = (low: number, high: number): number => low + Math.floor(rand() * (high - low + 1))
const pick = <T>(list: readonly T[]): T => list[int(0, list.length - 1)]!
const hex = (c: any): string => {
  const [r, g, b, a] = c.toInts()
  return a === 0 ? "none" : [r, g, b, a].map((v: number) => v.toString(16).padStart(2, "0")).join("")
}

const script: string[] = []
const log: string[] = []
for (let i = 0; i < 120; i++) {
  const [width, height] = [int(20, 100), int(8, 50)]
  const boxed = rand() < 0.7
  const [bw, bh] = [int(20, 90), int(5, 45)]
  const border = rand() < 0.3
  const direction = pick(["column", "column", "row"])
  const align = pick(["stretch", "stretch", "center", "flex-start"])
  const before = rand() < 0.3
  const content = pick(["HELLO", "https://opentui.com", "1234567890", "a longer text that takes a larger version"])
  const scale = pick([1, 1, 2, 3])
  const quiet = pick([4, 4, 5])
  const fit = pick(["contain", "contain", "none"])
  const fallback = pick(["-", "too-small", "x"])
  const again = pick(["-", "-", "HI", "another-content-that-is-longer-0123456789"])
  script.push(
    [width, height, +boxed, bw, bh, +border, direction, align, +before, content.replaceAll(" ", "_"), scale, quiet, fit, fallback, again].join(" "),
  )
  const { renderer, renderOnce, captureSpans } = await createTestRenderer({ width, height })
  let parent: any = renderer.root
  if (boxed) {
    parent = new BoxRenderable(renderer, { width: bw, height: bh, border, flexDirection: direction as any, alignItems: align as any })
    renderer.root.add(parent)
  }
  if (before) parent.add(new TextRenderable(renderer, { content: "above" }))
  const code = new QRCodeRenderable(renderer, {
    content,
    scale,
    quietZone: quiet,
    fit: fit as any,
    fallbackContent: fallback === "-" ? "" : fallback,
    foregroundColor: "#112233",
  })
  parent.add(code)
  await renderOnce()
  if (again !== "-") {
    code.content = again
    await renderOnce()
  }
  log.push(`## ${i}`)
  for (const line of captureSpans().lines) {
    const cells: string[] = []
    for (const span of line.spans) {
      for (const ch of span.text) cells.push(ch === " " ? ` |${hex(span.bg)}` : `${ch}|${hex(span.fg)}|${hex(span.bg)}`)
    }
    log.push(cells.join("\t"))
  }
  renderer.destroy()
}
writeFileSync(`${out}/qrview-script.txt`, script.join("\n") + "\n")
writeFileSync(`${out}/qrview-original.txt`, log.join("\n") + "\n")
process.exit(0)

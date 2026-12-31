// Draws Markdown documents with the original, streamed in chunks, and writes every cell of every frame.
// Usage: bun docs.ts <output folder> <corpus.json> [seed] [count], from a folder with @opentui/core 0.9.19 installed.
// The corpus is packages/core/src/renderables/markdown.conformance.json. With a seed, random documents are drawn instead.
import { readFileSync, writeFileSync } from "node:fs"
import { core, dump, random, testing } from "./dump.ts"

const [out, corpusPath, seedText, countText] = process.argv.slice(2)
const corpus = JSON.parse(readFileSync(corpusPath!, "utf8"))

type Case = { name: string; chunks: string[]; streaming: boolean; conceal: boolean; math: boolean; width: number; columns: boolean; links: boolean }
const cases: Case[] = []
if (!seedText) {
  for (const [name, source] of corpus.rows) {
    // The original highlights few languages without its downloads: leave out those only Blood's highlighter knows.
    const chunks = source.map((chunk: string) => chunk.replace(/(`{3}|~{3})(python|rust|sh)\b/g, "$1text"))
    const base = { name, conceal: !name.startsWith("source "), math: name.startsWith("math "), width: 60, columns: false, links: false }
    cases.push({ ...base, chunks, streaming: chunks.length > 1 })
    if (chunks.length === 1) {
      cases.push({ ...base, name: `${name} (shown)`, chunks, streaming: false, conceal: false })
      const points = [...chunks[0]]
      const size = Math.max(1, Math.ceil(points.length / 12))
      const parts: string[] = []
      for (let i = 0; i < points.length; i += size) parts.push(points.slice(i, i + size).join(""))
      cases.push({ ...base, name: `${name} (streamed)`, chunks: parts, streaming: true })
      cases.push({ ...base, name: `${name} (linked)`, chunks: parts, streaming: true, links: true })
    }
  }
} else {
  const { chance, int, pick } = random(Number(seedText))
  const words = ["plain", "text", "a", "longer", "word", "漢字", "🎉", "1.5", "x-y", "(aside)", "end.", "don't"]
  const some = (n: number) => Array.from({ length: int(1, n) }, () => pick(words)).join(" ")
  const inline = (): string =>
    Array.from({ length: int(1, 5) }, () =>
      pick([
        some(4), `**${some(3)}**`, `*${some(2)}*`, `~~${some(2)}~~`, `\`${some(2)}\``, `[${some(2)}](https://example.com/${int(1, 99)})`,
        "https://opentui.com/docs", "a\\*b", "&copy;", "***both***", "![pic](a.png)", "me@example.com", "<b>raw</b>", "snake_case_name", "[ref]",
      ]),
    ).join(" ")
  const block = (depth: number): string => {
    const nest = (text: string, first: string, rest: string) => text.split("\n").map((l, i) => (i ? (l ? rest + l : "") : first + l)).join("\n")
    const kinds = ["para", "para", "para", "lines", "head", "code", "table", "rule", "html", ...(depth < 2 ? ["list", "list", "quote", "tasks", "ordered"] : [])]
    switch (pick(kinds)) {
      case "lines": return Array.from({ length: int(2, 3) }, inline).join(pick(["\n", "  \n"]))
      case "head": return chance(0.8) ? `${"#".repeat(int(1, 6))} ${inline()}` : `${some(3)}\n===`
      case "code": return `\`\`\`\n${some(6)}\n\n  ${some(12)}\n\`\`\``
      case "table": {
        const columns = int(1, 4)
        const row = () => `| ${Array.from({ length: columns }, () => (chance(0.1) ? "" : inline())).join(" | ")} |`
        return [row(), `|${Array.from({ length: columns }, () => pick(["---", ":--", "--:", ":-:"])).join("|")}|`, ...Array.from({ length: int(0, 3) }, row)].join("\n")
      }
      case "rule": return "---"
      case "html": return `<div>\n${some(3)}\n</div>`
      case "list": return Array.from({ length: int(1, 4) }, () => nest(blocks(depth + 1, 2), "- ", "  ")).join(pick(["\n", "\n", "\n\n"]))
      case "tasks": return Array.from({ length: int(1, 3) }, () => `- [${pick([" ", "x"])}] ${inline()}`).join("\n")
      case "ordered": {
        const start = pick([1, 1, 8, 98])
        return Array.from({ length: int(1, 4) }, (_, i) => nest(inline(), `${start + i}. `, "    ")).join("\n")
      }
      case "quote": return nest(blocks(depth + 1, 2), "> ", "> ").replaceAll("\n\n", "\n>\n")
      default: return inline()
    }
  }
  const blocks = (depth: number, most: number): string => Array.from({ length: int(1, most) }, () => block(depth)).join("\n\n")
  for (let i = 0; i < Number(countText ?? 200); i++) {
    const text = blocks(0, 5) + pick(["", "\n"]) + (chance(0.3) ? "\n\n[ref]: https://example.com/ref\n" : "")
    const streaming = chance(0.6)
    const chunks: string[] = []
    const points = [...text]
    if (streaming) for (let at = 0; at < points.length; ) { const n = int(1, 40); chunks.push(points.slice(at, at + n).join("")); at += n }
    else chunks.push(text)
    cases.push({ name: `random ${i}`, chunks, streaming, conceal: chance(0.8), math: false, width: int(20, 100), columns: chance(0.3), links: chance(0.5) })
  }
}

const { theme } = corpus
const log: string[] = []
for (const c of cases) {
  const { renderer, renderOnce, captureSpans } = await testing.createTestRenderer({ width: c.width, height: 60 })
  testing.setRendererCapabilities(renderer, { hyperlinks: c.links })
  const syntaxStyle = core.SyntaxStyle.fromStyles(theme.scopes, renderer.nativeScene)
  const md = new core.MarkdownRenderable(renderer, {
    syntaxStyle, fg: theme.text, conceal: c.conceal, streaming: c.streaming, extensions: c.math ? ["math"] : [],
    tableOptions: c.columns ? { style: "columns" } : { widthMode: "content" },
  })
  renderer.root.add(md)
  // A frame, once the code in it is highlighted: the original leaves it out until then.
  const frame = async () => {
    await renderOnce()
    for (const { renderable } of md.blocks) if (renderable instanceof core.CodeRenderable) await renderable.highlightingDone
    await renderOnce()
    return dump(captureSpans())
  }
  for (const [i, chunk] of c.chunks.entries()) {
    md.content += chunk
    if (i === c.chunks.length - 1 && c.streaming) {
      log.push(`## ${c.name} @${i}`, await frame())
      md.streaming = false
    }
    log.push(`## ${c.name} ${i === c.chunks.length - 1 ? "end" : `@${i}`}`, await frame())
  }
  renderer.destroy()
}
writeFileSync(`${out}/docs-script.json`, JSON.stringify({ scopes: Object.entries(theme.scopes).map(([name, s]: any) => ({
  name, fg: s.fg ?? "", bg: s.bg ?? "", attributes: (s.bold ? 1 : 0) | (s.italic ? 4 : 0) | (s.underline ? 8 : 0) | (s.strikethrough ? 128 : 0),
})), text: theme.text, cases }))
writeFileSync(`${out}/docs-original.txt`, log.join("\n") + "\n")
process.exit(0)

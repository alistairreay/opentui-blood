// Highlights pieces of source files with the original and writes its styled chunks, its links and every cell its
// CodeRenderable draws, with a script of the same highlights for the port.
// Usage: bun styled.ts <output folder> <seed> <count> <file>..., from a folder with @opentui/core 0.9.19 installed.
import { readFileSync, writeFileSync } from "node:fs"
import { core, dump, random, testing } from "../markdown_parity/dump.ts"

const [out, seed, count, ...files] = process.argv.slice(2)
const { chance, int, pick } = random(Number(seed))
const scopes: Record<string, any> = {
  default: { fg: "#e6edf3" }, keyword: { fg: "#ff7b72", bold: true }, string: { fg: "#a5d6ff" }, comment: { fg: "#8b949e", italic: true },
  "comment.documentation": { italic: false }, number: { fg: "#79c0ff" }, function: { fg: "#d2a8ff" }, "function.method": { underline: true },
  type: { fg: "#ffa657" }, operator: { fg: "#ff7b72" }, variable: { fg: "#e6edf3" }, "variable.member": { fg: "#79c0ff" }, punctuation: { fg: "#c9d1d9" },
  "markup.heading": { fg: "#58a6ff", bold: true }, "markup.heading.1": { fg: "#00ff88", underline: true }, "markup.strong": { bold: true },
  "markup.italic": { italic: true }, "markup.raw": { fg: "#a5d6ff", bg: "#161b22" }, "markup.raw.block": { bg: "#202020" }, "markup.link.label": { fg: "#a5d6ff", underline: true },
  "markup.link.url": { fg: "#58a6ff" }, "markup.list": { fg: "#ff7b72" }, conceal: { fg: "#6e7681" }, "markup.quote": { dim: true },
}
const bits = (s: any) => core.createTextAttributes(s)
const names = ["bold", "italic", "underline", "dim", "strikethrough"]
const without = (s: any) => core.createTextAttributes(Object.fromEntries(names.map((n) => [n, s[n] === false])))

const client = new core.TreeSitterClient({ dataPath: `${out}/data` })
await client.initialize()
const color = (c: any) => (c ? Buffer.from(c.toInts()).toString("hex") : "none")
const shown = (chunks: any[]) => chunks.map((c) => `${JSON.stringify(c.text)} ${color(c.fg)} ${color(c.bg)} ${c.attributes ?? 0} ${c.link?.url ?? ""}`).join("\n")

const cases: any[] = []
const log: string[] = []
const sources = files.map((path) => ({ path, lines: readFileSync(path, "utf8").split("\n") }))
for (let i = 0; i < Number(count); i++) {
  const { path, lines } = pick(sources)
  const from = int(0, Math.max(0, lines.length - 2))
  const content = lines.slice(from, from + int(1, 40)).join("\n")
  const filetype = core.pathToFiletype(path)!
  if (!content) continue
  const { highlights = [] } = await client.highlightOnce(content, filetype)
  const at = (n: number) => Buffer.byteLength(content.slice(0, n))
  const c = {
    name: `${i} ${filetype} line ${from}`, content, filetype, conceal: chance(0.7), base: chance(0.2) ? "markup.raw" : "", links: chance(0.5), width: int(10, 90),
    wrap: pick(["None", "Char", "Word"]), gutter: chance(0.5),
    highlights: highlights.map(([start, end, group, meta]: any) => ({
      start: at(start), end: end > content.length ? at(content.length) + (end - content.length) : at(end), group, conceal: meta?.conceal ?? "", conceals: meta?.conceal !== undefined, lines: meta?.concealLines !== undefined,
      lang: meta?.injectionLang ?? "", injection: !!meta?.isInjection, contains: !!meta?.containsInjection,
    })),
  }
  cases.push(c)
  const { renderer, renderOnce, captureSpans } = await testing.createTestRenderer({ width: c.width, height: 24 })
  const syntaxStyle = core.SyntaxStyle.fromStyles(scopes, renderer.nativeScene)
  const ranges: any[] = []
  const styled = core.treeSitterToTextChunks(content, highlights, syntaxStyle, { enabled: c.conceal, baseHighlight: c.base || undefined, ranges })
  log.push(`## ${c.name} chunks`, shown(styled))
  log.push(`## ${c.name} links`, shown(core.detectLinks(styled.map((x: any) => ({ ...x })), { content, highlights, sourceRanges: ranges, syntaxStyle })))
  log.push(`## ${c.name} found links`, shown(core.detectLinks([{ __isChunk: true, text: content }], { content, highlights })))
  const code = new core.CodeRenderable(renderer, {
    content, filetype, syntaxStyle, treeSitterClient: client, conceal: c.conceal, baseHighlight: c.base || undefined, fg: "#cccccc", bg: "#101010",
    wrapMode: c.wrap.toLowerCase(), width: "100%", ...(c.links ? { onChunks: core.detectLinks } : {}),
  })
  if (c.gutter) renderer.root.add(new core.LineNumberRenderable(renderer, { target: code, width: "100%" }))
  else renderer.root.add(code)
  await renderOnce()
  await code.highlightingDone
  await renderOnce()
  log.push(`## ${c.name} frame`, dump(captureSpans()))
  renderer.destroy()
}
writeFileSync(`${out}/styled-script.json`, JSON.stringify({
  scopes: Object.entries(scopes).map(([name, s]) => ({ name, fg: s.fg ?? "", bg: s.bg ?? "", attributes: bits(s), without: without(s) })), cases,
}))
writeFileSync(`${out}/styled-original.txt`, log.join("\n") + "\n")
await client.destroy()
process.exit(0)

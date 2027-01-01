// Highlights pieces of Blood source with the original's Tree-sitter client and a WebAssembly build of the Blood grammar,
// once and through edits, and writes what it answered with a script for the port.
// Usage: bun grammar.ts <output folder> <seed> <count> <tree-sitter-blood.wasm> <highlights.scm> <file.blood>..., from a
// folder with @opentui/core 0.9.19 installed. Non-ASCII text is left out: the original counts UTF-16 units, the port bytes.
import { readFileSync, writeFileSync } from "node:fs"
import { core, random } from "../markdown_parity/dump.ts"

const [out, seed, count, wasm, highlightsPath, ...files] = process.argv.slice(2)
const { chance, int, pick } = random(Number(seed))
const outer = `${readFileSync(highlightsPath!, "utf8")}
((identifier) @constant (#match? @constant "^[A-Z][A-Z\\\\d_]+$"))
((identifier) @odd (#any-of? @odd "ui" "self" "node"))
((identifier) @even (#not-eq? @even "ui") (#lua-match? @even "^_?[a-c]+[%d_]*$"))
((path_segment (identifier) @twice) (#not-match? @twice "e"))
((line_comment) @conceal (#set! conceal "~"))
((visibility) @conceal (#set! conceal "") (#set! conceal_lines ""))
((member_expr (identifier) @first) (#any-not-match? @first "^[a-m]"))
`
const injections = `(string) @injection.content
(doc_comment) @injection.content
`
const inner = `(identifier) @inner.name
((number) @inner.number (#set! conceal "#"))
(string) @inner.string
`
writeFileSync(`${out}/outer.scm`, outer)
writeFileSync(`${out}/injections.scm`, injections)
writeFileSync(`${out}/inner.scm`, inner)
const client = new core.TreeSitterClient({ dataPath: `${out}/data` })
await client.initialize()
client.addFiletypeParser({
  filetype: "outer", aliases: ["alias"], wasm: wasm!, queries: { highlights: [`${out}/outer.scm`], injections: [`${out}/injections.scm`] },
  injectionMapping: { nodeTypes: { string: "inner", doc_comment: "inner" } },
})
client.addFiletypeParser({ filetype: "inner", wasm: wasm!, queries: { highlights: [`${out}/inner.scm`] } })

const log: string[] = []
client.on("highlights:response", (id: number, version: number, lines: any[]) => {
  log.push(`@${id} v${version}`)
  for (const l of lines) {
    const list = (all: any[]) => all.map((h) => `${h.group}[${h.startCol}..${h.endCol}]`).join(" ")
    log.push(`${l.line}: ${list(l.highlights)} - ${list(l.droppedHighlights)}`)
  }
})
client.on("error", (e: string) => log.push(`error ${e}`))

const place = (text: string, at: number) => {
  const before = text.slice(0, at)
  return { row: before.split("\n").length - 1, column: at - (before.lastIndexOf("\n") + 1) }
}
const sources = files.map((path) => readFileSync(path, "utf8").replace(/[^\x00-\x7f]/g, "").split("\n"))
const bits = ["x", "\n", "\"", "(", ")", "{", " let a = 1\n", "// c\n", "\"s ${b} 2\"", "}", "fn f() {}\n", " "]
const cases: any[] = []
for (let i = 0; i < Number(count); i++) {
  const lines = pick(sources)
  const from = int(0, Math.max(0, lines.length - 2))
  let content = lines.slice(from, from + int(1, 60)).join("\n")
  const c = { content, parts: [] as number[], edits: [] as any[] }
  cases.push(c)
  const { highlights = [], error } = await client.highlightOnce(content, pick(["outer", "alias"]))
  const list = (highlights: any) => {
    for (const [start, end, group, m] of highlights) {
      log.push(`${start}..${end} ${group} ${m?.isInjection ? m.injectionLang : "-"} ${!!m?.containsInjection} ${m?.conceal !== undefined ? `<${m.conceal}>` : "-"} ${m?.concealLines !== undefined}`)
    }
  }
  log.push(`## ${i} ${error ?? ""}`)
  list(highlights)
  for (let at = 0, n = 0; at < content.length; n++) {
    const part = content.slice(at, at + int(1, Math.ceil(content.length / 3)))
    at += part.length
    c.parts.push(at)
    log.push(`## ${i} grown to ${at}`)
    list((await client.highlightAppend(i, at - part.length, part, "outer")).highlights)
  }
  await client.removeCopy(i)
  log.push(`## ${i} buffer`)
  await client.createBuffer(i, content, "outer")
  await client.getPerformance()
  for (let v = 2; v < 2 + int(1, 4); v++) {
    const at = int(0, content.length)
    const gone = chance(0.5) ? int(0, Math.min(8, content.length - at)) : 0
    const added = chance(0.8) ? pick(bits) : ""
    const next = content.slice(0, at) + added + content.slice(at + gone)
    const edit = {
      startIndex: at, oldEndIndex: at + gone, newEndIndex: at + added.length, startPosition: place(content, at), oldEndPosition: place(content, at + gone),
      newEndPosition: place(next, at + added.length),
    }
    content = next
    log.push(`## ${i} edit ${v}`)
    c.edits.push({ content, edit: [edit.startIndex, edit.oldEndIndex, edit.newEndIndex, ...[edit.startPosition, edit.oldEndPosition, edit.newEndPosition].flatMap((p) => [p.row, p.column])] })
    await client.updateBuffer(i, [edit], content, v)
    await client.getPerformance()
  }
  await client.removeBuffer(i)
}
writeFileSync(`${out}/grammar-script.json`, JSON.stringify({ outer, injections, inner, cases }))
writeFileSync(`${out}/grammar-original.txt`, log.join("\n") + "\n")
await client.destroy()
process.exit(0)

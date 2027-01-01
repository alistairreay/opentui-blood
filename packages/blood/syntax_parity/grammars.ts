// Highlights pieces of source files with the original and the grammars it ships, and writes what it answered with
// the same pieces for the port, which reads them with the libraries `tree_sitter/get_grammars.sh` builds.
// Usage: bun grammars.ts <output folder> <seed> <count> <file>..., from a folder with @opentui/core 0.9.19 installed.
// Non-ASCII text is left out: the original counts UTF-16 units, the port bytes.
import { readFileSync, writeFileSync } from "node:fs"
import { core, random } from "../markdown_parity/dump.ts"

const [out, seed, count, ...files] = process.argv.slice(2)
const { int, pick } = random(Number(seed))
const client = new core.TreeSitterClient({ dataPath: `${out}/data` })
await client.initialize()

const sources = files.map((path) => ({ path, lines: readFileSync(path, "utf8").replace(/[^\x00-\x7f]/g, "").split("\n") }))
const cases: { filetype: string; content: string }[] = []
const log: string[] = []
while (cases.length < Number(count)) {
  const { path, lines } = pick(sources)
  const from = int(0, Math.max(0, lines.length - 2))
  const content = lines.slice(from, from + int(1, 60)).join("\n")
  const filetype = core.pathToFiletype(path)
  if (!content || !filetype) continue
  const { highlights = [], error } = await client.highlightOnce(content, filetype)
  log.push(`## ${cases.length} ${filetype} ${error ?? ""}`)
  for (const [start, end, group, m] of highlights as any[]) {
    log.push(`${start}..${end} ${group} ${m?.isInjection ? m.injectionLang : "-"} ${!!m?.containsInjection} ${m?.conceal !== undefined ? `<${m.conceal}>` : "-"} ${m?.concealLines !== undefined}`)
  }
  cases.push({ filetype, content })
}
writeFileSync(`${out}/grammars-script.json`, JSON.stringify({ cases }))
writeFileSync(`${out}/grammars-original.txt`, log.join("\n") + "\n")
await client.destroy()

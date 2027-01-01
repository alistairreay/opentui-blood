// Streams and changes documents with inline hooks, filters, click targets and block renderers in the original, and writes
// every cell and every cell's target after each step. Usage: bun ops.ts <output folder> <seed> [count]
import { writeFileSync } from "node:fs"
import { core, dump, random, testing } from "./dump.ts"

const [out, seedText, countText = "60"] = process.argv.slice(2)
const { chance, int, pick } = random(Number(seedText))
const pieces = [
  "see ", "ses_a ", "ses_b\n", "word ", "\n\n", "\n\n", "# ", "> ", "- ", "1. ", "- [x] ", "*x* ", "`ses_a` ", "`run x` ", "~~y~~ ", "[l](https://e.x) ", "\n",
  "| ses_a | | |\n", "|--|--|--|\n", "| x ses_b |\n", "```\n", "z = 1\n", "```foo\n", "  ", "$x^2$ ", "$$\ny\n$$\n", "漢字 ",
]
const styles = [
  { default: { fg: "#ffffff" }, "markup.link.url": { fg: "#0000ff" } },
  {
    default: { fg: "#ccccaa" }, conceal: { fg: "#555555" }, "markup.raw": { fg: "#ff8800", bold: true }, "markup.italic": { italic: true, fg: "#88ff88" },
    "markup.heading": { bold: true, fg: "#0099ff" }, "markup.quote": { italic: true }, "markup.list": { fg: "#ff00ff" }, "markup.link.url": { fg: "#ffff00" },
  },
]
let title = 0
let crashes = 0
// IDs show as titles, in the colour of URLs; math in angle brackets.
const hook = (spans: any[], context: any) =>
  spans.flatMap((span: any) => {
    // Without conceal the original's `math` keeps the delimiters, against what its comment says.
    if (span.math !== undefined) return [{ ...span, text: `<${span.math.replace(/^\$(.*)\$$/s, "$1")}>` }]
    if (span.link || (span.code && !/^ses_\w+$/.test(span.text))) return [span]
    const fg = context.syntaxStyle.getStyle("markup.link.url")?.fg
    return span.text.split(/(ses_[ab])/).filter(Boolean).map((text: string) =>
      /^ses_[ab]$/.test(text)
        ? { ...span, text: context.conceal ? `@${title}${text[4]}${context.tableCell ? "漢" : ""}` : `${text}${context.source.trimEnd().length % 10}`, target: text, fg: fg ?? span.fg }
        : { ...span, text })
  })
const log: string[] = []
const script: any[] = []
for (let n = 0; n < Number(countText); n++) {
  const width = int(18, 60)
  const { renderer, renderOnce, captureSpans } = await testing.createTestRenderer({ width, height: 50 })
  testing.setRendererCapabilities(renderer, { hyperlinks: true })
  const made = styles.map((s) => core.SyntaxStyle.fromStyles(
    Object.fromEntries(Object.entries(s).map(([k, v]: any) => [k, { ...v, fg: core.parseColor(v.fg ?? "#ffffff"), ...(v.fg ? {} : { fg: undefined }) }])), renderer.nativeScene))
  const text = (content: string) => new core.TextRenderable(renderer, { content, flexShrink: 0 })
  // What a host sets: nothing; a wrapper around each default; its own code blocks; its own lists, tables and headings;
  // and its own blocks of one language.
  const renderers = [
    undefined,
    (block: any, context: any) => {
      const box = new core.BoxRenderable(renderer, { paddingLeft: 1, flexShrink: 0, backgroundColor: block.kind === "code" ? "#202020" : undefined })
      box.add(context.defaultRender())
      return box
    },
    (block: any) => (block.kind === "code" ? text(`${block.lang}:${block.closed}:${block.text}`) : null),
    (block: any) =>
      block.kind === "list" ? text(`list ${block.ordered} ${block.children.length} ${block.children.map((c: any) => c.checked ?? "-")}`)
      : block.kind === "table" ? text(block.children.map((r: any) => r.children.map((c: any) => c.text).join("/")).join("\n"))
      : block.kind === "heading" ? text(`h${block.level} ${block.text}`) : undefined,
    core.createMarkdownCodeBlockRenderer({ foo: (block: any) => text(`foo ${block.raw.trimEnd().length}`) }),
  ]
  const start = { renderer: int(0, 4), hook: chance(0.8), filter: pick([0, 0, 1, 2]), conceal: chance(0.8), style: int(0, 1) }
  const filters = [undefined, ["ses_a"], []]
  title = 0
  const md = new core.MarkdownRenderable(renderer, {
    syntaxStyle: made[start.style], fg: "#eeeeee", conceal: start.conceal, streaming: true, extensions: ["math"], tableOptions: { widthMode: "content" },
    renderBlock: renderers[start.renderer], inlineHook: start.hook ? hook : undefined, inlineHookFilter: filters[start.filter],
  })
  renderer.root.add(md)
  const ops: [string, string][] = []
  log.push(`## ${n} start ${JSON.stringify(start)}`)
  for (let i = 0; i < 40; i++) {
    // After a new title reached some blocks, all get it: later steps may run the hook on any.
    const all = ops.at(-1)?.[0] === "rename" && ops.at(-1)![1] !== ""
    const roll = all ? 82 : int(0, 99)
    let op: [string, string] = ["", ""]
    try {
      if (roll < 75) {
        op = ["append", pick(pieces)]
        md.content += op[1]
      } else if (roll < 78) {
        op = ["set", Array.from({ length: int(1, 6) }, () => pick(pieces)).join("")]
        md.content = op[1]
      } else if (roll < 82) {
        op = ["streaming", md.streaming ? "0" : "1"]
        md.streaming = !md.streaming
      } else if (roll < 86) {
        title++
        op = ["rename", all ? "" : pick(["", "ses_a", "ses_b"])]
        md.rerunInlineHook((source: string) => source.includes(op[1]))
      } else if (roll < 89) {
        op = ["conceal", md.conceal ? "0" : "1"]
        md.conceal = !md.conceal
      } else if (roll < 92) {
        const k = int(0, 2)
        op = ["filter", `${k}`]
        md.inlineHookFilter = filters[k]
      } else if (roll < 95) {
        const k = int(0, 1)
        op = ["style", `${k}`]
        md.syntaxStyle = made[k]
      } else {
        const k = int(0, 4)
        op = ["renderer", `${k}`]
        md.renderBlock = renderers[k]
      }
    } catch (error) {
      // The original fails on some of these: a text it tries to write after a renderer's result replaced it.
      crashes++
      break
    }
    ops.push(op)
    const codes = (node: any): any[] => [...(node instanceof core.CodeRenderable ? [node] : []), ...node.getChildren().flatMap(codes)]
    await renderOnce()
    for (const code of codes(md)) await code.highlightingDone
    await renderOnce()
    const targets: string[] = []
    for (let y = 0; y < 50; y++) for (let x = 0; x < width; x++) {
      const t = md.targetAt(x, y)
      if (t) targets.push(`${x},${y}:${t}`)
    }
    log.push(`## ${n}.${i} ${op[0]} ${JSON.stringify(op[1])}`, dump(captureSpans()), `targets ${targets.join(" ")}`)
  }
  script.push({ width, renderer: start.renderer, hook: start.hook, filter: start.filter, conceal: start.conceal, style: start.style, ops: ops.map(([op, text]) => ({ op, text })) })
  renderer.destroy()
}
const flat = (s: any) => Object.entries(s).map(([name, v]: any) => ({ name, fg: v.fg ?? "", bg: "", attributes: (v.bold ? 1 : 0) | (v.italic ? 4 : 0) }))
writeFileSync(`${out}/ops-script.json`, JSON.stringify({ styles: styles.map(flat), cases: script }))
writeFileSync(`${out}/ops-original.txt`, log.join("\n") + "\n")
console.error(`${crashes} sessions cut short by an error in the original`)
process.exit(0)

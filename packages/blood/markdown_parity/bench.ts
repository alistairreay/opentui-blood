// Times the original on the work `bench.blood` times. Usage: bun bench.ts, from a folder with @opentui/core 0.9.19 installed.
import { core, testing } from "./dump.ts"

const section = (i: number) =>
  `## Section ${i}\n\nSome **bold** and *italic* text with \`code\`, a [link](https://example.com/${i}) and ~~struck~~ words that go on for a while to wrap.\n\n` +
  `- first item\n- second item with **bold**\n  - nested\n\n> A quote.\n\n| Name | Value | Note |\n|---|--:|---|\n| a${i} | ${i} | some longer note about it |\n| b | 22 | short |\n\n` +
  `\`\`\`\nlet x = ${i}\nlet y = x\n\`\`\`\n\n`
const text = Array.from({ length: 20 }, (_, i) => section(i)).join("")
const cells = Array.from({ length: 50 }, (_, r) => Array.from({ length: 5 }, (_, c) => [{ __isChunk: true as const, text: `row ${r} column ${c} with some words` }]))

const median = (list: number[]) => list.sort((a, b) => a - b)[Math.floor(list.length / 2)]!
const print = (name: string, times: number[]) => console.log(`${name}: ${(median(times) / 1000).toFixed(0)} us`)
const setup = async (options: object) => {
  const t = await testing.createTestRenderer({ width: 100, height: 60 })
  const syntaxStyle = core.SyntaxStyle.fromStyles({ "markup.strong": { bold: true }, "markup.raw": { fg: "#f0c674" }, conceal: { fg: "#808080" } }, t.renderer.nativeScene)
  const md = new core.MarkdownRenderable(t.renderer, { syntaxStyle, ...options })
  t.renderer.root.add(md)
  return { ...t, md }
}

{
  const times: number[] = []
  for (let i = 0; i < 60; i++) {
    const { md, renderer, renderOnce } = await setup({})
    const start = Bun.nanoseconds()
    md.content = text
    await renderOnce()
    times.push(Bun.nanoseconds() - start)
    renderer.destroy()
  }
  print("markdown: parse and draw 20 sections", times.slice(10))
}
{
  const { md, renderOnce } = await setup({ streaming: true })
  const times: number[] = []
  for (let at = 0; at < text.length; at += 8) {
    const start = Bun.nanoseconds()
    md.content += text.slice(at, at + 8)
    await renderOnce()
    times.push(Bun.nanoseconds() - start)
  }
  print("markdown: append 8 characters and draw", times)
}
{
  const { md, renderOnce } = await setup({ streaming: true })
  const times: number[] = []
  md.content = "```\n"
  for (let i = 0; i < 1000; i++) {
    const start = Bun.nanoseconds()
    md.content += `let value_${i} = ${i}\n`
    await renderOnce()
    if (i >= 900) times.push(Bun.nanoseconds() - start)
  }
  print("markdown: append line 900 to 1000 of one fence and draw", times)
}
{
  const { renderer, renderOnce } = await testing.createTestRenderer({ width: 100, height: 60 })
  const times: number[] = []
  let table: any
  for (let i = 0; i < 60; i++) {
    table?.destroy()
    const start = Bun.nanoseconds()
    table = new core.TextTableRenderable(renderer, { content: cells })
    renderer.root.add(table)
    await renderOnce()
    times.push(Bun.nanoseconds() - start)
  }
  print("table: make and draw 50 rows of 5", times.slice(10))
  const changes: number[] = []
  for (let i = 0; i < 200; i++) {
    const next = cells.map((row) => [...row])
    next[3]![2] = [{ __isChunk: true, text: `changed ${i}` }]
    const start = Bun.nanoseconds()
    table.content = next
    await renderOnce()
    changes.push(Bun.nanoseconds() - start)
  }
  print("table: change one cell and draw", changes)
}
process.exit(0)

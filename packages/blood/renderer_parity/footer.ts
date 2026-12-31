// The original's side of the split-footer comparison. See footer.blood and README.md.
import { BoxRenderable, TextRenderable, createCliRenderer, TextAttributes } from "@opentui/core"

const renderer = await createCliRenderer({ screenMode: "split-footer", footerHeight: 4, exitOnCtrlC: true })
const panel = new BoxRenderable(renderer, { border: true, title: "Footer", flexGrow: 1 })
const status = new TextRenderable(renderer, { content: "ready", fg: "#e0af68" })
renderer.root.add(panel)
panel.add(status)

let n = 0
const say = (text: string) => process.stdout.write(text)

renderer.keyInput.on("keypress", (key) => {
  n += 1
  const name = key.name
  status.content = `key ${name} number ${n}`
  if (name === "p") say(`line ${n}\n`)
  if (name === "o") say(`open ${n} `)
  if (name === "w") say("0123456789".repeat(9) + "\n")
  if (name === "e") say("0123456789012345678901234567890123456789")
  if (name === "l") for (let i = 0; i < 10; i++) say(`row ${i} of ${n}\n`)
  if (name === "t") say("10%\r20%\n\ta\tb\n")
  if (name === "c") say("\x1b[31mred\x1b[0m \u4f60\u597d \u{1f600}\n\n")
  if (name === "b") {
    renderer.writeToScrollback((ctx) => {
      const root = new BoxRenderable(ctx.renderContext, { border: true, borderColor: "#7aa2f7", title: `Job ${n}`, width: 20, height: 3, position: "absolute" })
      root.add(new TextRenderable(ctx.renderContext, { content: "done", fg: "#9ece6a", attributes: TextAttributes.BOLD }))
      return { root, width: ctx.width, height: 3 }
    })
  }
  if (name === "s") {
    const s = renderer.createScrollbackSurface({ startOnNewLine: false })
    const text = new TextRenderable(s.renderContext, { content: "part one\npart two", bg: "#303050" })
    s.root.add(text)
    s.render()
    s.commitRows(0, 1)
    text.content = "part one\npart 2\npart three"
    s.render()
    s.commitRows(1, 3, { trailingNewline: false })
    s.destroy()
  }
  if (name === "=") renderer.footerHeight += 2
  if (name === "-") renderer.footerHeight = Math.max(renderer.footerHeight - 2, 1)
  if (name === "r") renderer.resetSplitFooterForReplay({ clearSavedLines: true })
  if (name === "q") renderer.destroy()
})

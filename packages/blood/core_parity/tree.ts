// Lays out random screens of boxes and texts with OpenTUI, changes them, and writes the places for `tree.blood` to repeat.
// Usage: bun tree.ts <folder> <seed> [cases]  (see README.md)
import { writeFileSync } from "node:fs"
import { BoxRenderable, TextRenderable } from "@opentui/core"
import { createTestRenderer } from "@opentui/core/testing"

const [folder, seedText, casesText = "500"] = process.argv.slice(2)
let state = Number(seedText) * 2654435761 + 1
const random = () => {
  state = (state + 0x6d2b79f5) | 0
  let t = Math.imul(state ^ (state >>> 15), 1 | state)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const below = (n: number) => Math.floor(random() * n)
const chance = (p: number) => random() < p
const pick = <T>(list: readonly T[]) => list[below(list.length)]

const size = (max: number) => (chance(0.25) ? `${below(11) * 10}%` : below(max) + 1)
const side = () => (chance(0.15) ? `${below(5) * 5}%` : below(4))
const aligns = ["stretch", "flex-start", "center", "flex-end", "baseline"]
const options: [string, number, () => any][] = [
  ["width", 0.3, () => size(40)],
  ["height", 0.3, () => size(20)],
  ["minWidth", 0.08, () => size(20)],
  ["minHeight", 0.08, () => size(10)],
  ["maxWidth", 0.08, () => size(40)],
  ["maxHeight", 0.08, () => size(20)],
  ["flexGrow", 0.25, () => below(3)],
  ["flexBasis", 0.08, () => size(20)],
  ["flexDirection", 0.35, () => pick(["row", "column", "row-reverse", "column-reverse"])],
  ["flexWrap", 0.12, () => pick(["no-wrap", "wrap", "wrap-reverse"])],
  ["justifyContent", 0.2, () => pick(["flex-start", "center", "flex-end", "space-between", "space-evenly"])],
  ["alignItems", 0.2, () => pick(aligns)],
  ["alignSelf", 0.1, () => pick(["auto", ...aligns])],
  ["alignContent", 0.12, () => pick(["flex-start", "center", "flex-end", "stretch", "space-between", "space-evenly"])],
  // The original's renderables do not take `static`.
  ["position", 0.1, () => pick(["relative", "absolute"])],
  ["left", 0.1, () => size(10)],
  ["top", 0.1, () => size(6)],
  ["right", 0.05, () => size(10)],
  ["bottom", 0.05, () => size(6)],
  ["margin", 0.08, side],
  ["marginX", 0.05, side],
  ["marginTop", 0.05, side],
  ["marginLeft", 0.05, () => (chance(0.3) ? "auto" : side())],
  ["padding", 0.1, side],
  ["paddingY", 0.05, side],
  ["paddingRight", 0.05, side],
  ["gap", 0.12, side],
  ["rowGap", 0.05, side],
  ["overflow", 0.08, () => pick(["visible", "hidden", "scroll"])],
  ["aspectRatio", 0.04, () => pick([0.5, 1, 2])],
  ["boxSizing", 0.06, () => pick(["border-box", "content-box"])],
  ["layoutMode", 0.08, () => pick(["flex", "list"])],
]
const words = ["a", "some words here", "one\ntwo three", "a longer line of text that wraps", "漢字 and more"]
const some = (rough: number) => Object.fromEntries(options.filter(([, p]) => chance(p * rough)).map(([k, , make]) => [k, make()]))
const text = (o: Record<string, any>) => Object.entries(o).map(([k, v]) => `${k}=${v}`).join(",")
const plain = (s: string) => s.replaceAll("\n", "\\n")

const script: string[] = []
const places: string[] = []
const test = await createTestRenderer({ width: 50, height: 24 })
for (let n = 0; n < Number(casesText); n++) {
  const steps: string[] = []
  const out: string[] = []
  const root = test.renderer.root
  const nodes: any[] = []
  const live = () => nodes.map((_, i) => i).filter((i) => !nodes[i].isDestroyed)
  const inside = (node: any, above: any) => {
    for (let at = node; at; at = at.parent) if (at === above) return true
    return false
  }
  const add = () => {
    const boxes = live().filter((i) => nodes[i] instanceof BoxRenderable)
    const parent = boxes.length === 0 || chance(0.2) ? -1 : pick(boxes)
    const o: any = { flexShrink: below(2), ...some(1) }
    const isText = chance(0.3)
    const node: any = isText
      ? new TextRenderable(test.renderer, { ...o, content: (o.content = pick(words)) })
      : new BoxRenderable(test.renderer, { ...o, ...((o.border = chance(0.25)) ? { border: true } : {}) })
    steps.push(`n ${parent} ${isText ? "text" : "box"} ${plain(text(o))}`)
    ;(parent < 0 ? root : nodes[parent]).add(node)
    nodes.push(node)
  }
  const show = async () => {
    steps.push("show")
    await test.renderOnce()
    out.push(
      live()
        .filter((i) => {
          for (let at = nodes[i]; at; at = at.parent) if (!at.visible) return false
          return inside(nodes[i], root)
        })
        .map((i) => `${i}:${nodes[i].x},${nodes[i].y},${nodes[i].width},${nodes[i].height}`)
        .join(" "),
    )
  }
  for (let k = 2 + below(8); k > 0; k--) add()
  await show()
  for (let round = below(4); round > 0; round--) {
    for (let k = 1 + below(2); k > 0; k--) {
      const all = live()
      if (all.length === 0) break
      const i = pick(all)
      const what = below(6)
      if (what < 2) {
        const o = some(0.6)
        for (const [key, value] of Object.entries(o)) nodes[i][key] = value
        // Giving a size in cells also stops a node from shrinking.
        steps.push(`s ${i} ${text({ ...o, flexShrink: nodes[i]._flexShrink })}`)
      } else if (what === 2) {
        nodes[i].visible = !nodes[i].visible
        steps.push(`v ${i} ${nodes[i].visible ? 1 : 0}`)
      } else if (what === 3) {
        const boxes = all.filter((b) => nodes[b] instanceof BoxRenderable && !inside(nodes[b], nodes[i]))
        const to = boxes.length === 0 || chance(0.2) ? -1 : pick(boxes)
        const parent = to < 0 ? root : nodes[to]
        const others = parent.getChildren().filter((c: any) => c !== nodes[i])
        const at = below(others.length + 1)
        if (at < others.length) parent.insertBefore(nodes[i], others[at])
        else parent.add(nodes[i])
        steps.push(`m ${i} ${to} ${at}`)
      } else if (what === 4 && all.length > 2) {
        nodes[i].destroyRecursively()
        steps.push(`r ${i}`)
      } else if (nodes[i] instanceof TextRenderable) {
        const content = pick(words)
        nodes[i].content = content
        steps.push(`t ${i} ${plain(content)}`)
      } else add()
    }
    await show()
  }
  script.push(`tree|${steps.join(";")}`)
  places.push(out.join("/"))
  for (const child of [...root.getChildren()]) child.destroyRecursively()
}
test.renderer.destroy()
writeFileSync(`${folder}/tree-script.txt`, script.join("\n") + "\n")
writeFileSync(`${folder}/tree-original.txt`, places.join("\n") + "\n")
process.exit(0)

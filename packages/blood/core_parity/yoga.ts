// Lays out random trees with the original's `yoga.js`, changes them and lays them out again, for `yoga.blood` to repeat.
// Usage: bun yoga.ts <folder> <seed> [cases]  (see README.md)
import { writeFileSync } from "node:fs"
import Yoga from "@opentui/core/yoga"
import { measures, now, start } from "./yoga_record"

const [folder, seedText, casesText = "2000"] = process.argv.slice(2)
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
const Y = Yoga as any

const cells = (n: number) => {
  const f = (w: number, wm: number, h: number, hm: number) => {
    const width = wm === Y.MEASURE_MODE_UNDEFINED ? n : Math.min(n, Math.max(w, 1))
    return { width, height: Math.ceil(Math.fround(n / Math.max(Math.fround(width), 1))) }
  }
  measures.set(f, `cells,${n}`)
  return f
}

let whole = true
const len = (max: number) => (whole ? below(max) : below(max * 4) / 4)
const size = (max: number): any => (chance(0.25) ? `${below(12) * 10}%` : len(max))

function change(node: any, measured: boolean, rough: number) {
  const on = (p: number) => chance(p * rough)
  if (on(0.35)) node.setWidth(chance(0.1) ? "auto" : size(40))
  if (on(0.35)) node.setHeight(chance(0.1) ? "auto" : size(24))
  if (on(0.12)) node.setMinWidth(size(24))
  if (on(0.12)) node.setMinHeight(size(14))
  if (on(0.12)) node.setMaxWidth(size(40))
  if (on(0.12)) node.setMaxHeight(size(24))
  if (on(0.3)) node.setFlexGrow(pick([0, 1, 1, 2, 0.3]))
  if (on(0.3)) node.setFlexShrink(pick([0, 1, 1, 2, 0.3]))
  if (on(0.06)) node.setFlex(pick([1, 2, -1, 0]))
  if (on(0.2)) node.setFlexBasis(chance(0.2) ? "auto" : size(24))
  if (on(0.08)) node.setAspectRatio(pick([1, 2, 0.5, 1.5]))
  if (on(0.08)) node.setBoxSizing(1)
  if (on(0.2)) node.setAlignSelf(below(9))
  if (on(0.2)) node.setPositionType(pick([0, 1, 2, 2]))
  for (let n = 0; n < 3; n++) {
    if (on(0.12)) node.setMargin(below(9), chance(0.25) ? "auto" : chance(0.1) ? -len(4) : size(5))
    if (on(0.12)) node.setPadding(below(9), size(4))
    if (on(0.1)) node.setBorder(below(9), len(3))
    if (on(0.15)) node.setPosition(below(9), chance(0.05) ? "auto" : chance(0.2) ? -len(6) : size(12))
  }
  if (on(0.05)) node.setDisplay(pick([0, 1, 2]))
  if (on(0.05)) node.setIsReferenceBaseline(chance(0.7))
  if (on(0.05)) node.setAlwaysFormsContainingBlock(chance(0.7))
  if (on(0.06)) node.setDirection(below(3))
  if (measured) return
  if (on(0.5)) node.setFlexDirection(below(4))
  if (on(0.3)) node.setJustifyContent(below(6))
  if (on(0.25)) node.setAlignContent(below(9))
  if (on(0.3)) node.setAlignItems(below(9))
  if (on(0.25)) node.setFlexWrap(below(3))
  if (on(0.1)) node.setOverflow(below(3))
  if (on(0.25)) node.setGap(below(3), size(4))
}

const script: string[] = []
const result: string[] = []
for (let n = 0; n < Number(casesText); n++) {
  start()
  whole = chance(0.6)
  const config = Y.Config.create()
  if (chance(0.1)) config.setUseWebDefaults(true)
  if (chance(0.3)) config.setPointScaleFactor(pick([0, 2, 3, 1.5]))
  if (chance(0.25)) config.setErrata(below(8))
  if (chance(0.15)) config.setExperimentalFeatureEnabled(0, true)
  const root = Y.Node.create(config)
  const nodes = [root]
  const measured = new Set<any>()
  const rough = pick([0.3, 0.6, 1])
  const count = 1 + below(pick([4, 8, 14]))
  for (let k = 0; k < count; k++) {
    const node = Y.Node.create(config)
    const parent = pick(nodes.filter((x) => !measured.has(x)))
    if (chance(0.25)) {
      node.setMeasureFunc(cells(below(60)))
      measured.add(node)
    }
    parent.insertChild(node, below(parent.getChildCount() + 1))
    nodes.push(node)
  }
  for (const node of nodes) change(node, measured.has(node), rough)
  for (let pass = 0; pass < 3; pass++) {
    const free = chance(0.15)
    root.calculateLayout(free ? undefined : len(80), free && chance(0.5) ? undefined : len(40), chance(0.85) ? 1 : 2)
    if (chance(0.5)) break
    for (let k = 0, c = 1 + below(2); k < c; k++) {
      const node = pick(nodes)
      if (measured.has(node) && chance(0.4)) {
        node.setMeasureFunc(cells(below(60)))
        node.markDirty()
      } else if (node !== root && chance(0.2)) {
        const parent = node.getParent()
        parent.removeChild(node)
        parent.insertChild(node, below(parent.getChildCount() + 1))
      } else change(node, measured.has(node), 0.5)
    }
  }
  script.push(["random/" + n, now.ops.join(";"), now.places.join(";")].join("|"))
  root.freeRecursive()
  config.free()
}
writeFileSync(`${folder}/yoga-cases.txt`, script.join("\n") + "\n")

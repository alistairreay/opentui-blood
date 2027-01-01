// Writes down what a script does with the original's `yoga.js`, and every place it computes, for `yoga.blood` to repeat.
// Import this before anything that makes nodes; `take()` gives the lines so far.
import Yoga from "@opentui/core/yoga"

export type Recording = { ops: string[]; places: string[]; nodes: any[] }
export const now: Recording = { ops: [], places: [], nodes: [] }
export const start = () => void (now.ops = [], now.places = [], now.nodes = [])

const ids = new WeakMap<object, number>()
const configs = new WeakMap<object, number>()
let config = 0
let depth = 0
const num = (v: number) => (v === undefined || Number.isNaN(v) ? "-" : String(v))
const val = (v: any): string => {
  if (v === undefined || v === null) return "-"
  if (typeof v === "string") return v
  if (typeof v === "object") return v.unit === 2 ? `${v.value}%` : v.unit === 3 ? "auto" : v.unit === 1 ? num(v.value) : "-"
  return num(v)
}
export const thousandth = (v: number) => (v === undefined || Number.isNaN(v) ? "n" : String(Math.round(Math.fround(v) * 1000) || 0))

const { Node, Config } = Yoga as any
const wrap = (owner: any, name: string, log: (self: any, args: any[], out: any) => string | undefined) => {
  const old = owner[name]
  if (!old) throw new Error(`no ${name}`)
  owner[name] = function (this: any, ...args: any[]) {
    depth++
    let out
    try {
      out = old.apply(this, args)
    } finally {
      depth--
    }
    if (depth === 0) {
      const op = log(this, args, out)
      if (op) now.ops.push(op)
    }
    return out
  }
}
const made = (out: any) => {
  ids.set(out, now.nodes.length)
  now.nodes.push(out)
}
wrap(Config, "create", (_s, _a, out) => void configs.set(out, config++))
wrap(Config.prototype, "setUseWebDefaults", (_s, [on]) => `web,${+on}`)
wrap(Config.prototype, "setPointScaleFactor", (_s, [v]) => `scale,${v}`)
wrap(Config.prototype, "setErrata", (_s, [v]) => `errata,${v}`)
wrap(Config.prototype, "setExperimentalFeatureEnabled", (_s, [_f, on]) => `webbasis,${+on}`)
wrap(Node, "create", (_s, _a, out) => (made(out), "node"))
wrap(Node, "createForOpenTUI", (_s, _a, out) => (made(out), "node"))
const P = Node.prototype
for (const [name, op] of Object.entries({
  setDirection: "dir", setFlexDirection: "fd", setJustifyContent: "jc", setAlignContent: "ac", setAlignItems: "ai", setAlignSelf: "as",
  setPositionType: "pt", setFlexWrap: "fw", setOverflow: "ov", setDisplay: "di", setBoxSizing: "bs", setFlex: "fl", setFlexGrow: "fg",
  setFlexShrink: "fs", setAspectRatio: "ar", setFlexBasis: "fb", setWidth: "w", setHeight: "h", setMinWidth: "nw", setMinHeight: "nh",
  setMaxWidth: "xw", setMaxHeight: "xh", setIsReferenceBaseline: "rb", setAlwaysFormsContainingBlock: "cb",
})) wrap(P, name, (s, [v]) => `${op},${ids.get(s)},${typeof v === "boolean" ? +v : val(v)}`)
for (const [name, op] of Object.entries({ setFlexBasisPercent: "fb", setWidthPercent: "w", setHeightPercent: "h", setMinWidthPercent: "nw", setMinHeightPercent: "nh", setMaxWidthPercent: "xw", setMaxHeightPercent: "xh" }))
  wrap(P, name, (s, [v]) => `${op},${ids.get(s)},${v === undefined ? "-" : `${v}%`}`)
for (const [name, op] of Object.entries({ setFlexBasisAuto: "fb", setWidthAuto: "w", setHeightAuto: "h" })) wrap(P, name, (s) => `${op},${ids.get(s)},auto`)
for (const [name, op] of Object.entries({ setMargin: "m", setPadding: "p", setPosition: "at", setGap: "g", setBorder: "b" }))
  wrap(P, name, (s, [edge, v]) => `${op},${ids.get(s)},${edge},${val(v)}`)
for (const [name, op] of Object.entries({ setMarginPercent: "m", setPaddingPercent: "p", setPositionPercent: "at", setGapPercent: "g" }))
  wrap(P, name, (s, [edge, v]) => `${op},${ids.get(s)},${edge},${v === undefined ? "-" : `${v}%`}`)
for (const [name, op] of Object.entries({ setMarginAuto: "m", setPositionAuto: "at" })) wrap(P, name, (s, [edge]) => `${op},${ids.get(s)},${edge},auto`)
wrap(P, "insertChild", (s, [c, i]) => `in,${ids.get(s)},${ids.get(c)},${i}`)
wrap(P, "removeChild", (s, [c]) => `rm,${ids.get(s)},${ids.get(c)}`)
wrap(P, "copyStyle", (s, [c]) => `cp,${ids.get(s)},${ids.get(c)}`)
wrap(P, "markDirty", (s) => `md,${ids.get(s)}`)
/** What a measure function does, as `main.blood` names it. */
export const measures = new WeakMap<object, string>()
wrap(P, "setMeasureFunc", (s, [f]) => `mf,${ids.get(s)},${measures.get(f) ?? "zero"}`)
const layout = P.calculateLayout
wrap(P, "calculateLayout", (s, [w, h, d]) => {
  for (const node of now.nodes) {
    if (node.isFreed?.()) continue
    const l = node.getComputedLayout()
    now.places.push([l.left, l.top, l.right, l.bottom, l.width, l.height].map(thousandth).join(","))
  }
  return `go,${ids.get(s)},${val(w)},${val(h)},${d ?? 1}`
})

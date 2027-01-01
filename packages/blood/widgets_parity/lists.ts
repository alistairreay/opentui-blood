// Random selects, tab selects, sliders and ASCII fonts, with options that change and keys.
// Usage: bun lists.ts <folder> <seed> [scenes]  (see README.md)
import {
  ASCIIFontRenderable, SelectRenderable, SliderRenderable, TabSelectRenderable, coordinateToCharacterIndex, getCharacterPositions,
} from "@opentui/core"
import { createTestRenderer } from "@opentui/core/testing"
import { cells, escape, seeded, write } from "./common.ts"

const [folder, seedText, scenesText = "150"] = process.argv.slice(2)
const { below, chance, pick } = seeded(seedText)
const script: string[] = []
const result: string[] = []
const line = (...parts: unknown[]) => script.push(parts.map((p) => escape(String(p))).join("|"))
const NAMES = ["alpha", "beta gamma", "x", "漢字", "a longer name that goes on", "Ok!", "123", ""]
const COLORS = ["", "#ff2200", "#00aa44", "#8888ff", "#112233"]
const FONTS = ["tiny", "block", "shade", "slick", "huge", "grid", "pallet"]
const or = (v: any) => v || undefined
const choices = (n: number) => Array.from({ length: n }, (_, i) => ({ name: pick(NAMES), description: pick(NAMES), value: i }))
const packed = (list: any[]) => list.map((c) => `${c.name};${c.description}`).join(",")

for (let n = 0; n < Number(scenesText); n++) {
  const [width, height] = [20 + below(40), 5 + below(14)]
  const { renderer, renderOnce, captureSpans, mockInput } = await createTestRenderer({ width, height, kittyKeyboard: true })
  const kind = pick(["select", "select", "tabs", "slider", "font"])
  line("scene", width, height)
  result.push(`## scene ${n}`)
  const events: string[] = []
  let f: any
  // Every option: how the original spells it and takes it, and a random value.
  const colors = (...names: string[]) => names.map((name) => [name, () => pick(COLORS), or] as const)
  const flag = (name: string) => [name, () => (chance(0.5) ? 1 : 0), (v: any) => !!v] as const
  const fields: readonly (readonly [string, () => any, (v: any) => any])[] =
    kind === "select"
      ? [
          ...colors("backgroundColor", "textColor", "focusedBackgroundColor", "focusedTextColor", "selectedBackgroundColor", "selectedTextColor", "descriptionColor", "selectedDescriptionColor"),
          flag("showScrollIndicator"), flag("wrapSelection"), flag("showDescription"), flag("showSelectionIndicator"),
          ["itemSpacing", () => pick([0, 0, 1, 2]), Number], ["fastScrollStep", () => 1 + below(6), Number], ["font", () => pick(["", "", "tiny", "block", "slick"]), or],
        ]
      : kind === "tabs"
        ? [
            ...colors("backgroundColor", "textColor", "focusedBackgroundColor", "focusedTextColor", "selectedBackgroundColor", "selectedTextColor", "selectedDescriptionColor"),
            flag("showScrollArrows"), flag("showDescription"), flag("showUnderline"), flag("wrapSelection"), ["tabWidth", () => 4 + below(16), Number],
          ]
        : kind === "slider"
          ? [...colors("backgroundColor", "foregroundColor"), ["orientation", () => pick(["vertical", "horizontal"]), String], ["min", () => below(20), Number], ["max", () => 20 + below(100), Number], ["viewPortSize", () => 1 + below(40), Number]]
          : [["text", () => pick(["HELLO", "ab c", "x1!", "Q"]), String], ["font", () => pick(FONTS), String], ...colors("color", "backgroundColor", "selectionBg", "selectionFg")]
  const given: Record<string, any> = {}
  const taken: Record<string, any> = {}
  for (const [name, value, take] of fields) {
    given[name] = value()
    taken[name] = take(given[name])
  }
  const list = choices(below(9))
  const [w, h] = [10 + below(width - 10), 1 + below(height)]
  const index = below(10)
  const own = chance(0.3)
  // A value out of range is taken as it is when the slider is made; the port brings it into range.
  const value = Number(given.min ?? 0) + below(Number(given.max ?? 100) - Number(given.min ?? 0) + 1)
  line("make", kind, w, h, fields.map(([name]) => `${name}=${given[name]}`).join(","), packed(list), index, own ? 1 : 0, value)
  const size = { width: w, height: h }
  if (kind === "select") {
    f = new SelectRenderable(renderer, { ...size, ...taken, options: list, selectedIndex: index, ...(own ? { keyBindings: [{ name: "x", action: "move-down" }, { name: "j", action: "select-current" }], keyAliasMap: { x: "y" } } : {}) } as any)
  } else if (kind === "tabs") {
    f = new TabSelectRenderable(renderer, { width: w, ...taken, options: list, ...(own ? { keyBindings: [{ name: "x", action: "move-right" }] } : {}) } as any)
  } else if (kind === "slider") {
    f = new SliderRenderable(renderer, { ...size, ...taken, value } as any)
  } else {
    f = new ASCIIFontRenderable(renderer, taken as any)
  }
  if (kind === "select" || kind === "tabs") {
    f.on("selectionChanged", (i: number) => events.push(`changed ${i}`))
    f.on("itemSelected", (i: number) => events.push(`chosen ${i}`))
  }
  renderer.root.add(f)
  const show = async () => {
    await renderOnce()
    result.push(...events.splice(0))
    if (kind === "select" || kind === "tabs") result.push(`at ${f.getSelectedIndex()} ${f.getSelectedOption()?.name ?? "none"}`)
    if (kind === "slider") result.push(`value ${f.value}`)
    if (kind === "font") {
      const x = below(40)
      line("where", x)
      result.push(`starts ${getCharacterPositions(f.text, f.font)} at ${coordinateToCharacterIndex(x, f.text, f.font)}`)
    }
    cells(captureSpans, result)
  }
  line("show")
  await show()
  for (let i = 0; i < 10 + below(15); i++) {
    const roll = below(100)
    const before = script.length
    if (roll < 45) {
      const [name, next, take] = pick(fields)
      const v = next()
      if (name === "font" && v === "") continue // leaves the rows of the font it had
      // What an unset color falls back to differs after a change: the port goes by all the options as they then are.
      if (kind === "tabs" && (name === "backgroundColor" || name === "textColor" || name === "focusedBackgroundColor" || name === "focusedTextColor") && !v) continue
      if (kind === "tabs" && (name === "backgroundColor" && !given.focusedBackgroundColor || name === "textColor" && !given.focusedTextColor)) continue
      // The thumb keeps its first size when the range changes.
      if (kind === "slider" && (name === "min" || name === "max") && given.viewPortSize === 0) continue
      given[name] = v
      line("change", name, v)
      f[name] = take(v)
    } else if (roll < 50) {
      line("focus")
      f.focus()
      if (kind === "slider" || kind === "font") script.pop()
    } else if (roll < 75 && (kind === "select" || kind === "tabs")) {
      if (f.options.length === 0) continue // tells of a move to an entry that is not there
      const key = pick(kind === "select" ? ["up", "down", "k", "j", "shift+up", "shift+down", "return", "x", "y", "J"] : ["left", "right", "[", "]", "return", "x"])
      line("key", key)
      const [mod, name] = key.startsWith("shift+") ? [{ shift: true }, key.slice(6)] : [undefined, key]
      if (name === "return") mockInput.pressEnter()
      else if (["up", "down", "left", "right"].includes(name)) mockInput.pressArrow(name as any, mod)
      else mockInput.pressKey(name)
    } else if (roll < 80 && (kind === "select" || kind === "tabs")) {
      const list = choices(below(9))
      line("options", packed(list))
      f.options = list
    } else if (roll < 85 && kind === "select") {
      const steps = 1 + below(4)
      const up = chance(0.5)
      if (f.options.length === 0) continue
      line("steps", up ? -steps : steps)
      if (up) f.moveUp(steps)
      else f.moveDown(steps)
    } else if (roll < 88 && (kind === "select" || kind === "tabs")) {
      line("current")
      f.selectCurrent()
    } else if (roll < 95 && kind === "slider") {
      const v = below(140)
      line("value", v)
      f.value = v
    } else if (kind !== "font" && kind !== "tabs") {
      const [w, h] = [6 + below(width - 6), 1 + below(height)]
      line("size", w, h)
      f.width = w
      f.height = h
    }
    if (script.length === before) continue
    line("show")
    result.push(`# ${script[script.length - 2]}`)
    await show()
  }
  renderer.destroy()
}
write(folder, "lists", script, result)
process.exit(0)

// Random scroll boxes, scrolled, filled and changed in every way, with the original. `main.blood` repeats the script.
// Usage: bun scroll.ts <folder> <seed> [scenes]  (see README.md)
import { BoxRenderable, MacOSScrollAccel, ScrollBoxRenderable, TextRenderable } from "@opentui/core"
import { ManualClock, createTestRenderer } from "@opentui/core/testing"
import { cells, escape, seeded, write } from "./common.ts"

const [folder, seedText, scenesText = "150"] = process.argv.slice(2)
const { below, chance, pick } = seeded(seedText)
const script: string[] = []
const result: string[] = []
const line = (...parts: unknown[]) => script.push(parts.map((p) => escape(String(p))).join("|"))
const WORDS = ["alpha", "beta", "a", "src/lib.ts", "漢字", "supercalifragilistic", "end.", "one two"]
const words = () => Array.from({ length: 1 + below(8) }, () => pick(WORDS) + pick([" ", " ", "\n"])).join("").trim()
const COLORS = ["#112233", "#332211", "#225522", "#442244", "#555500"]
const or = (v: string) => v || undefined
const size = (v: string) => (v === "" ? undefined : v.endsWith("%") ? v : Number(v)) as any

type Bar = { visible: string; arrows: number; track: string; thumb: string; fg: string; bg: string; thick: number; gap: number; overlay: number; step: number }
const bar = (): Bar => ({
  visible: chance(0.2) ? pick(["1", "0"]) : "", arrows: chance(0.4) ? 1 : 0, track: chance(0.2) ? "#303030" : "", thumb: chance(0.2) ? "#ff8800" : "",
  fg: chance(0.2) ? "#00ff00" : "", bg: chance(0.2) ? "#000044" : "", thick: chance(0.2) ? 2 + below(2) : 1, gap: chance(0.2) ? 1 : 0,
  overlay: chance(0.15) ? 1 : 0, step: 1 + below(3),
})
const barLine = (b: Bar) => Object.values(b).join(",")
const barOptions = (b: Bar, axis: "x" | "y") => ({
  visible: b.visible === "" ? undefined : b.visible === "1", showArrows: !!b.arrows, scrollStep: b.step,
  trackOptions: { foregroundColor: b.thumb || "#9a9ea3", backgroundColor: b.track || "#252527" },
  arrowOptions: { foregroundColor: or(b.fg), backgroundColor: or(b.bg) },
  position: (b.overlay ? "absolute" : "relative") as any,
  ...(axis === "y" ? { width: b.thick, paddingLeft: b.gap } : { height: b.thick, paddingTop: b.gap }),
})

const STICKY = ["off", "top", "bottom", "left", "right"]
for (let n = 0; n < Number(scenesText); n++) {
  const [width, height] = [14 + below(30), 6 + below(12)]
  const clock = new ManualClock()
  const { renderer, renderOnce, captureSpans, mockMouse, mockInput } = await createTestRenderer({ width, height, clock, kittyKeyboard: true })
  line("scene", width, height)
  result.push(`## scene ${n}`)
  const events: string[] = []
  const nodes: any[] = [renderer.root]
  const boxes: number[] = []
  const anchors: [number, number, () => void][] = []
  const live = (test: (i: number) => boolean) => nodes.map((_, i) => i).filter((i) => i > 0 && !nodes[i].isDestroyed && test(i))
  const addScroll = (parent: number) => {
    const at = nodes.length
    const o = {
      w: pick(["", "", "60%", String(8 + below(16))]), h: pick(["100%", String(4 + below(8)), String(4 + below(8))]), x: chance(0.5) ? 1 : 0, y: chance(0.85) ? 1 : 0,
      border: chance(0.4) ? 1 : 0, bg: chance(0.3) ? pick(COLORS) : "", sticky: chance(0.5) ? 1 : 0, start: pick(STICKY),
      dir: pick(["column", "column", "column", "row"]), pad: chance(0.3) ? 1 + below(2) : 0, gap: chance(0.2) ? 1 : 0,
      wrapper: chance(0.15) ? pick(COLORS) : "", view: chance(0.15) ? pick(COLORS) : "", content: chance(0.2) ? pick(COLORS) : "",
      vpad: chance(0.15) ? 1 : 0, cull: chance(0.9) ? 1 : 0,
    }
    const [across, down] = [bar(), bar()]
    line("scroll", parent, Object.values(o).join(","), barLine(across), barLine(down))
    const node = new ScrollBoxRenderable(renderer, {
      width: size(o.w), height: size(o.h), flexShrink: 0, scrollX: !!o.x, scrollY: !!o.y, border: !!o.border, backgroundColor: or(o.bg),
      stickyScroll: !!o.sticky, stickyStart: o.start === "off" ? undefined : (o.start as any), viewportCulling: !!o.cull,
      contentOptions: { flexDirection: o.dir as any, padding: o.pad, gap: o.gap, backgroundColor: or(o.content) },
      wrapperOptions: { backgroundColor: or(o.wrapper) }, viewportOptions: { backgroundColor: or(o.view), padding: o.vpad },
      horizontalScrollbarOptions: barOptions(across, "x"), verticalScrollbarOptions: barOptions(down, "y"),
    })
    node.horizontalScrollBar.on("change", (e: any) => events.push(`${at} x ${e.position}`))
    node.verticalScrollBar.on("change", (e: any) => events.push(`${at} y ${e.position}`))
    nodes[parent].add(node)
    nodes.push(node)
    boxes.push(at)
  }
  const addChild = (parent: number, place: number) => {
    if (chance(0.45)) {
      const o = { w: pick(["", String(2 + below(30)), "50%"]), h: String(1 + below(6)), bg: pick(COLORS), border: chance(0.3) ? 1 : 0 }
      line("box", parent, place, Object.values(o).join(","))
      nodes[parent].add(new BoxRenderable(renderer, { width: size(o.w), height: size(o.h), backgroundColor: o.bg, border: !!o.border, flexShrink: 0 }), place < 0 ? undefined : place)
    } else {
      const [content, wrap] = [words(), pick(["word", "none", "char"])]
      line("text", parent, place, wrap, content)
      nodes[parent].add(new TextRenderable(renderer, { content, wrapMode: wrap as any, flexShrink: 0 }), place < 0 ? undefined : place)
    }
    const list = nodes[parent].getChildren()
    nodes.push(list[place < 0 ? list.length - 1 : place])
  }
  addScroll(0)
  if (chance(0.3)) addScroll(chance(0.5) ? 1 : 0)
  for (let i = chance(0.2) ? 20 : below(9); i > 0; i--) addChild(pick(boxes), -1)
  const show = async () => {
    await renderOnce()
    result.push(...events.splice(0).map((e) => `change ${e}`))
    for (const i of boxes) {
      const s = nodes[i]
      if (s.isDestroyed) continue
      result.push(`state ${i} ${s.scrollLeft} ${s.scrollTop} ${s.scrollWidth} ${s.scrollHeight} ${s.viewport.width} ${s.viewport.height} ${s.horizontalScrollBar.visible} ${s.verticalScrollBar.visible}`)
    }
    cells(captureSpans, result)
  }
  line("show")
  await show()
  let held = false
  let [x, y] = [0, 0]
  const steps = 10 + below(20)
  for (let i = 0; i < steps; i++) {
    const b = pick(boxes)
    const s = nodes[b] as ScrollBoxRenderable
    const roll = held ? 19 + below(2) : below(22)
    const number = () => below(50) - 6
    const before = script.length
    if (roll < 2) {
      const v = number()
      line("to", b, v)
      s.scrollTo(v)
    } else if (roll === 2) {
      const [v, h] = [number(), number()]
      line("to2", b, v, h)
      s.scrollTo({ x: h, y: v })
    } else if (roll < 5) {
      const [v, h, unit] = [(below(21) - 10) / 4, chance(0.4) ? (below(21) - 10) / 4 : 0, pick(["absolute", "viewport", "content", "step"] as const)]
      line("by", b, v, h, unit)
      s.scrollBy({ x: h, y: v }, unit)
    } else if (roll === 5) {
      const v = number()
      line("top", b, v)
      s.scrollTop = v
    } else if (roll === 6) {
      const v = number()
      line("left", b, v)
      s.scrollLeft = v
    } else if (roll < 9) {
      const inside = live((k) => {
        for (let at = nodes[k].parent; at; at = at.parent) if (at === s) return true
        return false
      })
      if (!inside.length) continue
      const k = pick(inside)
      const [align, inset] = [pick(["nearest", "nearest", "start", "end"] as const), chance(0.3) ? below(3) : 0]
      line("into", b, k, align, inset)
      s.scrollChildIntoView(nodes[k], { align, inset })
    } else if (roll < 12) {
      const count = s.getChildren().length
      for (let k = 1 + below(3); k > 0; k--) addChild(b, chance(0.5) || !count ? -1 : below(count))
    } else if (roll === 12) {
      const gone = live((k) => !boxes.includes(k))
      if (!gone.length) continue
      const k = pick(gone)
      line("remove", k)
      nodes[k].destroyRecursively()
    } else if (roll === 13) {
      const kids = live((k) => nodes[k] instanceof BoxRenderable && !boxes.includes(k))
      if (!kids.length) continue
      const [k, h] = [pick(kids), 1 + below(12)]
      line("height", k, h)
      nodes[k].height = h
    } else if (roll === 14) {
      const key = pick(["up", "down", "left", "right", "pageup", "pagedown", "home", "end", "j", "k", "h", "l"])
      if (!nodes[b].focused) {
        line("focus", b)
        nodes[b].focus()
      }
      line("key", key)
      if (["up", "down", "left", "right"].includes(key)) mockInput.pressArrow(key as any)
      else if (key.length === 1) mockInput.pressKey(key)
      else mockInput.pressKey(({ home: "HOME", end: "END", pageup: "\x1b[5~", pagedown: "\x1b[6~" } as any)[key])
      await Bun.sleep(0)
    } else if (roll < 17) {
      const [dir, shift] = [pick(["up", "down", "down", "left", "right"] as const), chance(0.3)]
      ;[x, y] = [below(width), below(height)]
      for (let k = 1 + below(4); k > 0; k--) {
        line("wheel", x, y, dir, shift ? 1 : 0)
        await mockMouse.scroll(x, y, dir, { modifiers: { shift } })
      }
    } else if (roll === 17) {
      const what = below(5)
      if (what === 0) {
        const [on, start] = [chance(0.7), pick(STICKY)]
        line("sticky", b, on ? 1 : 0, start)
        s.stickyScroll = on
        s.stickyStart = start === "off" ? undefined : (start as any)
      } else if (what === 1) {
        const [ax, ay] = [chance(0.5), chance(0.8)]
        line("axes", b, ax ? 1 : 0, ay ? 1 : 0)
        s.scrollX = ax
        s.scrollY = ay
      } else if (what === 2) {
        const [axis, v] = [pick(["x", "y"]), pick(["", "1", "0"])]
        line("bar", b, axis, v)
        ;(axis === "x" ? s.horizontalScrollBar : s.verticalScrollBar).visible = (v === "" ? null : v === "1") as any
      } else if (what === 3) {
        const [axis, style] = [pick(["x", "y"] as const), bar()]
        line("style", b, axis, barLine(style))
        const o = barOptions(style, axis)
        const target = axis === "x" ? s.horizontalScrollBar : s.verticalScrollBar
        target._assign({ ...o, visible: o.visible ?? null }, (target.constructor as any).keys)
      } else {
        const v = below(3)
        line("vpad", b, v)
        s.viewport.padding = v
      }
    } else if (roll === 18) {
      const mine = anchors.findIndex(([k]) => k === b)
      if (mine >= 0) {
        line("release-anchor", b)
        anchors[mine][2]()
        anchors.splice(mine, 1)
      } else {
        const kids = s.getChildren().filter((c) => nodes.includes(c))
        if (!kids.length) continue
        const k = nodes.indexOf(pick(kids))
        line("anchor", b, k)
        anchors.push([b, k, s.anchor(nodes[k])])
      }
    } else if (held && chance(0.3)) {
      line("release", x, y)
      await mockMouse.release(x, y)
      held = false
    } else if (held) {
      ;[x, y] = chance(0.5) ? [below(width), below(height)] : [x, Math.min(height - 1, Math.max(0, y + below(5) - 2))]
      line("drag", x, y)
      await mockMouse.moveTo(x, y)
    } else {
      const bars = boxes.flatMap((k) => [nodes[k].verticalScrollBar, nodes[k].horizontalScrollBar]).filter((v) => v.visible && v.width > 0 && v.height > 0)
      if (!bars.length) continue
      const v = pick(bars)
      ;[x, y] = [v.x + below(v.width), v.y + below(v.height)]
      if (x < 0 || y < 0 || x >= width || y >= height) continue
      line("press", x, y)
      await mockMouse.pressDown(x, y)
      held = true
    }
    if (script.length === before) continue
    line("show")
    result.push(`# ${script[script.length - 2]}`)
    await show()
  }
  renderer.destroy()
}
for (let n = 0; n < 40; n++) {
  const [A, tau, maxMultiplier] = [pick([0.8, 0.4, 2]), pick([3, 1, 6]), pick([6, 3])]
  const accel = new MacOSScrollAccel({ A, tau, maxMultiplier })
  let now = 1000
  const times = Array.from({ length: 12 }, () => (now += pick([1, 4, 8, 12, 20, 40, 90, 200])))
  line("accel", A, tau, maxMultiplier, times.join(","))
  result.push(times.map((t) => accel.tick(t).toFixed(6)).join(" "))
}
write(folder, "scroll", script, result)
process.exit(0)

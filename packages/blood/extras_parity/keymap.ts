// Runs random keymaps and keys through the original `Keymap` and writes what happens.
// Usage: bun keymap.ts <original packages folder> <output folder> [seed] [plugins]
// With `plugins` every hook of the original has something to do, and the graph snapshot is printed.
import { writeFileSync } from "node:fs"

const [packages, out, seedText, mode] = process.argv.slice(2)
const plugins = mode === "plugins"

// Timers run on a clock of our own, so that timeouts are exact.
let now = 0
let nextTimer = 1
const timers = new Map<number, { at: number; run: () => void }>()
globalThis.setTimeout = ((run: () => void, ms = 0) => {
  const id = nextTimer++
  timers.set(id, { at: now + ms, run })
  return id
}) as any
globalThis.clearTimeout = ((id: number) => void timers.delete(id)) as any
const settle = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await Promise.resolve()
}
const advance = async (ms: number): Promise<void> => {
  await settle()
  now += ms
  for (;;) {
    const due = [...timers].filter(([, t]) => t.at <= now).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0]
    if (!due) return
    timers.delete(due[0])
    due[1].run()
    await settle()
  }
}

const { Keymap, stringifyKeySequence } = await import(`${packages}/keymap/src/index.ts`)
const { getGraphSnapshot } = await import(`${packages}/keymap/src/extras/graph.ts`)
const addons = await import(`${packages}/keymap/src/addons/universal/index.ts`)
const { TestKeymapHost } = await import(`${packages}/keymap/src/testing/index.ts`)

let seed = Number(seedText ?? 1)
const rand = (): number => {
  // xorshift: the low bits of a linear generator repeat too soon for these choices.
  seed ^= seed << 13
  seed ^= seed >>> 17
  seed ^= seed << 5
  return (seed >>> 0) / 4294967296
}
for (let i = 0; i < 20; i++) rand()
const int = (low: number, high: number): number => low + Math.floor(rand() * (high - low + 1))
const pick = <T>(list: readonly T[]): T => list[int(0, list.length - 1)]!
const chance = (p: number): boolean => rand() < p

const script: string[] = []
const log: string[] = []
const show = (parts: readonly any[]): string => stringifyKeySequence(parts, { preferDisplay: true, separator: " " }) || "-"

const names = ["save", "open", "rej.one", "err.two", "mode.insert", "mode.normal", "go", "focus.next", "undo", "redo", "cut", "copy", "paste"]
const single = ["a", "g", "d", "x", "j", "ctrl+x", "ctrl+s", "shift+g", "return", "escape", "backspace", "up", "f5", "1"]
const keyTexts = [
  "a", "g", "gg", "gd", "ggg", "dd", "dw", "x", "j", "ctrl+x", "ctrl+xs", "ctrl+x ctrl+s", "shift+g", "return", "up", "f5",
  "<leader>s", "<leader>gg", "<leader>g", "<other>x", "{count}j", "d{count}w", "{count}dd", "j,down", "mod+s", "mod+x,a", "A", "+",
  "ctrl++", "Ctrl+Shift+S", "", "a,,b", "ctrl+", "upup", "f12f1", "<", "enter", "esc", "gg,g", "mod+xs", "ctrl+x mod+s",
]
const presses = [
  "a", "g", "g", "g", "d", "d", "x", "j", "j", "s", "s", "w", "ctrl+x", "ctrl+s", "shift+g", "return", "escape", "backspace", "up",
  "f5", "f1", "f12", "1", "2", "ctrl+shift+s", "+", "down", "space",
]
if (plugins) {
  names.push("app:save", "app:go", "app:undo.all", "app:bad", "cut.it", "undo.all")
  keyTexts.push("[g]", "[g]g", "[", "~g", "~x,j", "~~a", "f5{letter}x", "f5{letter}x", "{letter}f1", "[f5]x", "~", "s", "w")
  presses.push("f5", "g", "x", "w", "s", "down")
}
// What to press for a key text, so that bindings are reached often.
const typing: Record<string, string[]> = {
  gg: ["g", "g"], gd: ["g", "d"], ggg: ["g", "g", "g"], dd: ["d", "d"], dw: ["d", "w"], "ctrl+xs": ["ctrl+x", "s"],
  "ctrl+x ctrl+s": ["ctrl+x", "ctrl+s"], "<leader>s": ["ctrl+x", "s"], "<leader>gg": ["ctrl+x", "g", "g"], "<leader>g": ["ctrl+x", "g"],
  "{count}j": ["1", "2", "j"], "d{count}w": ["d", "2", "w"], "{count}dd": ["2", "d", "d"], "j,down": ["down"], "mod+s": ["ctrl+s"],
  "mod+x,a": ["a"], "mod+xs": ["ctrl+x", "s"], A: ["a"], "gg,g": ["g", "g"], enter: ["return"], esc: ["escape"], upup: ["up", "up"],
  f12f1: ["f12", "f1"],
}
if (plugins) {
  Object.assign(typing, {
    "[g]": ["g"], "[g]g": ["g", "g"], "~g": ["g", "g"], "~x,j": ["x", "j"], "~~a": ["a"], "f5{letter}x": ["f5", "g", "x"],
    "{letter}f1": ["d", "f1"],
  })
}
const parse = (spec: string): [string, any] => {
  const mods: any = {}
  let rest = spec
  for (;;) {
    const m = /^(ctrl|shift|meta|super)\+(.+)$/.exec(rest)
    if (!m) return [rest, mods]
    mods[m[1]!] = true
    rest = m[2]!
  }
}

const field = (value: any, c: any, keymap: any): void => {
  if (value === "bad") throw new Error("bad field")
  if (value === "deep") c.require("deep", "yes")
  else if (value === "cond") c.activeWhen(() => keymap.getData("deep") === "yes")
  else c.attr("mark", value)
}
const plug = (keymap: any, told: string[]): void => {
  for (const kind of ["Binding", "Command", "Layer"]) keymap[`register${kind}Fields`]({ mark: (v: any, c: any) => field(v, c, keymap) })
  keymap.appendCommandResolver((name: string, c: any) => {
    if (!name.startsWith("app:")) return undefined
    if (name === "app:bad") throw new Error("bad name")
    c.setInput(`${name}!`)
    c.setPayload({ via: "app" })
    return c.getCommand(name.slice(4))
  })
  keymap.intercept("key", (c: any) => {
    if (c.event.name === "f1") c.consume()
    if (c.event.name === "down") c.setData("deep", c.getData("deep") === "yes" ? "no" : "yes")
  })
  keymap.appendEventMatchResolver((e: any, c: any) => {
    const other = e.name === "w" ? "x" : e.name === "s" ? "d" : undefined
    return other ? [c.resolveKey({ name: other, ctrl: e.ctrl, shift: e.shift, meta: e.meta, super: e.super })] : undefined
  })
  keymap.prependBindingParser((c: any) => {
    const found = /^\[(\w+)\]/.exec(c.input.slice(c.index))
    if (!found) return undefined
    return { parts: [c.parseObjectKey({ name: found[1] }, { display: found[0] })], nextIndex: c.index + found[0].length }
  })
  keymap.prependBindingExpander(({ input }: any) => {
    if (input === "~") throw new Error("nothing to repeat")
    if (input.startsWith("~~")) return [{ key: input.slice(2), displays: ["one"] }]
    return input.startsWith("~") ? [{ key: input.slice(1) }, { key: input.slice(1) + input.slice(1) }] : undefined
  })
  keymap.prependBindingTransformer((b: any, c: any) => {
    if (b.desc === "help_1" && b.sequence.length === 1) c.add({ ...b, sequence: [c.parseKey({ ...b.sequence[0].stroke, ctrl: true })] })
    if (b.desc === "help_2") c.skipOriginal()
    if (b.desc === "help_3") throw new Error("no threes")
  })
  keymap.prependCommandTransformer((command: any, c: any) => {
    if (command.name === "undo") c.add({ ...command, name: "undo.all" })
    if (command.name === "redo") c.skipOriginal()
    if (command.name === "cut") command.name = "cut.it"
  })
  keymap.appendLayerBindingsTransformer((bindings: any, c: any) =>
    c.layer.priority === 5 ? bindings.filter((b: any) => b.key !== "x") : undefined,
  )
  keymap.appendLayerAnalyzer((c: any) => {
    const ends = c.bindings.filter((b: any) => b.hasCommandAtSequence).length
    const goes = c.bindings.filter((b: any) => b.hasContinuations).length
    c.warn(`seen-${c.order}-${c.bindings.length}-${c.sourceBindings.length}-${ends}-${goes}-${c.checkCommandResolution("app:save")}`, {}, "")
  })
  keymap.on("pendingSequence", (s: any) => told.push(`pending ${show(s)}`))
  keymap.registerSequencePattern({
    name: "letter", max: 2,
    match: (e: any) => (/^[a-z]$/.test(e.name) && !e.ctrl ? { value: e.name.toUpperCase(), display: `<${e.name}>` } : undefined),
    finalize: (values: any[]) => {
      if (values.includes("D")) throw new Error("no D")
      return values.join("")
    },
  })
}
const marks = ["-", "-", "-", "-", "m1", "m2", "deep", "cond", "cond", "bad"]

for (let round = 0; round < 1200; round++) {
  const o = {
    comma: chance(0.5), mod: chance(0.5), emacs: chance(0.3), aliases: chance(0.4), ex: chance(0.4), esc: chance(0.5),
    back: chance(0.4), dis: pick(["off", "off", "exact", "continue", "clear", "timeout", "timeout", ...(plugins ? ["defer", "defer"] : [])]), dead: chance(0.3), lost: chance(0.3),
  }
  script.push(["NEW", +o.comma, +o.mod, +o.emacs, +o.aliases, +o.ex, +o.esc, +o.back, o.dis, +o.dead, +o.lost].join("\t"))
  log.push(`new ${round}`)
  now = 0
  timers.clear()
  const host = new TestKeymapHost({ metadata: { primaryModifier: "ctrl" } })
  const keymap = new Keymap(host) as any
  const notes: string[] = []
  const steps: string[] = []
  const told: string[] = []
  let [heard, lastHeard] = ["pending -", "pending -"]
  keymap.on("warning", (e: any) => notes.push(`warning ${e.code}`))
  // How often a resolver is asked, and so fails, depends on what is cached.
  keymap.on("error", (e: any) => e.code === "command-resolver-error" || notes.push(`error ${e.code}`))
  keymap.on("dispatch", (e: any) => {
    const more = plugins ? ` ${e.event} ${e.binding?.bindingIndex ?? "-"} ${e.focused?.id ?? "-"}` : ""
    steps.push(`${e.phase} ${e.layer ? e.layer.order : "-"} ${show(e.sequence)}${more}`)
  })
  addons.registerDefaultKeys(keymap)
  addons.registerEnabledFields(keymap)
  addons.registerMetadataFields(keymap)
  addons.registerAliasesField(keymap)
  addons.registerBindingOverrides(keymap)
  if (o.emacs) addons.registerEmacsBindings(keymap)
  if (o.comma) addons.registerCommaBindings(keymap)
  if (o.mod) addons.registerModBindings(keymap)
  if (o.aliases) {
    keymap.appendBindingExpander(({ input, displays }: any) => {
      const key = input
        .replace(/(^|[+,\s>])enter(?=$|[+,\s<])/gi, "$1return")
        .replace(/(^|[+,\s>])esc(?=$|[+,\s<])/gi, "$1escape")
      return key === input ? undefined : [{ key, displays }]
    })
  }
  if (o.ex) addons.registerExCommands(keymap)
  if (o.esc) addons.registerEscapeClearsPendingSequence(keymap)
  if (o.back) addons.registerBackspacePopsPendingSequence(keymap)
  if (o.dead) addons.registerDeadBindingWarnings(keymap)
  if (o.lost) addons.registerUnresolvedCommandWarnings(keymap)
  if (o.dis === "timeout") addons.registerNeovimDisambiguation(keymap, { timeoutMs: 300 })
  else if (o.dis === "defer") {
    keymap.appendDisambiguationResolver((c: any) => {
      told.push(`asked ${show(c.sequence)} ${c.stroke.display} ${c.exact.length} ${c.continuations.map((k: any) => k.display).join(",")}`)
      if (c.exact.length > 1) return undefined
      return c.defer(async (d: any) => {
        if (!((await d.sleep(100)) && (await d.sleep(200)))) return
        return d.sequence.length % 2 === 1 ? d.runExact() : d.clear()
      })
    })
  } else if (o.dis !== "off") {
    keymap.appendDisambiguationResolver((c: any) =>
      o.dis === "exact" ? c.runExact() : o.dis === "clear" ? c.clear() : c.continueSequence(),
    )
  }
  keymap.registerLayerFields({ when: (value: any, ctx: any) => Object.entries(value).forEach(([k, v]) => ctx.require(k, v)) })
  keymap.registerCommandFields({ when: (value: any, ctx: any) => Object.entries(value).forEach(([k, v]) => ctx.require(k, v)) })
  keymap.registerBindingFields({ when: (value: any, ctx: any) => Object.entries(value).forEach(([k, v]) => ctx.require(k, v)) })
  keymap.intercept("key:after", (c: any) => {
    log.push(`key ${c.reason} ${c.handled} ${c.event.propagationStopped} ${show(c.sequence)} / ${show(c.pendingSequence)}`)
  })
  keymap.intercept(
    "key:after",
    (c: any) => log.push(`release ${c.reason} ${c.handled} ${c.event.propagationStopped} ${show(c.sequence)}`),
    { release: true },
  )

  if (plugins) plug(keymap, told)

  // root > (outer > inner), side
  const outer = host.rootTarget.append(host.createTarget("0"))
  const inner = outer.append(host.createTarget("1"))
  const side = host.rootTarget.append(host.createTarget("2"))
  const targets = [outer, inner, side]
  const act = (name: string, c: any): any => {
    const payload = c.payload?.args ? c.payload.payload : c.payload
    const args = c.payload?.args ?? []
    const taken = payload ? Object.entries(payload).map(([k, v]) => `${k}=${v}`).join(",") : "-"
    log.push(`run ${name} [${c.input}] [${args.join(",")}] ${taken} ${c.target?.id ?? "-"} ${c.focused?.id ?? "-"}`)
    if (name.includes("rej")) return false
    if (name.includes("err")) throw new Error("no")
    if (name.includes("mode.")) c.keymap.setData("mode", name.split(".")[1])
    if (plugins && name === "copy") return Promise.reject(new Error("later"))
    if (name.includes("focus.")) host.focus(host.getFocusedTarget() === inner ? side : inner)
  }
  const offs: (() => void)[] = []
  const bound: string[] = []
  let queue: string[] = []

  const addLayer = (): void => {
    const target = pick(["-", "-", "-", "0", "1", "2"])
    const mode = target === "-" ? "auto" : pick(["auto", "auto", "focus"])
    const priority = pick([0, 0, 0, 1, 5])
    const enabled = chance(0.93)
    const when = pick(["-", "-", "-", "normal", "insert"])
    const aliases = pick(["-", "-", "x=j", "return=a"])
    const commands: string[][] = []
    for (let n = int(0, 5); n > 0; n--) {
      const ex = chance(0.2)
      const name = (ex ? ":" : "") + pick(names)
      commands.push([name, String(+chance(0.92)), pick(["-", "-", "-", "insert"]), chance(0.5) ? "about_" + int(1, 9) : "-", ex ? pick(["-", "0", "1", "?", "+"]) : "-", ex && chance(0.4) ? "w" : "-"])
    }
    const bindings: string[][] = []
    for (let n = int(0, 7); n > 0; n--) {
      const what = rand()
      const cmd = what < 0.75 ? pick([...names, ":save", ":go now", ":w a b"]) : "-"
      const action = cmd === "-" && what < 0.93 ? pick(["act", "rej.act", "err.act"]) : "-"
      const text = pick(keyTexts)
      bound.push(text)
      bindings.push([text, cmd, action, chance(0.06) ? "release" : "press", String(+chance(0.85)), String(+chance(0.2)), chance(0.4) ? "help_" + int(1, 9) : "-", pick(["-", "-", "-", "-", "insert"])])
    }
    if (plugins) for (const row of [...commands, ...bindings]) row.push(pick(marks))
    const layerMark = plugins ? pick([...marks, "-", "-", "-"]) : "-"
    const overrides: string[][] = chance(0.15) ? [[pick(["a", "gg", "x"]), pick(names), "-", "press", "1", "0", "-", "-"]] : []
    const list = (rows: string[][]): string => (rows.length > 0 ? rows.map((r) => r.join(";")).join("|") : "-")
    script.push(["L", target, mode, priority, +enabled, when, aliases, list(commands), list(bindings), list(overrides), ...(plugins ? [layerMark] : [])].join("\t"))
    const need = (w: string): any => (w === "-" ? undefined : { mode: w })
    const bind = ([key, cmd, action, event, pd, ft, desc, w, mark]: string[]): any => ({
      ...(mark && mark !== "-" ? { mark, odd: 1 } : {}),
      key, event, preventDefault: pd === "1", fallthrough: ft === "1",
      cmd: cmd !== "-" ? cmd : action !== "-" ? (c: any) => act(action!, { ...c, input: action }) : undefined,
      desc: desc === "-" ? undefined : desc, when: need(w!),
    })
    offs.push(
      keymap.registerLayer({
        target: target === "-" ? undefined : targets[Number(target)],
        targetMode: mode === "auto" ? undefined : mode,
        ...(layerMark === "-" ? {} : { mark: layerMark }),
        priority, enabled, when: need(when),
        aliases: aliases === "-" ? undefined : Object.fromEntries([aliases.split("=")]),
        commands: commands.map(([name, on, w, desc, nargs, alias, mark]) => ({
          ...(mark && mark !== "-" ? { mark } : {}),
          name, enabled: on === "1", when: need(w!), desc: desc === "-" ? undefined : desc,
          ...(nargs === "-" ? {} : { nargs }), ...(alias === "-" ? {} : { aliases: [alias] }),
          run: (c: any) => act(c.command.name, c),
        })),
        bindings: bindings.map(bind),
        bindingOverrides: overrides.length > 0 ? overrides.map(bind) : undefined,
      }),
    )
  }
  const flush = (): void => {
    for (const line of steps.splice(0)) log.push(`step ${line}`)
    log.push(...notes.splice(0))
    // Only what the last of these says counts: the port leaves out what changes again within one call.
    for (const line of told.splice(0)) if (!line.startsWith("pending")) log.push(line)
      else heard = line
    if (heard !== lastHeard) log.push(heard)
    lastHeard = heard
  }

  script.push("D\tmode\tnormal")
  keymap.setData("mode", "normal")
  // The original recurses until its stack overflows on an ex command that no active layer has, so one always has these.
  script.push("L\t-\tauto\t-9\t1\t-\t-\t:save;1;-;-;-;-|:go;1;-;-;?;-|:w;1;-;-;+;-\t-\t-")
  keymap.registerLayer({
    priority: -9,
    commands: [[":save", undefined], [":go", "?"], [":w", "+"]].map(([name, nargs]) => ({
      name, ...(nargs ? { nargs } : {}), run: (c: any) => act(c.command.name, c),
    })),
  })
  offs.push(() => {})
  flush()
  const leaderFirst = chance(0.6)
  const timed = chance(0.5)
  let offLeader: (() => void) | undefined
  const leader = (): void => {
    script.push(`${timed ? "TL" : "T"}\tctrl+x`)
    offLeader = timed ? addons.registerTimedLeader(keymap, { trigger: "ctrl+x", timeoutMs: 1000 }) : addons.registerLeader(keymap, { trigger: "ctrl+x" })
    flush()
  }
  if (leaderFirst) leader()
  if (chance(0.7)) {
    const [min, max] = pick([[1, 1e9], [1, 2], [2, 3], [0, 2]])
    script.push(`P\t${min}\t${max}`)
    keymap.registerSequencePattern({
      name: "count", min, max,
      match: (e: any) => (/^\d$/.test(e.name) && !e.ctrl && !e.meta && !e.super ? { value: e.name, display: e.name } : undefined),
      finalize: (values: any[]) => values.join(""),
    })
    flush()
  }
  for (let n = int(1, 4); n > 0; n--) {
    addLayer()
    flush()
  }
  if (!leaderFirst) leader()

  for (let n = int(15, 40); n > 0; n--) {
    const what = rand()
    if (what < 0.72) {
      if (queue.length === 0) {
        const text = chance(0.7) && bound.length > 0 ? pick(bound) : pick(presses)
        queue = [...(typing[text] ?? [presses.includes(text) ? text : pick(presses)])]
      }
      const key = chance(0.93) ? queue.shift()! : pick(presses)
      script.push(`K\t${key}`)
      const [name, mods] = parse(key)
      host.press(name, mods)
      flush()
      await advance(0)
      if (plugins) script.push("S")
    } else if (what < 0.75) {
      const key = pick(single)
      script.push(`R\t${key}`)
      const [name, mods] = parse(key)
      host.release(name, mods)
    } else if (what < 0.8) {
      const t = pick(["-", "0", "1", "2"])
      script.push(`F\t${t}`)
      const next = t === "-" ? null : targets[Number(t)]
      if (next !== host.getFocusedTarget()) host.focus(next)
    } else if (what < 0.83) {
      const mode = pick(["normal", "insert"])
      script.push(`D\tmode\t${mode}`)
      keymap.setData("mode", mode)
    } else if (what < 0.86) {
      const ms = pick([100, 299, 300, 700, 1000])
      script.push(`W\t${ms}`)
      await advance(ms)
    } else if (what < 0.88) {
      script.push("B")
      log.push(`pop ${keymap.popPendingSequence()} ${show(keymap.getPendingSequence())}`)
    } else if (what < 0.92) {
      const name = pick([...names, ":save", ":go now", ":w a b", "nope"])
      const active = chance(0.5)
      script.push(`${active ? "DIS" : "RUN"}\t${name}`)
      const result = active ? keymap.dispatchCommand(name) : keymap.runCommand(name)
      log.push(`result ${result.ok ? "ok" : result.reason}`)
    } else if (what < 0.94) {
      addLayer()
    } else if (what < 0.96 && offs.length > 1) {
      const i = int(1, offs.length - 1)
      script.push(`U\t${i}`)
      offs[i]!()
    } else if (what < 0.97 && offLeader) {
      script.push("X")
      offLeader()
      offLeader = undefined
    } else {
      script.push("C")
      keymap.clearPendingSequence()
    }
    flush()
    await settle()
    if (plugins) {
      // The order of these beside what a query prints is not kept.
      script.push("S")
      keymap.hasPendingSequence()
      flush()
    }
    script.push("A")
    for (const k of keymap.getActiveKeys({ includeBindings: true, includeMetadata: true })) {
      const command = typeof k.command === "function" ? "fn" : (k.command ?? "-")
      log.push(
        `active ${k.display} ${k.tokenName ?? "-"} ${k.continues} ${command} ${k.bindings?.length ?? 0} ${k.bindingAttrs?.desc ?? "-"} ${k.commandAttrs?.desc ?? "-"}`,
      )
    }
    if (chance(0.15)) {
      const visibility = pick(["reachable", "active", "registered"])
      const search = pick(["", "", "o", "mode"])
      script.push(`E\t${visibility}\t${search}`)
      for (const e of keymap.getCommandEntries({ visibility, search })) {
        log.push(`entry ${e.command.name} ${e.bindings.map((b: any) => show(b.sequence) + (b.attrs?.desc ?? "")).join(" & ") || "-"}`)
      }
    }
    flush()
    if (plugins && chance(0.25)) {
      const t = pick(["*", "*", "-", "0", "1", "2"])
      const focus = t === "*" ? {} : { focused: t === "-" ? null : targets[Number(t)] }
      const visibility = pick(["reachable", "active", "registered"])
      script.push(`G\t${t}\t${visibility}`)
      log.push(`commands ${keymap.getCommands({ visibility, ...focus }).map((c: any) => c.name).join(" ") || "-"}`)
      const g = getGraphSnapshot(keymap, focus)
      log.push(`graph ${(g.focused as any)?.id ?? "-"} ${show(g.pendingSequence)} ${g.activeKeys.map((k: any) => k.display).join(" ") || "-"}`)
      const all = (list: readonly string[]): string => list.join(",") || "-"
      const pairs = (o: any): string => all(Object.entries(o ?? {}).filter(([k]) => k === "mark" || k === "desc").map(([k, v]) => `${k}=${v}`).sort())
      for (const l of g.layers)
        log.push(`${l.id} ${l.priority} ${(l.target as any)?.id ?? "-"} ${l.targetMode ?? "-"} ${pairs(l.attrs)} ${l.active} ${l.focusActive} ${l.enabled} ${all(l.inactiveReasons)} ${l.rootNodeId} ${all(l.bindingIds)} ${all(l.commandIds)}`)
      for (const c of g.commands)
        log.push(`${c.id} ${c.layerId} ${c.name} ${pairs(c.attrs)} ${(c.target as any)?.id ?? "-"} ${c.active} ${c.reachable} ${c.enabled} ${all(c.inactiveReasons)}`)
      for (const b of g.bindings)
        log.push(`${b.id} ${b.layerId} ${b.bindingIndex} ${b.nodeId ?? "-"} ${all([...b.commandIds].sort())} ${show(b.sequence)} ${pairs(b.attrs)} ${pairs(b.commandAttrs)} ${b.active} ${b.reachable} ${b.enabled} ${b.commandResolved} ${b.shadowed} ${all(b.inactiveReasons)}`)
      for (const n of g.sequenceNodes)
        log.push(`${n.id} ${n.parentId ?? "-"} ${all(n.childIds)} ${all(n.bindingIds)} ${all(n.reachableBindingIds)} ${n.depth} ${show(n.sequence)} ${n.display || "-"} ${n.tokenName ?? "-"} ${n.active} ${n.reachable} ${n.pending} ${n.pendingPath}`)
      flush()
    }
    if (plugins && chance(0.1)) {
      const name = pick(names)
      const [focus, target] = [pick(["0", "1", "2"]), pick(["0", "2"])]
      const active = chance(0.5)
      script.push(`AS\t${name}\t${focus}\t${target}\t${+active}`)
      const options = { focused: targets[Number(focus)], target: targets[Number(target)], payload: { k: "v" } }
      const result = active ? keymap.dispatchCommand(name, options) : keymap.runCommand(name, options)
      log.push(`result ${result.ok ? "ok" : result.reason}`)
      flush()
      await settle()
      script.push("S")
      flush()
    }
  }
}
writeFileSync(`${out}/keymap-script.txt`, script.join("\n") + "\n")
writeFileSync(`${out}/keymap-original.txt`, log.join("\n") + "\n")

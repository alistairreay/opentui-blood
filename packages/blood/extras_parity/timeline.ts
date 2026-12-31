// Writes random timeline scripts and what the original `Timeline` does with them.
// Usage: bun timeline.ts <original packages folder> <output folder> [seed]
import { writeFileSync } from "node:fs"

const [packages, out, seedText] = process.argv.slice(2)
const { Timeline } = await import(`${packages}/core/src/animation/Timeline.ts`)

let seed = Number(seedText ?? 1)
const rand = (): number => {
  seed = (seed * 1103515245 + 12345) % 2147483648
  return seed / 2147483648
}
const int = (low: number, high: number): number => low + Math.floor(rand() * (high - low + 1))
const pick = <T>(list: readonly T[]): T => list[int(0, list.length - 1)]!
const flag = (chance: number): string => (rand() < chance ? "1" : "0")

const eases = [
  "linear", "inQuad", "outQuad", "inOutQuad", "inExpo", "outExpo", "inOutSine", "outBounce", "outElastic", "inBounce",
  "inCirc", "outCirc", "inOutCirc", "inBack", "outBack", "inOutBack",
]

const micro = (value: number): string => String(Math.floor(value * 1e6 + 0.5))
const script: string[] = []
const log: string[] = []

for (let round = 0; round < 1500; round++) {
  script.push("NEW")
  log.push("new")
  const timelines: any[] = []
  const targets: { a: number; b: number }[] = []
  let nextId = 0
  const timelineCount = int(1, 3)
  for (let t = 0; t < timelineCount; t++) {
    const duration = pick([0, 100, 250, 1000])
    const [loop, autoplay, complete, pause] = [flag(0.4), flag(0.8), flag(0.7), flag(0.5)]
    script.push(`T ${duration} ${loop} ${autoplay} ${complete} ${pause}`)
    const timeline = new Timeline({
      duration,
      loop: loop === "1",
      autoplay: autoplay === "1",
      onComplete: complete === "1" ? () => log.push(`tl-complete ${t}`) : undefined,
      onPause: pause === "1" ? () => log.push(`tl-pause ${t}`) : undefined,
    })
    if (autoplay === "1") timeline.play()
    timelines.push(timeline)
  }
  for (let g = 0; g < 2; g++) {
    const target = { a: int(-50, 50), b: int(0, 9) / 10 }
    script.push(`G ${target.a} ${target.b}`)
    targets.push(target)
  }

  const animate = (once: boolean): void => {
    const t = int(0, timelineCount - 1)
    const on = pick([[0], [1], [0, 1]])
    const props: Record<string, number> = pick([{ a: int(-100, 100) }, { b: 1 }, { a: int(0, 9), b: int(0, 9) }])
    const duration = pick([0, 50, 100, 300])
    const ease = pick(eases)
    const repeat = pick(["once", "once", "forever", "2", "3", "1"])
    const loopDelay = pick([0, 0, 20, 50])
    const alternate = flag(0.5)
    const flags = ["s", "u", "l", "c"].filter(() => rand() < 0.6).join("") || "-"
    const start = pick([0, 0, 30, 100, 260])
    const id = nextId++
    script.push(
      `${once ? "O" : "A"} ${t} ${on.join(",")} ${Object.entries(props).map(([k, v]) => `${k}:${v}`).join(",")} ` +
        `${duration} ${ease} ${repeat} ${loopDelay} ${alternate} ${flags} ${start}`,
    )
    const options = {
      ...props,
      duration,
      ease,
      loop: repeat === "once" ? undefined : repeat === "forever" ? true : Number(repeat),
      loopDelay,
      alternate: alternate === "1",
      onStart: flags.includes("s") ? () => log.push(`start ${id}`) : undefined,
      onUpdate: flags.includes("u")
        ? (a: any) => log.push(`update ${id} ${micro(a.progress)} ${micro(a.currentTime)} ${micro(a.deltaTime)}`)
        : undefined,
      onLoop: flags.includes("l") ? () => log.push(`loop ${id}`) : undefined,
      onComplete: flags.includes("c") ? () => log.push(`complete ${id}`) : undefined,
    }
    const objects = on.map((i) => targets[i])
    if (once) timelines[t].once(objects, options)
    else timelines[t].add(objects, options, start)
  }

  for (let k = int(1, 4); k > 0; k--) animate(false)
  if (rand() < 0.5) {
    const t = int(0, timelineCount - 1)
    const start = pick([0, 40, 100])
    const id = nextId++
    script.push(`C ${t} call${id} ${start}`)
    timelines[t].call(() => log.push(`call call${id}`), start)
  }
  for (let t = 1; t < timelineCount; t++) {
    if (rand() < 0.6) {
      const start = pick([0, 30, 120])
      script.push(`S ${t - 1} ${t} ${start}`)
      timelines[t - 1].sync(timelines[t], start)
    }
  }
  for (let step = int(5, 25); step > 0; step--) {
    const what = rand()
    const t = int(0, timelineCount - 1)
    if (what < 0.06) {
      script.push(`P ${t}`)
      timelines[t].play()
    } else if (what < 0.12) {
      script.push(`U ${t}`)
      timelines[t].pause()
    } else if (what < 0.15) {
      script.push(`R ${t}`)
      timelines[t].restart()
    } else if (what < 0.2) {
      animate(true)
    }
    const delta = pick([16, 17, 33.5, 50, 100, 130, 333, 1000])
    script.push(`D ${delta}`)
    for (const timeline of timelines) if (!timeline.synced) timeline.update(delta)
    for (const timeline of timelines) {
      log.push(`t ${micro(timeline.currentTime)} ${timeline.isPlaying} ${timeline.isComplete} ${timeline.items.length}`)
    }
    for (const target of targets) log.push(`v ${micro(target.a)} ${micro(target.b)}`)
  }
}

writeFileSync(`${out}/timeline-script.txt`, script.join("\n") + "\n")
writeFileSync(`${out}/timeline-original.txt`, log.join("\n") + "\n")

const curves: string[] = []
for (const ease of eases) {
  const target = { x: 0 }
  const timeline = new Timeline({ duration: 1000 })
  let progress = 0
  timeline.add(target, { x: 1, duration: 200, ease, onUpdate: (a: any) => void (progress = a.progress) })
  timeline.play()
  timeline.update(0)
  for (let i = 0; i <= 200; i++) {
    if (i > 0) timeline.update(1)
    curves.push(`${ease} ${progress}`)
  }
}
writeFileSync(`${out}/ease-original.txt`, curves.join("\n") + "\n")

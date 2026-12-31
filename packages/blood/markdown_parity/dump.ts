// What the comparison scripts share: the original's packages, a seeded random source and a frame's cells as text.
const from = (name: string): string => import.meta.resolve(name, `file://${process.cwd()}/x`)
export const core = await import(from("@opentui/core"))
export const testing = await import(from("@opentui/core/testing"))

export function random(seed: number) {
  // mulberry32
  const rand = (): number => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const int = (low: number, high: number): number => low + Math.floor(rand() * (high - low + 1))
  const pick = <T>(list: readonly T[]): T => list[int(0, list.length - 1)]!
  return { rand, int, pick, chance: (p: number) => rand() < p }
}

const hex = (c: any): string => {
  const [r, g, b, a] = c.toInts()
  return a === 0 ? "none" : [r, g, b, a].map((v: number) => v.toString(16).padStart(2, "0")).join("")
}
const segmenter = new Intl.Segmenter()

/** Every cell of a frame: its character, colours and attributes. A blank shows no foreground unless it is drawn on. */
export function dump(frame: any): string {
  return frame.lines
    .map((line: any) =>
      line.spans
        .flatMap((span: any) => {
          const attr = span.attributes & 0xff
          return [...segmenter.segment(span.text)].map(({ segment }) =>
            [segment, segment === " " && !(attr & (8 | 32 | 128)) ? "-" : hex(span.fg), hex(span.bg), attr].join("|"),
          )
        })
        .join("\t"),
    )
    .join("\n")
}

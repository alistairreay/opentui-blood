// What the scripts share: numbers from a seed, and a screen written out cell by cell.
import { writeFileSync } from "node:fs"

export function seeded(seedText: string) {
  let state = Number(seedText) * 2654435761 + 1
  const random = () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const below = (n: number) => Math.floor(random() * n)
  return {
    random,
    below,
    chance: (p: number) => random() < p,
    pick: <T>(list: readonly T[]) => list[below(list.length)],
  }
}

export const escape = (s: string) => s.replaceAll("\\", "\\\\").replaceAll("\n", "\\n").replaceAll("\t", "\\t").replaceAll("|", "\\p").replaceAll("\r", "\\r")

const hex = (c: any) => {
  const [r, g, b, a] = c.toInts()
  return a === 0 ? "none" : [r, g, b, a].map((v: number) => v.toString(16).padStart(2, "0")).join("")
}

/** Each row's cells: character, colours and attributes. */
export function cells(captureSpans: () => any, out: string[]) {
  for (const row of captureSpans().lines) {
    const line: string[] = []
    for (const span of row.spans) {
      const [fg, bg, attrs] = [hex(span.fg), hex(span.bg), span.attributes & 255]
      for (const { segment } of new Intl.Segmenter().segment(span.text)) {
        line.push(segment === " " ? ` |-|${bg}|${attrs}` : `${segment}|${fg}|${bg}|${attrs}`)
      }
    }
    out.push(line.join("\t"))
  }
}

export function write(folder: string, name: string, script: string[], result: string[]) {
  writeFileSync(`${folder}/${name}-script.txt`, script.join("\n") + "\n")
  writeFileSync(`${folder}/${name}-original.txt`, result.join("\n") + "\n")
}

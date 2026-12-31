// Encodes random texts with the original encoder and writes every module.
// Usage: bun qrcode.ts <output folder> [seed], from a folder with @opentui/core and @opentui/qrcode 0.9.19 installed.
import { writeFileSync } from "node:fs"

const { QRCode, ErrorCorrectionLevel } = await import(import.meta.resolve("@opentui/qrcode", `file://${process.cwd()}/x`))
const [out, seedText] = process.argv.slice(2)

let seed = Number(seedText ?? 1)
const rand = (): number => {
  seed = (seed * 1103515245 + 12345) % 2147483648
  return seed / 2147483648
}
const int = (low: number, high: number): number => low + Math.floor(rand() * (high - low + 1))
const pick = <T>(list: readonly T[]): T => list[int(0, list.length - 1)]!

const pieces = [
  () => String(int(0, 1e9)),
  () => pick(["HELLO WORLD", "ABC-123", "$%*+", "HTTPS://A.B/C:D"]),
  () => pick(["https://opentui.com/docs?x=1&y=2", "hello, world", "lower case ", "%"]),
  () => pick(["日本語", "点茗", "漢字テスト", "カタカナ"]),
  () => pick(["é", "ü ñ", "£", "¥", "ｱｲｳ"]),
  () => pick(["🚀", "👨‍👩‍👧", "ő"]),
]
const text = (kinds: number, most: number): string => {
  let s = ""
  for (let n = int(0, most); n > 0; n--) s += pieces[int(0, kinds)]!()
  return s
}

const script: string[] = []
const log: string[] = []
const run = (kind: string, value: string, most = 40): void => {
  const level = pick(["L", "M", "Q", "H"])
  const min = pick([1, 1, 1, 5, 9, 10, 27])
  const max = pick([40, 40, 40, 40, min, 12])
  const mask = rand() < 0.3 ? String(int(0, 7)) : "-"
  const [boost, optimize, kanji] = [rand() < 0.7, rand() < 0.8, rand() < 0.5]
  const encoding = pick(["utf8", "utf8", "utf8", "latin1", "sjis"])
  const eci = pick(["auto", "auto", "off", "3", "26", "9999", "123456"])
  const second = kind === "text" && rand() < 0.1 ? pick(["37", "a", "Z"]) : "-"
  const bytes = new TextEncoder().encode(value.slice(0, most * 1000))
  const hex = Buffer.from(bytes).toString("hex")
  script.push([kind, level, min, max, mask, +boost, +optimize, +kanji, encoding, eci, second, hex].join(" "))
  const options = {
    minVersion: min,
    maxVersion: max,
    mask: mask === "-" ? undefined : Number(mask),
    boostEcl: boost,
    optimize,
    kanji,
    byteEncoding: { utf8: "utf-8", latin1: "iso-8859-1", sjis: "shift-jis" }[encoding],
    eciAssignment: eci === "auto" ? undefined : eci === "off" ? null : Number(eci),
    fnc1Second: second === "-" ? undefined : { applicationIndicator: second },
  } as any
  try {
    const ecl = (ErrorCorrectionLevel as any)[level]
    const code =
      kind === "text"
        ? QRCode.encodeText(value, ecl, options)
        : kind === "bytes"
          ? QRCode.encodeBytes(bytes, ecl, options)
          : kind === "eci"
            ? QRCode.encodeEciText(value, ecl, options)
            : QRCode.encodeGs1Text(value, ecl, options)
    let line = `v${code.version} ${code.errorCorrectionLevel} m${code.mask} ${code.symbologyIdentifier} `
    for (const row of code.toMatrix() as boolean[][]) {
      for (let x = 0; x < row.length; x += 16) {
        line += parseInt(row.slice(x, x + 16).map(Number).join(""), 2) + "."
      }
    }
    log.push(line)
  } catch {
    log.push("error")
  }
}

for (let i = 0; i < 600; i++) run("text", text(5, 6))
for (let i = 0; i < 200; i++) run("text", text(3, 12))
for (let i = 0; i < 100; i++) run("text", text(2, 8))
for (let i = 0; i < 40; i++) run("text", text(2, 90))
for (let i = 0; i < 60; i++) run("bytes", text(5, 8))
for (let i = 0; i < 60; i++) run("eci", pick(["plain", "a\\\\b", "\\000026é漢", "x\\000020点", "\\00002", "\\123456q\\000003é"]) + text(1, 3))
for (let i = 0; i < 60; i++) run("gs1", "01" + int(1e6, 9e6) + pick(["", "%10ABC", "%%", "%21lower"]))
// Every version at every level.
for (let v = 1; v <= 40; v++) {
  for (const level of ["L", "M", "Q", "H"]) {
    script.push(`text ${level} ${v} ${v} - 0 1 0 utf8 auto - ${Buffer.from("OpenTUI " + v).toString("hex")}`)
    try {
      const code = QRCode.encodeText("OpenTUI " + v, (ErrorCorrectionLevel as any)[level], { minVersion: v, maxVersion: v, boostEcl: false })
      let line = `v${code.version} ${code.errorCorrectionLevel} m${code.mask} ${code.symbologyIdentifier} `
      for (const row of code.toMatrix() as boolean[][]) {
        for (let x = 0; x < row.length; x += 16) line += parseInt(row.slice(x, x + 16).map(Number).join(""), 2) + "."
      }
      log.push(line)
    } catch {
      log.push("error")
    }
  }
}
writeFileSync(`${out}/qrcode-script.txt`, script.join("\n") + "\n")
writeFileSync(`${out}/qrcode-original.txt`, log.join("\n") + "\n")

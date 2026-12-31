// Runs both sides of the benchmark and prints the results. See README.md.
// Usage: bun run.ts <path to the built Blood binary>
import { statSync } from "node:fs"

const blood = process.argv[2]
if (!blood) throw new Error("usage: bun run.ts <blood-bench-binary>")

const sides = { blood: [blood], original: [process.execPath, `${import.meta.dir}/bench.ts`] }
const sizes = [[80, 24], [200, 60]]
const STARTS = 30

function run(cmd: string[], env: Record<string, string>) {
  const started = Bun.nanoseconds()
  const result = Bun.spawnSync(cmd, { env: { ...process.env, TERM: "xterm-256color", COLORTERM: "truecolor", ...env } })
  const ms = (Bun.nanoseconds() - started) / 1e6
  if (!result.success) throw new Error(`${cmd.join(" ")} failed: ${result.stderr}`)
  return { ms, out: result.stdout.toString(), rss: result.resourceUsage!.maxRSS / 1024 / 1024 }
}

const median = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)]

for (const [cols, rows] of sizes) {
  const env = { BENCH_COLS: String(cols), BENCH_ROWS: String(rows) }
  const dumps = Object.values(sides).map((cmd) => run(cmd, { ...env, BENCH_MODE: "dump" }).out.trimEnd())
  console.log(`\n## ${cols}x${rows} (both draw the same screen: ${dumps[0] === dumps[1] ? "yes" : "NO"})`)
  for (const [name, cmd] of Object.entries(sides)) {
    const frames = run(cmd, { ...env, BENCH_MODE: "frames" })
    const starts = Array.from({ length: STARTS }, () => run(cmd, { ...env, BENCH_MODE: "first" }))
    console.log(`\n${name}`)
    console.log(frames.out.trimEnd())
    console.log(`first_frame_ms=${median(starts.map((s) => s.ms)).toFixed(1)} first_frame_peak_rss_mib=${median(starts.map((s) => s.rss)).toFixed(1)}`)
    console.log(`frames_peak_rss_mib=${frames.rss.toFixed(1)}`)
  }
}
console.log(`\nblood_binary_mib=${(statSync(blood).size / 1024 / 1024).toFixed(2)}`)

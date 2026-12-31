// Times the original on the work `bench.blood` does. Usage: bun bench.ts <original packages folder>
const [packages] = process.argv.slice(2)
const { QRCode, ErrorCorrectionLevel } = await import(`${packages}/qrcode/src/lib/qrcode.ts`)
const { Timeline } = await import(`${packages}/core/src/animation/Timeline.ts`)
const { Keymap } = await import(`${packages}/keymap/src/index.ts`)
const { registerDefaultKeys, registerMetadataFields } = await import(`${packages}/keymap/src/addons/universal/index.ts`)
const { TestKeymapHost } = await import(`${packages}/keymap/src/testing/index.ts`)

const time = (name: string, runs: number, work: (i: number) => void, warm = runs): void => {
  for (let i = 0; i < warm; i++) work(i)
  const start = Bun.nanoseconds()
  for (let i = 0; i < runs; i++) work(i)
  console.log(`${name} ${Math.round((Bun.nanoseconds() - start) / runs)} ns`)
}

time("qr-encode", 300, (i) => QRCode.encodeText(`https://opentui.com/docs?page=${i}`, ErrorCorrectionLevel.M))

const host = new TestKeymapHost()
const keymap = new Keymap(host) as any
registerDefaultKeys(keymap)
registerMetadataFields(keymap)
const letters = "abcdefghijklmnopqrstuvwxyz"
const numbers = Array.from({ length: 244 }, (_, i) => i)
keymap.registerLayer({
  commands: numbers.map((i) => ({ name: `command.${i}`, desc: `Command ${i}`, run() {} })),
  bindings: numbers.map((i) => ({ key: `ctrl+${letters[Math.floor(i / 26)]}${letters[i % 26]}`, cmd: `command.${i}` })),
})
time("keymap-two-key-command", 2000, () => {
  host.press("c", { ctrl: true })
  host.press("d")
})
time("keymap-active-keys", 300, (i) => {
  keymap.setData("n", i)
  keymap.getActiveKeys({ includeBindings: true, includeMetadata: true })
})

const timeline = new Timeline({ duration: 1000, loop: true })
for (let i = 0; i < 100; i++) timeline.add({ x: 0, y: 0 }, { x: 100, y: 50, duration: 900, ease: "outBounce" })
timeline.play()
time("timeline-100-animations", 20000, () => timeline.update(16))

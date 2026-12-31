// The mix of `audio.blood`, made by @opentui/core. Usage: bun audio.ts <three sound files> > mix.f32
import { Audio } from "@opentui/core"
import { writeSync } from "node:fs"

const a = Audio.create({ sampleRate: 48000 })
a.on("error", (error: unknown) => { throw error })
a.startMixer()
const emit = (frames: number, channels: number) => {
  const bytes = Buffer.from(a.mixFrames(frames, channels)!.buffer)
  for (let at = 0; at < bytes.length;) at += writeSync(1, bytes, at)
}
const [one, two, three] = await Promise.all(process.argv.slice(2, 5).map((path) => a.loadSoundFile(path)))
const music = a.group("music")!
const first = a.play(one!, { volume: 0.7, pan: -0.4 })!
emit(5000, 2)
a.play(two!, { volume: 0.5, pan: 0.8, loop: true, groupId: music })
emit(7000, 2)
a.stopVoice(first)
a.setGroupVolume(music, 0.3)
a.play(three!, { volume: 1.5 })
emit(9000, 2)
a.setMasterVolume(0.6)
emit(3000, 1)
emit(60000, 2)
process.exit(0)

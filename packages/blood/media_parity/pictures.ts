// The original side of `pictures.blood`. Usage: bun pictures.ts <dir of PNGs> <out dir>
import { NativeImage, imageInfo } from "@opentui/core"
import { readFileSync, readdirSync, writeFileSync } from "node:fs"
const [dir, out] = process.argv.slice(2)
const kernels = ["default","area","triangle","cubic-bspline","catmull-rom","mitchell","nearest"] as const
for (const f of readdirSync(dir).filter(f=>f.endsWith(".png")).sort()) {
  try {
    const b = readFileSync(`${dir}/${f}`)
    const im = NativeImage.decode(b); const i = imageInfo(b)
    console.log(f, i.width, i.height, i.sourceWidth, i.sourceHeight, i.format, i.colorStatus, i.orientation, i.hasAlpha)
    writeFileSync(`${out}/${f}.rgba`, im.raw().data)
    for (const kernel of kernels) for (const [w,h] of [[20,31],[100,90],[64,17],[40,64]]) writeFileSync(`${out}/${f}.${kernel}.${w}x${h}`, im.resize({width:w,height:h,kernel}).raw("bgra8").data)
  } catch (e) { console.log(f, (e as any).code) }
}
process.exit(0)

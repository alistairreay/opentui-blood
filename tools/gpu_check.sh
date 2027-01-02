#!/bin/sh
# Builds and runs tools/gpu.blood: GPU drawing compared with the software's, pixel by pixel.
# Usage: tools/gpu_check.sh [WIDTH HEIGHT SCALE FRAMES [EFFECT...]]
# Needs Mesa (libEGL, libGLESv2), no GPU and no display.
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
copy=$(mktemp -d)
trap 'rm -rf "$copy"' EXIT
cp -R "$here"/. "$copy"
sed -i 's/entry: "saver.main"/entry: "saver.gpu_check.main"/' "$copy/package.blood"
cat > "$copy/gpu_check.blood" <<'END'
namespace saver.gpu_check

pub fn main() -> u8 needs { std.sys.Host } fails { saver.frame.Fault, std.Malformed, std.Overflow, std.sys.IoError } {
    provide { std.Unsafe, saver.gpu.Gl } { saver.tools.gpu.run(std.os.args())? }
}
END
(cd "$copy" && blood build --release saver.gpu_check.main -o "$copy/check" >&2)
if [ -n "${KEEP:-}" ]; then cp "$copy/check" "$KEEP"; fi
"$copy/check" "$@"

#!/bin/bash
# Builds the screensaver for every machine Omarchy runs on, each with the processor's own flags.
#
#     tools/build-targets.sh [--check] [--out DIRECTORY] [TARGET...]
#
# Targets, all of them by default:
#     ipad3          iPad 3: 32-bit ARMv7, Cortex-A9 with NEON
#     ipad-mini-2    iPad mini 2: 64-bit ARMv8.0, and any other 64-bit ARM
#     mac-arm        Apple silicon Macs: 64-bit ARMv8.2 with LSE atomics and dot product
#     mac-intel      Intel Macs with AVX2: most from 2013 on, but not the 2013 Mac Pro
#     mac-intel-old  older Intel Macs: plain x86-64, so it runs on any of them
#
# --check looks for instructions the processor lacks and runs the program, tools/golden and
# tools/speed: mac-intel on this machine, which has to have AVX2, and the others under qemu. It says
# whether a target works, not how fast it is. All five take about 45 minutes on four cores.
#
# Needs clang and lld, and for another architecture its C library (on Ubuntu libc6-dev-arm64-cross
# with gcc-aarch64-linux-gnu, and libc6-dev-armhf-cross with gcc-arm-linux-gnueabihf).
# BLOOD_CC is passed on, for a clang that needs a --sysroot.
# --check also needs llvm-objdump, readelf and qemu-user(-static).
#
# BLOOD names the compiler, `blood` by default. Only the iPad 3 needs another, because Blood itself
# has no 32-bit ARM: BLOOD_ARMV7 names a build of https://github.com/alistairreay/blood, tag
# v0.0.29-linux-armv7-neon.
set -euo pipefail
cd "$(dirname "$0")/.."

blood=${BLOOD:-blood}
out=build
check=false
targets=()
while (($#)); do
    case $1 in
        --check) check=true ;;
        --out) out=${2:?--out needs a directory}; shift ;;
        -h | --help) sed -n '2,/^set /s/^# \{0,1\}//p' "$0"; exit ;;
        ipad3 | ipad-mini-2 | mac-arm | mac-intel | mac-intel-old) targets+=("$1") ;;
        *) echo "unknown target: $1" >&2; exit 2 ;;
    esac
    shift
done
((${#targets[@]})) || targets=(ipad3 ipad-mini-2 mac-arm mac-intel mac-intel-old)
mkdir -p "$out"
# Neither compiler may fetch another version of itself.
export BLOOD_TOOLCHAIN=local

# Builds the program $2 for the target $1 as $3.
build() {
    case $1 in
        ipad3) "${BLOOD_ARMV7:?names the compiler with 32-bit ARM; see the top of this script}" build --release --target linux-armv7 --cpu cortex-a9 "$2" -o "$3" ;;
        # `generic` is ARMv8.0. Blood's default is ARMv8.2, which the A7 stops at with an
        # illegal instruction.
        ipad-mini-2) BLOOD_CPU=generic "$blood" build --release --target linux-arm64 "$2" -o "$3" ;;
        mac-arm) env -u BLOOD_CPU "$blood" build --release --target linux-arm64 "$2" -o "$3" ;;
        mac-intel) env -u BLOOD_CPU "$blood" build --release --target linux-x64 "$2" -o "$3" ;;
        mac-intel-old) BLOOD_CPU=generic "$blood" build --release --target linux-x64 "$2" -o "$3" ;;
    esac
}

# Runs a program of the target $1 on a processor no newer than the target's.
run() {
    local target=$1 name cpu root
    shift
    case $target in
        ipad3) name=arm cpu=cortex-a9 root=/usr/arm-linux-gnueabihf ;;
        ipad-mini-2) name=aarch64 cpu=cortex-a57 root=/usr/aarch64-linux-gnu ;;
        mac-arm) name=aarch64 cpu=max root=/usr/aarch64-linux-gnu ;;
        mac-intel) "$@"; return ;;
        mac-intel-old) name=x86_64 cpu=Nehalem root=/ ;;
    esac
    local qemu
    qemu=$(command -v "qemu-$name-static" || command -v "qemu-$name") || { echo "no qemu-$name" >&2; return 1; }
    [[ -d $root/lib ]] || root=/
    "$qemu" -cpu "$cpu" -L "$root" "$@"
}

# The instructions of file $2 that the target $1 lacks.
foreign() {
    case $1 in
        # The linker notes what the code was built for; the program itself is stripped, so its
        # constants cannot be told from its code.
        ipad3) readelf -A "$2" | awk '
            /Tag_CPU_arch:/ && $2 != "v7" || /Tag_FP_arch/ && $2 !~ /^VFPv3/ || /Tag_Advanced_SIMD_arch/ && $2 != "NEONv1" || /Tag_DIV_use/' ;;
        # LSE atomics, acquire-load of ARMv8.3, dot product, rounding multiply-add, CRC,
        # half-precision arithmetic.
        ipad-mini-2) llvm-objdump -d --no-show-raw-insn "$2" | awk -F'\t' '
            $2 ~ /^(cas|swp|ldapr|crc32|[su]dot|sqrdml|fjcvt)/ || $2 ~ /^(ld|st)(add|clr|eor|set|[su]max|[su]min)/ ||
            $2 ~ /^f(add|sub|mul|div|ml|max|min|cm|neg|abs|sqrt|rint|madd)/ && $3 ~ /^(h[0-9]|v[0-9]+\.[48]h)/' ;;
        # AVX, FMA, BMI.
        mac-intel-old) llvm-objdump -d --no-show-raw-insn "$2" | awk -F'\t' '
            { split($2, word, " ") } word[1] ~ /^(v[a-z]|andn[lq]$|bextr|bls[irm]|bzhi|mulx|pdep|pext[lq]|rorx|sarx|shlx|shrx)/ && word[1] !~ /^ver[rw]/' ;;
    esac
}

verify() {
    local target=$1 program=$2 tools
    local bad
    bad=$(foreign "$target" "$program")
    if [[ -n $bad ]]; then
        echo "$target: instructions it lacks:" >&2
        head -5 <<<"$bad" >&2
        return 1
    fi
    run "$target" "$program" --headless --cols 128 --rows 48 --frames 300 --effect matrix
    tools=$(mktemp -d)
    for tool in golden speed; do build "$target" "saver.tools.$tool.main" "$tools/$tool"; done
    local good=true
    for size in 100x30 200x50; do
        if run "$target" "$tools/golden" "$size" >"$tools/$size"; then
            echo "$target: golden $size: all $(grep -c ': identical$' "$tools/$size") effects identical to ttfx"
        else
            good=false
            grep -v ': identical$' "$tools/$size" || echo "$target: golden $size did not finish"
        fi
    done
    run "$target" "$tools/speed" 128 48 matrix pour >/dev/null && echo "$target: speed runs" || good=false
    rm -r "$tools"
    $good
}

failed=0
for target in "${targets[@]}"; do
    program=$out/omarchy-screensaver-$target
    # In a subshell, so that a missing compiler leaves the other targets alone.
    (build "$target" saver.main "$program") || { failed=1; continue; }
    if $check; then verify "$target" "$program" || { echo "$target: FAILED"; failed=1; }; fi
done
exit $failed

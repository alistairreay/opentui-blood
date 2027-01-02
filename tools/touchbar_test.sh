#!/bin/bash
# Runs the Touch Bar's whole path, system calls included, against a stand-in for the kernel
# driver (fake_touchbar.c). Needs a C compiler and the kernel's headers; touches no device.
#
#     blood build --release saver.tools.touchbar.main -o /tmp/tb && tools/touchbar_test.sh /tmp/tb
set -u
binary=$(realpath "$1")
here=$(dirname "$(realpath "$0")")
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cc -Wall -Werror -shared -fPIC -o "$work/fake.so" "$here/fake_touchbar.c" -ldl || exit 1

mkdir -p "$work"/{drm,keys,bare,none}/sys/class/drm
mkdir -p "$work"/drm/sys/class/drm/card{0,7}/device "$work/drm/sys/class/drm/card7-USB-1"
echo "DRIVER=i915" >"$work/drm/sys/class/drm/card0/device/uevent"
printf 'DEVTYPE=usb_interface\nDRIVER=appletbdrm\nPRODUCT=5ac/8302/1000\n' >"$work/drm/sys/class/drm/card7/device/uevent"
for at in keys:1:8302 bare:2:8600; do
  IFS=: read -r name configuration product <<<"$at"
  usb=$work/$name/sys/bus/usb/devices/1-1
  mkdir -p "$usb"
  echo 05ac >"$usb/idVendor"; echo "$product" >"$usb/idProduct"; echo "$configuration" >"$usb/bConfigurationValue"
done

failed=0
# expect NAME ROOT EXIT_CODE TEXT
expect() {
  out=$(FAKE=$1 FAKE_OUT=${FAKE_OUT:-} LD_PRELOAD=$work/fake.so "$binary" live 2 "$work/$2" 2>&1)
  code=$?
  if [[ $code == "$3" && $out == *"$4"* ]]; then
    echo "ok   $1: ${out//$'\n'/; }"
  else
    echo "FAIL $1 (exit $code): $out"
    failed=1
  fi
}
FAKE_OUT=${2:-$work/last.ppm} expect normal drm 0 "closed, flips many, early 0, shown 0, left 0+0"
expect previous drm 0 "closed, flips many, early 0, shown 77, left 0+0"
expect slow drm 0 "closed, flips many, early 0, shown 0, left 0+0"
expect unplugged drm 1 "Touch Bar stopped: os error 19"
expect unplugged drm 1 "shown 0, left 0+0"
expect busy drm 1 "another program controls it"
expect busy drm 1 "closed, flips none"
expect denied drm 1 "belongs to the group video"
expect keys keys 1 "built-in key mode"
expect bare bare 1 "no appletbdrm driver runs it"
expect none none 1 "none found"
exit $failed

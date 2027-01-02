#!/bin/bash
# Runs the Touch Bar's T1Bridge path against a stand-in for the service (fake_t1bridge.py).
# Needs Python 3; touches no device and no service.
#
#     blood build --release saver.tools.touchbar.main -o /tmp/tb && tools/t1bridge_test.sh /tmp/tb [PICTURE.ppm]
set -u
binary=$(realpath "$1")
here=$(dirname "$(realpath "$0")")
work=$(mktemp -d)
trap 'kill $(jobs -p) 2>/dev/null; rm -rf "$work"' EXIT
mkdir -p "$work/run/t1bridge"
socket=$work/run/t1bridge/touchbar.sock
failed=0

report() {  # NAME GOOD DETAILS
  if [[ $2 == 1 ]]; then echo "ok   $1: ${3//$'\n'/; }"; else echo "FAIL $1: $3"; failed=1; fi
}

start() {  # MODE
  rm -f "$socket"
  : >"$work/service"
  python3 -I "$here/fake_t1bridge.py" "$socket" "$1" ${2:-} >"$work/service" 2>&1 &
  service=$!
  until grep -q ready "$work/service"; do sleep 0.02; done
}

# expect MODE SECONDS EXIT_CODE CLIENT_SAYS SERVICE_SAYS
expect() {
  start "$1" "${picture:-}"
  client=$("$binary" live "$2" "$work" 2>&1)
  code=$?
  [[ $1 == busy || $1 == silent ]] && kill $service
  wait $service 2>/dev/null
  said=$(grep -v ready "$work/service")
  good=0
  [[ $code == "$3" && $client == *$4* && $said == *$5* && $said != *WRONG* && $said != *Traceback* ]] && good=1
  report "$1" $good "exit $code, $client | $said"
}
picture=${2:-$work/last.ppm}
expect normal 5 0 "slowest tick" "strip dark"
expect slow 2 0 "slowest tick" "strip dark"
expect queue 3 0 "slowest tick" "strip dark"
expect busy 5 1 "another program draws on it" ""
expect silent 5 1 "another program draws on it" ""
expect deny 2 1 "turned us away" ""
expect hangup 3 1 "T1Bridge hung up" "pictures 30"
expect unplugged 3 1 "T1Bridge hung up" "pictures 30"
expect refuse 2 1 "T1Bridge refused: invalid buffer" "pictures 0"
expect garbage 2 1 "does not speak version 1" ""

# A crash: the service must see the connection end by itself.
start normal
"$binary" live 20 "$work" 2>/dev/null &
client=$!
sleep 1
kill -9 $client
wait $client 2>/dev/null
timeout 2 tail --pid=$service -f /dev/null
grep -q "client gone" "$work/service" && good=1 || good=0
report crash $good "$(grep -v ready "$work/service")"

# The socket's file without a service, and no file: then it looks for a display instead.
client=$("$binary" live 1 "$work" 2>&1)
[[ $client == *"T1Bridge: it is not running"* ]] && good=1 || good=0
report stopped $good "$client"
rm -f "$socket"
client=$("$binary" live 1 "$work" 2>&1)
[[ $client == *"none found"* ]] && good=1 || good=0
report absent $good "$client"

# Somebody outside the group t1bridge.
if [[ $(id -u) == 0 ]]; then
  start busy
  chmod 755 "$work" "$work/run"; chmod 750 "$work/run/t1bridge"
  cp "$binary" "$work/tb"; chmod 755 "$work/tb"
  client=$(setpriv --reuid=65534 --regid=65534 --clear-groups "$work/tb" live 1 "$work" 2>&1)
  [[ $client == *"not in its group"* ]] && good=1 || good=0
  report outsider $good "$client"
fi
exit $failed

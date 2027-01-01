# Comparing `animation`, `qrcode` and `keymap` with the originals

Each `.ts` file runs random work through the original code and writes a script and the results. The Blood program
replays the script; its output should be identical.

```bash
blood build extras_parity.main --release -o /tmp/ep         # from packages/blood
P=/path/to/opentui/packages                                 # the original, at 0.9.19
bun extras_parity/timeline.ts $P /tmp 1 && /tmp/ep timeline /tmp/timeline-script.txt | cmp - /tmp/timeline-original.txt
bun extras_parity/keymap.ts $P /tmp 1 && /tmp/ep keymap /tmp/keymap-script.txt | cmp - /tmp/keymap-original.txt
```

With `plugins` as a last word after the seed, and `/tmp/ep plugins` in place of `/tmp/ep keymap`, every hook of the
original's keymap has something to do (`probe.blood` is the same as a `keymap.Plugin`), and the graph snapshot, focus
overrides and failing async commands are compared too. Seeds 1 to 40 matched, about 360,000 lines each.

`qrcode.ts` (every module of 1,280 codes) and `qrview.ts` (every cell of 120 screens) take only the output folder and a
seed. Run them from a folder where `bun add @opentui/core@0.9.19 @opentui/qrcode@0.9.19` was run.

The last number is the seed. On 31 December 2026 all of these matched, for seeds 1, 2, 3 and 11 to 15 (keymap), 1, 5, 6
and 7 (timeline), 1, 7, 21, 22 and 99 (codes), and 1, 2, 3, 21 and 22 (screens). Easing values differ by at most 1.2e-16.

Two things the keymap script avoids: an ex command that no active layer has makes the original recurse until its
stack overflows (it catches that, and only sometimes reports it), and
commands that add or remove layers while a key is dispatched, which the original does not support either.

## Speed

`/tmp/ep bench x` and `bun extras_parity/bench.ts $P`, middle of three runs on a 4-core Intel Xeon 2.10 GHz cloud VM,
Blood 0.0.28 `--release`, Bun 1.4.5:

| Work | Blood | Original |
| --- | --- | --- |
| Encode a 31-character URL | 176 µs | 730 µs |
| Run a two-key command among 244 | 54 µs | 96 µs |
| List the active keys of those 244 | 61 µs | 50 µs |
| Move 100 animations of two values | 3.3 µs | 14.4 µs |

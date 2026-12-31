# Comparing diffs, line numbers and scrollbars with the original

`scenes.ts` builds random diffs, line-number gutters and scrollbars with the original, works them with the wheel, mouse,
keys, resizes and changed options, and writes a script and every cell drawn. The Blood program replays the script.

```bash
blood build diff_parity.main --release -o /tmp/dp           # from packages/blood
P=$PWD/diff_parity                                          # then, where `bun add @opentui/core@0.9.19` was run:
bun $P/scenes.ts /tmp 1 150 && /tmp/dp replay /tmp/diff-script.txt | diff /tmp/diff-original.txt -
bun $P/bench.ts /tmp/big.patch && /tmp/dp bench /tmp/big.patch
```

The numbers after the folder are the seed and how many of each kind to make. On 31 December 2026, seeds 1 to 20 gave
9,220 scenes, of which 9,212 matched at every step. The other eight:

- Four (seeds 3, 11, 16 and 18): a row or column more or less, where the original measures half columns or keeps the
  gutter width of an earlier diff.
- Two (7 and 10): a scroll box's position after a diff in it was replaced.
- One (12): a press that the original never ends, because the button was let go beside the bar.
- One (13): the wheel over a scroll box's own bar also reaches the code under it here.

The scenes leave out what is known to differ: syntax colours, the text cursor's scroll margin, diffs too narrow for any
text, and self-sized split diffs an odd number of columns wide (the original adds blank rows below them).

## Speed

A patch of 200 hunks and 3,202 lines at 120x40 with word wrapping, middle of three runs on a shared 4-core Intel Xeon
2.10 GHz cloud VM, Blood 0.0.28 `--release`, Bun 1.4.5. Neither side highlights.

| Median time | Blood | Original |
| --- | --- | --- |
| Open, unified | 25.4 ms | 19.5 ms |
| Open, split | 35.0 ms | 35.0 ms |
| Redraw, unified | 165 µs | 175 µs |
| Redraw, split | 153 µs | 213 µs |
| Scroll one row, unified | 184 µs | 342 µs |
| Scroll one row, split | 179 µs | 542 µs |
| Drag a scrollbar | 83 µs | 59 µs |

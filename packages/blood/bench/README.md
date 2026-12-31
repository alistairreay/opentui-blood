# Benchmark: Blood port against the original

`main.blood` and `bench.ts` build the same screen (a header, a select, a sticky scroll box of 100 lines and a status
line) and draw it, one with this port and one with `@opentui/core`. `run.ts` checks that both draw the same
characters, then times them.

```bash
blood build bench.main --release -o /tmp/bench-blood        # from packages/blood
mkdir /tmp/bench && cp bench/bench.ts bench/run.ts /tmp/bench/
cd /tmp/bench && bun add @opentui/core@0.9.19 && bun run.ts /tmp/bench-blood
```

## Results

31 December 2026, after porting the rest of the features: 4-core Intel Xeon 2.10 GHz cloud VM, Linux x64, Blood 0.0.28
`--release`, Bun 1.4.5, `@opentui/core` 0.9.19. Frames are drawn to memory, so no terminal's speed is included.

| Median time per frame          | Blood 80x24 | Original 80x24 | Blood 200x60 | Original 200x60 |
| ------------------------------ | ----------- | -------------- | ------------ | --------------- |
| Nothing changed                | 156 µs      | 66 µs          | 333 µs       | 173 µs          |
| One line changed               | 158 µs      | 105-110 µs     | 336 µs       | 234-242 µs      |
| Every cell changed             | 180 µs      | 100-105 µs     | 438 µs       | 313 µs          |

| Cost of running it             | Blood       | Original      |
| ------------------------------ | ----------- | ------------- |
| Launch to first frame, 30 runs | 3 ms        | 135-137 ms    |
| Peak memory                    | 25-32 MiB   | 70-100 MiB    |
| What you ship                  | 0.8 MiB     | Bun (103 MiB) plus 27 MiB of packages |

Why frames are slower here: the port lays out the whole tree every frame, where the original only does so when
something changed, and it copies every cell into the terminal grid each time. Both are the next things to improve.

## The other parts

Each has its own benchmark and notes beside it. Same machine and date; `<` means faster than the original.

| Work                                    | Blood    | Original |    | Details |
| --------------------------------------- | -------- | -------- | -- | ------- |
| Markdown: parse and draw 20 sections    | 3.4 ms   | 16 ms    | <  | [markdown_parity](../markdown_parity/README.md) |
| Markdown: grow one fence to 1,000 lines | 2.2 ms   | 0.9 ms   |    | same |
| Table: make and draw 50 rows of 5       | 1.1 ms   | 1.9 ms   | <  | same |
| Diff: open a 3,202-line patch, unified  | 25 ms    | 16 ms    |    | [diff_parity](../diff_parity/README.md) |
| Diff: scroll one row, split             | 166 µs   | 537 µs   | <  | same |
| Terminal: take in 15 MB of output       | 44 ms    | 108 ms   | <  | [terminal_parity](../terminal_parity/README.md) |
| Keymap: run a two-key command           | 54 µs    | 96 µs    | <  | [extras_parity](../extras_parity/README.md) |
| QR code of a short URL                  | 176 µs   | 730 µs   | <  | same |
| 100 animations, one step                | 3.3 µs   | 14 µs    | <  | same |
| 3D: supersample 200x60 pixels to cells  | 0.64 ms  | 1.07 ms  | <  | [three](../three/README.md) |

Pictures and audio mixing were timed before the last merges: see [media_parity](../media_parity/README.md).

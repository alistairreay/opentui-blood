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

31 December 2026, after speeding up drawing: 4-core Intel Xeon 2.10 GHz cloud VM, Linux x64, Blood 0.0.28
`--release`, Bun 1.4.5, `@opentui/core` 0.9.19. Frames are drawn to memory, so no terminal's speed is included.
Each figure is the middle of three runs.

| Median time per frame           | Blood 80x24 | Original 80x24 |       | Blood 200x60 | Original 200x60 |       |
| ------------------------------- | ----------- | -------------- | ----- | ------------ | --------------- | ----- |
| Nothing changed                 | under 1 µs  | 65 µs          | 65x+  | under 1 µs   | 170 µs          | 170x+ |
| One line changed                | 3 µs        | 90 µs          | 30x   | 4 µs         | 231 µs          | 58x   |
| Log scrolled by a line          | 38 µs       | 117 µs         | 3.1x  | 148 µs       | 355 µs          | 2.4x  |
| A title changed size            | 40 µs       | 90 µs          | 2.3x  | 118 µs       | 224 µs          | 1.9x  |
| Every cell changed (background) | 50 µs       | 96 µs          | 1.9x  | 174 µs       | 312 µs          | 1.8x  |

| Cost of running it             | Blood       | Original      |
| ------------------------------ | ----------- | ------------- |
| Launch to first frame, 30 runs | 3 ms        | 132-138 ms    |
| Peak memory                    | 28-33 MiB   | 70-109 MiB    |
| What you ship                  | 0.8 MiB     | Bun (103 MiB) plus 27 MiB of packages |

## Where the speed comes from

The first two rows are far ahead because the port now redoes only what changed, not because the same work runs that
much faster. `bench.ts` asks the original for a frame each time (`renderOnce`), as `main.blood` does with `frame`.

- **Nothing changed:** `render` returns at once and nothing is copied or encoded.
- **Text that keeps its size:** only that text's rows are repainted and copied to the terminal grid.
- **Text that changes size:** layout runs again for it and its ancestors; other subtrees keep their places.
- **Scrolling, colours, focus:** everything is repainted, without running layout.
- **Anything else** (adding or removing nodes, layout options, input): layout and painting start over, as before.

Every cell changing is the case that gains least. Encoding the frame in Blood's `terminal` package alone takes about
17 µs at 80x24 and 64 µs at 200x60, which is more than a tenth of the original's whole frame.

Blood's `requires` clauses are checked when the program runs, not proved ahead of it. Adding them to the per-cell and
per-row functions made no measurable difference, and neither did `--opt 3` or `--lto thin`.

## The other parts

Each has its own benchmark and notes beside it. Same machine and date, measured before the drawing speed-up; `<` means
faster than the original.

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

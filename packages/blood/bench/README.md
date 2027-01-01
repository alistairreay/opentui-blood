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

After the rest of OpenTUI's features were added (1 January 2027, same machine, middle of three runs):

| Median time per frame           | Blood 80x24 | Original 80x24 |       | Blood 200x60 | Original 200x60 |       |
| ------------------------------- | ----------- | -------------- | ----- | ------------ | --------------- | ----- |
| Nothing changed                 | under 1 µs  | 59 µs          | 59x+  | under 1 µs   | 184 µs          | 184x+ |
| One line changed                | 2 µs        | 77 µs          | 38x   | 3 µs         | 272 µs          | 90x   |
| Log scrolled by a line          | 17 µs       | 104 µs         | 6.1x  | 66 µs        | 361 µs          | 5.5x  |
| A title changed size            | 24 µs       | 78 µs          | 3.2x  | 71 µs        | 251 µs          | 3.5x  |
| Every cell changed (background) | 31 µs       | 74 µs          | 2.4x  | 98 µs        | 283 µs          | 2.9x  |

Launch to first frame is 2 to 3 ms against 123 to 128 ms, and peak memory 28 to 33 MiB against 70 to 111 MiB.

### When the writer was ported

31 December 2026, after porting OpenTUI's terminal writer: 4-core Intel Xeon 2.10 GHz cloud VM, Linux x64, Blood
0.0.28 `--release`, Bun 1.4.5, `@opentui/core` 0.9.19. Frames are drawn to memory, so no terminal's speed is included.
Each figure is the middle of three runs, both sides run one after the other.

| Median time per frame           | Blood 80x24 | Original 80x24 |       | Blood 200x60 | Original 200x60 |       |
| ------------------------------- | ----------- | -------------- | ----- | ------------ | --------------- | ----- |
| Nothing changed                 | under 1 µs  | 50 µs          | 50x+  | under 1 µs   | 138 µs          | 138x+ |
| One line changed                | 2 µs        | 69 µs          | 35x   | 2 µs         | 184 µs          | 92x   |
| Log scrolled by a line          | 17 µs       | 91 µs          | 5.4x  | 57 µs        | 278 µs          | 4.9x  |
| A title changed size            | 22 µs       | 69 µs          | 3.1x  | 60 µs        | 184 µs          | 3.1x  |
| Every cell changed (background) | 30 µs       | 77 µs          | 2.6x  | 86 µs        | 254 µs          | 3.0x  |

The writer on its own, against the previous commit on the same machine:

| Median time per frame  | Before 80x24 | After | Before 200x60 | After |
| ---------------------- | ------------ | ----- | ------------- | ----- |
| Log scrolled by a line | 29 µs        | 17 µs | 112 µs        | 57 µs |
| A title changed size   | 30 µs        | 22 µs | 87 µs         | 60 µs |
| Every cell changed     | 37 µs        | 30 µs | 128 µs        | 86 µs |

| Cost of running it             | Blood       | Original      |
| ------------------------------ | ----------- | ------------- |
| Launch to first frame, 30 runs | 2 ms        | 109-116 ms    |
| Peak memory                    | 25-32 MiB   | 70-109 MiB    |
| What you ship                  | 0.8 MiB     | Bun (103 MiB) plus 27 MiB of packages |

## Where the speed comes from

The first two rows are far ahead because the port now redoes only what changed, not because the same work runs that
much faster. `bench.ts` asks the original for a frame each time (`renderOnce`), as `main.blood` does with `frame`.

- **Nothing changed:** `render` returns at once and nothing is copied or encoded.
- **Text that keeps its size:** only that text's rows are repainted and compared.
- **Text that changes size:** layout runs again for it and its ancestors; other subtrees keep their places.
- **Scrolling, colours, focus:** everything is repainted, without running layout.
- **Anything else** (adding or removing nodes, layout options, input): layout and painting start over, as before.

Truecolour full-screen frames are written by `opentui/output.blood`, after OpenTUI's own renderer: it compares the
buffer with what the terminal shows and writes the difference. Terminals with fewer colours, the split footer and
explicit-width mode still go through Blood's `terminal` package, and are slower (every cell changed, 80x24 in 256
colours: 37 µs). Like OpenTUI, the writer does not scroll the terminal itself, so rows that move are written again.

Every cell changing is the case that gains least: painting and writing a frame are each about half of it.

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

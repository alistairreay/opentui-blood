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

31 December 2026: 4-core Intel Xeon 2.10 GHz cloud VM, Linux x64, Blood 0.0.28 `--release`, Bun 1.4.5,
`@opentui/core` 0.9.19. Frames are drawn to memory, so no terminal's speed is included.

| Median time per frame          | Blood 80x24 | Original 80x24 | Blood 200x60 | Original 200x60 |
| ------------------------------ | ----------- | -------------- | ------------ | --------------- |
| Nothing changed                | 147 µs      | 69 µs          | 363 µs       | 176 µs          |
| One line changed               | 150 µs      | 146 µs         | 369 µs       | 238 µs          |
| Every cell changed             | 172 µs      | 105 µs         | 456 µs       | 315 µs          |

| Cost of running it             | Blood       | Original      |
| ------------------------------ | ----------- | ------------- |
| Launch to first frame, 30 runs | 3-4 ms      | 138-140 ms    |
| Peak memory                    | 27-32 MiB   | 70-99 MiB     |
| What you ship                  | 0.7 MiB     | Bun (103 MiB) plus 27 MiB of packages |

Why frames are slower here: the port lays out the whole tree every frame, where the original only does so when
something changed, and it copies every cell into the terminal grid each time. Both are the next things to improve.

# Text tables and Markdown against the original

The `.ts` files draw with `@opentui/core` and write what they drew and a script; `main.blood` draws from the script. The
two outputs hold every cell (character, colours, attributes) and should be identical.

```bash
blood build markdown_parity.main --release -o /tmp/mp       # from packages/blood
P=$PWD/markdown_parity
R=/path/to/opentui/packages/core/src/renderables            # for the conformance files
mkdir /tmp/md && cd /tmp/md && bun add @opentui/core@0.9.19

bun $P/tables.ts /tmp/md 1 600                              # a seed and how many random tables
/tmp/mp tables tables-script.json | diff tables-original.txt -

bun $P/docs.ts /tmp/md $R/markdown.conformance.json         # or random ones: add a seed and a count
/tmp/mp docs docs-script.json | diff docs-original.txt -

bun $P/ops.ts /tmp/md 1 60                                  # a seed and how many sessions
/tmp/mp ops ops-script.json | diff ops-original.txt -

/tmp/mp corpus $R/markdown.conformance.json                 # the file's own expected frames
/tmp/mp tasks $R/markdown-task-markers.conformance.json
```

31 December 2026:

- Tables: 1,800 random tables (seeds 1 to 3), all identical.
- The conformance file's documents, whole and streamed: 19,620 frames, 48 different. All 48 are in the middle of a
  stream (link definitions in quotes, spacing of lists); every finished document is identical.
- 300 random documents (seed 21): 4,326 frames, 29 different, in blank lines only (see `../markdown/README.md`).
- Sessions of `ops.ts` (inline hooks, filters, click targets, block renderers, options changed along the way), seeds 21 to
  23 with 100 each: 12,216 steps, 193 different, in 20 of the 300 sessions. Most come from a last line that is not decided
  yet, from streaming switched on again, or from renderers the original did not ask again or whose old nodes it kept. The
  original also stops with an error in about one session of 100; those end there.
- The expected frames: 159 frames, 59 styled frames and 8 task frames, 0 wrong. Frames that the file marks as failing
  in the original's own text renderable are left out.

`python`, `rust` and `sh` blocks are compared as plain text, because only Blood's highlighter knows them.

## Benchmark

`/tmp/mp bench` and `bun $P/bench.ts`, on a 4-core Intel Xeon 2.10 GHz cloud VM, Blood 0.0.28 `--release`, Bun 1.4.5.
Medians, screen of 100x60; ranges are over repeated runs, on a VM that other work shared.

| Work                                             | Blood       | Original     |
| ------------------------------------------------ | ----------- | ------------ |
| Markdown: parse and draw 20 sections             | 1.7-3.2 ms  | 15.4-20.6 ms |
| Markdown: append 8 characters and draw           | 0.24-0.47 ms | 0.42-0.48 ms |
| Markdown: append a line to a fence of 900 to 1,000 | 2.3-2.4 ms | 0.88-0.95 ms |
| Table: make and draw 50 rows of 5                | 1.0-1.1 ms  | 1.8-1.9 ms   |
| Table: change one cell and draw                  | 0.21-0.27 ms | 0.49-0.87 ms |

Growing one long fence is slower here because the last block is read again whole for each piece.

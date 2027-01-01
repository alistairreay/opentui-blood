# Reference data from ttfx

Copied from [ttfx](https://github.com/omacom/ttfx) 0.5.1, MIT licence (`licenses/ttfx.txt`).

| File | From | What it is |
|---|---|---|
| `easing_goldens.bin` | `tests/fixtures/` | every easing function at 1001 points, as little-endian doubles, made with CPython |
| `geometry_goldens.txt`, `graphics_goldens.txt` | `tests/fixtures/` | circles, curves, lengths, gradients, made with CPython |
| `engine_traces.txt` | `tests/fixtures/` | six small scenarios with every event and the state after every tick, made with the Python original |
| `stream_hashes.txt` | `docs/benchmarks/2026-09-21.csv`, the `glibc-*-rgb` rows | terminal size, effect, length and SHA-256 of ttfx's complete output for seed 1 |

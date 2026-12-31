# Parity of `post` and `three` with the original

`main.blood` and `cases.ts` run the same cases and print the results; `compare.py` counts the rows that differ.

```bash
blood build parity3d.main --release -o /tmp/p3d                              # from packages/blood
mkdir /tmp/three && cp parity3d/cases.ts /tmp/three/
cd /tmp/three && bun add @opentui/core@0.9.19 three@0.177.0
bun cases.ts pixels > original.txt && /tmp/p3d pixels > blood.txt
python3 .../parity3d/compare.py original.txt blood.txt                       # also: filters, geometry, cells
```

| Group      | Compared with                                                                        | Result, 31 December 2026 |
| ---------- | ------------------------------------------------------------------------------------ | ------------------------ |
| `filters`  | `@opentui/core`'s filters and effects, with the same random numbers                    | all 19 cases identical   |
| `geometry` | three.js's box, plane and sphere                                                     | identical to 0.001       |
| `cells`    | `drawSuperSampleBuffer`, and the compute shader's steps rewritten in JavaScript        | identical                |
| `pixels`   | Six scenes: rays cast by three.js, lit with its Lambert and Phong formulas in `cases.ts` | 3 of 36,864 pixels differ by more than 2/255, all in `lights` |

`pixels` is not a comparison with WebGPU output, which needs a GPU: three.js supplies the shapes, cameras and hits, and
`cases.ts` the lighting. `/tmp/p3d png lights > lights.png` draws a scene as a picture.

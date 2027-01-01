# Parity of the newer parts of `three` with three.js

`main.blood` and `cases.ts` run the same cases and print the results; `../parity3d/compare.py` counts the rows that differ.

```bash
blood build parity3d_more.main --release -o /tmp/p3m                         # from packages/blood
mkdir /tmp/more && cp parity3d_more/cases.ts /tmp/more/
cd /tmp/more && bun add three@0.177.0
bun cases.ts pixels > original.txt && /tmp/p3m pixels > blood.txt            # also: shapes
python3 .../parity3d/compare.py original.txt blood.txt
bun cases.ts files .../parity3d_more/fixtures > original.txt && /tmp/p3m files .../parity3d_more/fixtures > blood.txt
```

| Group    | Compared with                                                                            | Result                             |
| -------- | ---------------------------------------------------------------------------------------- | ---------------------------------- |
| `shapes` | three.js's cylinder, cone, torus, teapot, extrusions, edges and wireframe                  | identical to 0.001                 |
| `files`  | its glTF loader with animation and bones at four times, and its OBJ, MTL and STL loaders   | identical to 0.001, colours to 0.002 |
| `pixels` | Ten scenes: rays cast by three.js, shaded in `cases.ts` with its node materials' formulas | 70 of 61,440 pixels differ by more than 2/255 |

The pixels that differ lie on the edges of faces, texels and shadows. Front and back of an extrusion are cut into other
triangles than three.js cuts them into, so those are compared by area and volume. Shadows are compared with rays cast to each
light, without softening.

`pixels` is not a comparison with WebGPU output, which needs a GPU. `bun fixtures.ts` makes the files in `fixtures/`, and
`/tmp/p3m png shadow > shadow.png` draws a scene as a picture.

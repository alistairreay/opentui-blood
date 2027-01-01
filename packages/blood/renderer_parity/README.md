# renderer_parity

Compares renderer features with the original, `@opentui/core`.

**Split footer** (`footer.blood`, `footer.ts`): both programs run the same script (prints, scrollback surfaces, footer
heights, terminal resizes, replays, quitting) in tmux, and `footer.py` compares the screen, the scrollback and the
colours after each step.

```bash
blood build renderer_parity.main --release -o /tmp/parity/bin
cp renderer_parity/*.ts <a folder where bun finds @opentui/core>
python3 renderer_parity/footer.py /tmp/parity/bin <that folder>
```

One difference is meant: when the shell's prompt is on the terminal's last row, the original draws the footer over the line
above it, and that line is lost. This port scrolls it up first.

**Extmarks** (`extmarks.blood`, `extmarks.ts`): random edits, moves, undo and redo in a textarea with marks.

```bash
bun extmarks.ts make <seed> <count> > /tmp/parity/marks.txt
bun extmarks.ts /tmp/parity/marks.txt
PARITY=extmarks EXTMARKS=/tmp/parity/marks.txt /tmp/parity/bin
```

Both print the text, cursor and marks after every step; compare the two outputs.

**Drawing** (`drawing.blood`, `drawing.ts`): 500 random pictures of fitted text, grids, boxes, shades, pixels, packed
cells and buffers over buffers, under clips and opacities.

```bash
bun drawing.ts 500 > /tmp/parity/original.txt
PARITY=drawing /tmp/parity/bin > /tmp/parity/blood.txt
```

Of the 4,000 rows 12 differ, in two ways that are meant: the original draws text on a solid background at full strength
whatever the opacity, and leaves a wide character that is cut by the clip out where the port puts a space.

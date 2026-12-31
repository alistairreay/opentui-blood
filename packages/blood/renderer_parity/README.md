# renderer_parity

Compares two renderer features with the original, `@opentui/core`.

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

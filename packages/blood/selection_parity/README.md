# Comparing selection and the console with the original

`selection.ts` lays out random texts, code, fonts, text fields and scroll boxes with `@opentui/core`, presses, drags, clicks
and types over them, and writes the script and what came of each step: the selected text, the event, the cursor and every
cell. `console.ts` does the same for the console overlay. `main.blood` replays a script.

```bash
blood build selection_parity.main -o /tmp/sp                # from packages/blood
mkdir /tmp/parity && cp selection_parity/*.ts /tmp/parity/
cd /tmp/parity && bun add @opentui/core@0.9.19
bun selection.ts /tmp 1 200 && /tmp/sp /tmp/selection-script.txt | diff /tmp/selection-original.txt -
bun console.ts /tmp 1 60 && /tmp/sp /tmp/console-script.txt | diff /tmp/console-original.txt -
```

The number after the folder is the seed. `tables` after the number of scenes adds text tables: of 1,200 such scenes, 3
differ, two of them by hanging spaces at the end of a right-aligned cell that wraps.

Over seeds 1 to 12, 2,400 screens of `selection.ts` match to the last cell except two: a selection with Shift+Home from a cursor
that was out of view. The 1,200 sessions of `console.ts` over seeds 1 to 20 all matched on 31 December 2026.

Where they differ:

- Flexbox sizes of some nested rows.
- The scripts leave out see-through text colours for a selected ASCII font.

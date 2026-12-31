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

The number after the folder is the seed.

On 31 December 2026, over seeds 1 to 20: 4,000 screens of `selection.ts` (62,590 steps) matched to the last cell except 38,
which differ as listed below; 1,200 sessions of `console.ts` all matched.

Where they differ:

- Extending a selection with Shift while a text field's cursor is out of view: the original takes the cursor's place on
  screen, so it can select text in the neighbouring renderables, or miss part of the field. The port stays inside the field.
- Twice in those runs, typing over a selection scrolled a text field one row further than the original does.
- About half of the 38 differ before anything is selected: flexbox sizes of some nested rows, and truncation at a wide
  character or tab.
- The scripts leave out double spaces and runs of CJK characters, which `opentui` wraps differently from the original, and
  see-through text colours for a selected ASCII font.

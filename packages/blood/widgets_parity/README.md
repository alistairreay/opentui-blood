# Comparing scroll boxes, text, text fields, lists and tables with the original

Each `.ts` script builds random screens with `@opentui/core`, changes them in random ways, and writes what it did and what
came of each step: the cells, the sizes, the cursor, the text and the events. `main.blood` replays the script.

```bash
blood build widgets_parity.main -o /tmp/wp                # from packages/blood
mkdir /tmp/parity && cp widgets_parity/*.ts /tmp/parity/
cd /tmp/parity && bun add @opentui/core@0.9.19
bun scroll.ts /tmp 1 200 && /tmp/wp scroll /tmp/scroll-script.txt | diff /tmp/scroll-original.txt -
bun text.ts /tmp 1 100 && /tmp/wp text /tmp/text-script.txt | diff /tmp/text-original.txt -
bun lists.ts /tmp 1 200 && /tmp/wp lists /tmp/lists-script.txt | diff /tmp/lists-original.txt -     # selects, sliders, fonts
bun tables.ts /tmp 1 200 && /tmp/wp tables /tmp/tables-script.txt | diff /tmp/tables-original.txt -  # selecting in tables
bun editor.ts /tmp 1 150 && /tmp/wp editor /tmp/editor-script.txt | diff /tmp/editor-original.txt -
```

The number after the folder is the seed, and the one after that how many scenes.

Where they differ:

- `scroll`: the original holds back the change event of a scroll box that is out of view until it shows. The port tells at once.
- `editor`, in about one scene in 150: a selection made with Shift, or a wheel turn, from a cursor that the view had already
  left; a wrap mode that changed after a wheel turn. The scripts leave out what the original does by accident: a cursor in the
  middle of a tab, a placeholder that can be selected, an app's range that stays over text that is gone, text that wraps
  while still scrolled sideways, and text inserted from code after a click, which can leave the view.
- `text` leaves out styles that the original keeps for the wrong text: those of a cleared buffer, and of one whose tab width
  changes. Apart from those, about one scene in 300 differs.
- The port tells of a cursor that the mouse, or going up and down, moved. The original does not.

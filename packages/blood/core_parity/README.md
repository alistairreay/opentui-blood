# Wrapping and layout, case by case

`wrap.ts` lays out random texts with `@opentui/core` (words, double spaces, tabs, CJK, emoji, zero-width characters; wrapped
by word or character, or cut with an ellipsis) and writes each case with the screen it made. `main.blood` repeats the script.

```bash
blood build core_parity.main -o /tmp/cp                # from packages/blood
mkdir /tmp/parity && cp core_parity/*.ts /tmp/parity/
cd /tmp/parity && bun add @opentui/core@0.9.19
bun wrap.ts /tmp 1 6000 && /tmp/cp /tmp/wrap-script.txt | diff /tmp/wrap-original.txt -
```

The number after the folder is the seed. Over seeds 2 to 14 all 78,000 screens match.

## Layout

`yoga.ts` does the same with the original's `yoga.js` module and random trees of boxes: it lays each tree out, changes a
style, a child or a measured size, and lays it out again. `yoga_record.ts` writes down the calls and every computed place.

```sh
bun yoga.ts /tmp/parity 1 4000
```

`main.blood` repeats the lines `yoga|<calls>` of a script and prints the places. 64,000 trees (seeds 1 to 16) come out
the same, but for boxes with `space-around` and no child in the flow: Yoga divides by zero there and answers infinity.

`yoga_tests.blood` holds Yoga's own 543 layout tests, run once through `yoga_record.ts` with the original and written by
`yoga_upstream.py`.

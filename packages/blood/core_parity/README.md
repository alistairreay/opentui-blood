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

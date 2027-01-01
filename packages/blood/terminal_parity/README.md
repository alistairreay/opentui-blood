# Embedded terminal parity

`cases.txt` holds byte streams, keys, pastes, mouse events and queries. `main.blood` runs them through this port and
`cases.ts` through `@opentui/core`, and both print the result.

```bash
blood run terminal_parity.main terminal_parity/cases.txt > /tmp/blood.txt     # from packages/blood
cp terminal_parity/cases.ts /tmp/parity/                                      # a folder with @opentui/core@0.9.19
(cd /tmp/parity && bun cases.ts "$OLDPWD/terminal_parity/cases.txt") > /tmp/original.txt
diff /tmp/original.txt /tmp/blood.txt
```

`keys.cases` has the keypad, F13 to F27, locks and modifiers in five keyboard modes. Of its 350 lines 6 differ, all in
Kitty's fullest mode: default event types left out, and the optional second character of keypad keys with modifiers.

Known differences, all from the emulators: a lone regional indicator is one column here and two in Ghostty; Kitty's
report of a plain arrow key omits a default event type; a CRLF paste sends one return; the version in the DA2 answer.
The script's cell dump also groups emoji that share a cluster, which shows as moved cells on two lines.

`bench` in place of the file times both. On the Linux x64 machine this was written on:

| | this port | original |
|---|---|---|
| Take in 15 MB of coloured output | 48–68 ms | 113–176 ms |
| 1000 full redraws at 120 by 40 | 266–285 ms | 474–521 ms |

# Parity with the original

`scenes.blood` and `scenes.ts` build the same scenes, one with this port and one with `@opentui/core`, and print
every cell (character, foreground, background, attributes). The two outputs should be identical.

```bash
blood run parity.main > /tmp/blood.txt                      # from packages/blood
mkdir /tmp/parity && cp parity/scenes.ts /tmp/parity/
cd /tmp/parity && bun add @opentui/core@0.9.19 && bun scenes.ts > original.txt
diff original.txt /tmp/blood.txt
```

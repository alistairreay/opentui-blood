# Media parity with the original

`images` draws the pictures in `images/fixtures` as blocks and prints every cell. `audio` mixes three sound files with
changing volumes, pans and groups and writes the samples. Both sides do the same.

```bash
blood run media_parity.images.main > /tmp/blood.txt         # from packages/blood
blood build media_parity.audio.main -o /tmp/mix && /tmp/mix a.wav b.mp3 c.flac > /tmp/blood.f32
mkdir /tmp/media && cp media_parity/*.ts /tmp/media/
cd /tmp/media && bun add @opentui/core@0.9.19
bun images.ts <path to packages/blood>/images/fixtures > original.txt && diff original.txt /tmp/blood.txt
bun audio.ts a.wav b.mp3 c.flac > original.f32 && cmp original.f32 /tmp/blood.f32
```

31 December 2026: PNG, WebP and GIF pictures match in every cell. JPEG pictures differ by a few levels in some cells,
because the two sides use different JPEG decoders.

`pictures` compares everything else pictures do, on files that `profiles.py` makes:

```bash
python3 media_parity/profiles.py /tmp/profiles               # PNG files with colour profiles; needs Pillow and Little CMS
blood run media_parity.pictures.main -- /tmp/profiles /tmp/mine
(cd /tmp/media && bun pictures.ts /tmp/profiles /tmp/theirs)
```

31 December 2026: what `picture_info` says and the error codes are the same for all 16 files. All resize kernels are within 1
level of 255, `.Nearest` exact. Matrix and grey profiles are within 1 level. Lookup-table profiles are mostly within 2; a few
colours outside sRGB differ by up to 20, where Little CMS first reduces the profile to a coarser table of its own.

`terminal.py` stands in for a terminal: it runs an app, answers its start-up questions as Kitty, a Sixel terminal or
neither, and rebuilds the picture from the bytes the app writes.

## Speed

`bench.blood` (built with `--release`) and `bench.ts` time the same work. Median times on 31 December 2026 on a 4-core
cloud VM, Blood 0.0.28 against `@opentui/core` 0.9.19 on Bun 1.4.5, two runs:

| Work                                         | Blood          | Original       |
| -------------------------------------------- | -------------- | -------------- |
| Decode a 1920x1080 PNG                       | 5.9-6.1 ms     | 19.5-27.6 ms   |
| Decode a 1920x1080 JPEG                      | 4.7 ms         | 13.3-19.2 ms   |
| New 640x360 picture as blocks, 80x24         | 0.26-0.40 ms   | 0.68-0.69 ms   |
| New 640x360 picture as blocks, 200x60        | 1.3 ms         | 2.4-2.5 ms     |
| Mix 10 ms of 32 voices                       | 13 us          | 14 us          |

The original's decode time includes copying the pixels out to JavaScript.

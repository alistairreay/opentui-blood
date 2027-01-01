# Images

`opentui.images` shows pictures in an OpenTUI for Blood app: with Kitty graphics or Sixel where the terminal has
them, and as quadrant blocks everywhere else.

```blood
let images = opentui.images.Images.new()
let photo = images.image(mut ui, ui.root(), .{ fit: .Cover, layout: .{ flex_grow: 1.0 } })
images.load(photo, "photo.jpg")?
let _ = opentui.run(mut ui, .{}) { mut ui, ev =>
    let quit = ev is .Key(key) && key.name == "q"
    if quit { images.close(mut ui) } else { images.sync(mut ui) }
    if quit { .Quit } else { .Continue }
}
```

- Call `sync` last in every event handler: it finds where layout put each picture and queues what the terminal needs.
- `fit` is `.Fit`, `.Cover` or `.Fill`; `crop` shows a part. `protocol` is `.Auto`, `.Kitty`, `.Sixel` or `.Blocks`, and
  `OPENTUI_IMAGE_PROTOCOL` sets what `.Auto` means.
- Text and boxes may lie over a picture in every protocol.
- `Picture` decodes PNG, JPEG, WebP, GIF, BMP, QOI, PPM, TGA and TIFF, applies EXIF orientation, and has `resize`,
  `extract`, `extend`, `rotate`, `flip`, `flop`, `composite` and `encode_png`.

`blood run gallery.main -- photo.png` is an example.

## How Kitty pictures reach the terminal

For a terminal on the same machine, pixels go through POSIX shared memory (`t=s`), so about 200 bytes cross the pty
for each picture instead of megabytes. The original OpenTUI does not use shared memory; its nearest thing is a
temporary file, which is here too.

`ui.set_image_transport` takes `.Auto` (the start: shared memory where it works, else the escape codes), `.Raw`,
`.Zlib`, `.File` or `.SharedMemory`, and `ui.image_transport_status()` says what happened.

- The terminal is asked once whether it can read an object. Until it says yes, and whenever it cannot, the pixels go in
  the escape codes. An upload it reports as failed is sent again that way.
- `.Auto` does not ask over SSH, and nothing asks inside tmux, screen or Zellij.
- `run` and `opentui.Live` need no change. A program with its own transport calls `ui.set_local_terminal(true)` and
  writes what `ui.take_raw_local()` returns; `ui.take_raw()` keeps everything in the escape codes.
- Objects the terminal never reads are removed after five seconds, and when `run` ends.

Measured in Kitty 0.32.2 on Linux x64 under Xvfb with software rendering and its repaint and input delays turned down,
142x44 cells, median of 60 new pictures, from
`sync` until the terminal answers a question sent after the picture. Software rendering puts a floor of about 28 ms
under every number.

| Picture | `.Raw` | `.Zlib` | `.File` | `.SharedMemory` |
| --- | --- | --- | --- | --- |
| 320x240 | 33 ms | 34 ms | 28 ms | 29 ms |
| 640x480 | 55 ms | 57 ms | 28 ms | 27 ms |
| 1280x720 | 95 ms | 121 ms | 31 ms | 30 ms |
| 1920x1080 | 214 ms | 260 ms | 34 ms | 39 ms |

Run `blood run bench_images.main -- shm 1920 1080 60 out.txt` inside your terminal to measure your own.

macOS: the code compiles for it, but it has only been run on Linux. Windows is not supported; pictures go in the escape
codes.

Different from the original: colour profiles are not applied, only the first frame of an animation shows, `load` takes
a path and not a URL, and the `cubic-bspline` and `mitchell` kernels are missing. In tmux pictures are blocks, as in
the original, unless Sixel is forced.

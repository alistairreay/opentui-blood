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

- `picture_info` reads a file's size, format, orientation and whether it has transparency or a profile without decoding it.
- `Picture.from_pixels`, `copy_to` and `raw` take and give RGBA or BGRA with any stride. `PicturePool` lends buffers for
  pictures that change all the time. `Images.exchange` shows a picture and returns the one before, for such a pool.
- `resize` has the kernels `.Area`, `.Triangle`, `.CubicBSpline`, `.CatmullRom`, `.Mitchell`, `.Nearest` and `.Lanczos`.
- PNG colour profiles (`iCCP`) are applied: matrix, grey and lookup-table ones, in Blood, without Little CMS. As in the
  original, `gAMA` or `cHRM` values other than sRGB's with no profile are refused.
- The opacity of a picture's renderable and of every one around it fades it in each protocol.

`blood run gallery.main -- photo.png` is an example.

## Above a split footer

`Images.commit_rows` sends the rows of a `Ui.scrollback_surface` to the scrollback with the pictures in them, which then
scroll away with the text. They go as the terminal's own, whole and in the escape codes, or as blocks where only part of one
is sent, it is higher than the rows above the footer, or something lies over it. Pictures in the footer itself follow it when
it moves, as long as `sync` runs on `Event.Graphics` too. `blood run footer_pictures.main` shows both.

## Loading without waiting

`Images.set_source` takes a path, bytes, or an `http:`, `https:`, `file:` or `data:` URL. The picture before stays until the new
one is there.

```blood
images.set_source(photo, .Url("https://example.com/photo.jpg"))
// then on every event or tick:
for e in images.poll_loads() {
    match e { .Loaded { .. } => {}, .Failed { error, .. } => status = error.code() }
}
```

`LoadError.code` gives the names the original uses, such as `http-status` or `malformed-data`. `cancel_load` gives up. URLs need a
`Fetcher`: see [`fetch_http/`](../fetch_http/README.md), **whose HTTPS is early pre-alpha**, or provide `opentui.fetch.Offline`.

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

Different from the original: in tmux pictures are blocks, as in the original, unless Sixel is forced. `blob:` URLs are not
supported. A PNG with a colour profile goes to Kitty as corrected pixels; the original also sends pixels then.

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

Different from the original: colour profiles are not applied, only the first frame of an animation shows, `load` takes
a path and not a URL, the `cubic-bspline` and `mitchell` kernels are missing, and Kitty gets PNG or raw pixels but not
files or zlib. In tmux pictures are blocks, as in the original, unless Sixel is forced.

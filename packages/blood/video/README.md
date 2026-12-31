# Video

`opentui.video` plays video files, with sound, in an OpenTUI for Blood app. **It needs `ffmpeg` and `ffprobe`** on the
`PATH`, and what [audio](../audio/README.md) needs for sound. Without a sound device it plays silently.

See `examples/cinema`: `blood run cinema.main -- clip.mp4`.

- Give `opentui.run` a `tick_ms` of 10 to 16. In the event handler call `Video.update`, then `Images.sync`.
- `play`, `pause`, `toggle`, `seek_ms`, `seek_by_ms`, `set_loop`, `set_muted`, `set_volume`, `set_max_fps` and
  `set_av_sync_offset_ms` do what they do in the original; `update` returns `.Ended` and `.Failed` in place of callbacks.
- The sound's clock picks the frame. Late frames are skipped, and frames are decoded smaller while the terminal cannot
  keep up.
- `close` a `Video` when done; the compiler insists, since it holds processes.

The original decodes in its own process with FFmpeg's libraries, so its seeks are quicker, and it only opens MP4 files
with H.264 and AAC. This one opens whatever your ffmpeg does.

# Audio

`opentui.audio` plays WAV, MP3 and FLAC with volumes, pans, groups and streams, mixed by the same
[miniaudio](https://miniaud.io) engine the original uses.

```blood
provide { opentui.Live, opentui.audio.Mixer } {
    let audio = opentui.audio.Audio.open(.{ auto_start: true })?
    let effects = audio.group("effects")?
    let clap = audio.load_sound_file("clap.wav")?
    let voice = audio.play(clap, .{ volume: 0.8, pan: -0.5, group: effects })?
    audio.set_group_volume(effects, 0.5)?
}
```

**It needs** a C compiler to build. To play it needs PulseAudio, PipeWire's Pulse server or ALSA on Linux and nothing
more on macOS or Windows. Without a sound device `start` fails with `.Device`; `start_mixer` and `mix` still work.

Also here: `open_stream` for MP3, FLAC or raw samples that arrive bit by bit, `devices` and `select_device`, recording
with `start_capture`, `enable_tap` and `disable_tap` for meters, `take_events` for devices that start and stop, and
`encode_wav`. `blood run jukebox.main -- song.mp3` is an example.

## Streams from the network

```blood
let player = audio.play_stream_url("https://station.example/live", .{ reconnect: .Some(.{ retry_on_end: true }) })?
// on every tick:
for e in player.poll(audio) { match e { .Metadata { metadata } => ..., .Reconnecting { .. } => ..., .Failed { error } => ..., _ => {} } }
```

- URLs need an `opentui.fetch.Fetcher`: see [`fetch_http/`](../fetch_http/README.md), **whose HTTPS is early pre-alpha**.
- `UrlRequest` has the method, headers and time limits, and the `ContentTypePolicy`.
- `Reconnect` has the delays and their growth; `Retry-After` is followed, up to `max_delay_ms`; `retry` decides by itself.
- ICY titles are read where the station sends them. A `CustomDemuxer` takes other containers apart.
- `play_stream` is for a source of your own: call `connected`, `data`, `finish` and `broke` as it goes.
- `blood run radio.main -- http://station/stream cover.jpg` is an example.

## Recording

`open_capture` gives the microphone in chunks, and `record_to_file` writes a WAV file; call `poll` on both while they run.

## Differences from the original

- Everything is asked for with `poll`; nothing calls back.
- `.Reconnecting` is also told while the first connection is retried.
- ICY text is read as Latin-1 or UTF-8. A server that answers `ICY 200 OK` in place of `HTTP/1.1 200 OK` is refused by
  Blood's `http`.

It builds against the miniaudio header the original vendors, `packages/native/src/vendor/miniaudio`; its licence is at
the end of that file.

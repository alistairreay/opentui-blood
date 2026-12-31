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
with `start_capture`, `enable_tap` for meters, and `encode_wav`. `blood run jukebox.main -- song.mp3` is an example.

Different from the original: nothing fetches a URL, reconnects a dropped stream or reads ICY titles, and recording to
a file is `read_capture` plus `encode_wav`.

It builds against the miniaudio header the original vendors, `packages/native/src/vendor/miniaudio`; its licence is at
the end of that file.

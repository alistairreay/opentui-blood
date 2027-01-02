#!/usr/bin/env python3
"""End-to-end test of audio reactivity against real sound servers.

Usage: tools/audio_test.py PATH_TO_SCREENSAVER PATH_TO_LEVELS_TOOL [pulseaudio|pipewire]

Needs pulseaudio, pactl, paplay, sway and grim; also runs against pipewire-pulse if pipewire
and wireplumber are there. Every server is private: its own XDG_RUNTIME_DIR, HOME and D-Bus,
null sinks only, in a temporary directory.
"""
import glob
import math
import os
import pathlib
import re
import shutil
import signal
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time
import wave

SAVER, LEVELS = (os.path.abspath(p) for p in sys.argv[1:3])
root = pathlib.Path(tempfile.mkdtemp(prefix="saver-audio-"))
started = []


def spawn(*command, env, log=None):
    out = open(root / log, "a") if log else subprocess.DEVNULL
    process = subprocess.Popen(command, env=env, stdout=out, stderr=out)
    started.append(process)
    return process


def stop(process, how=signal.SIGTERM):
    process.send_signal(how)
    process.wait(5)


def until(what, condition, seconds=8.0):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        result = condition()
        if result:
            return result
        time.sleep(0.05)
    raise AssertionError(f"timed out waiting for {what}")


def make_wave(name, sound, seconds):
    with wave.open(str(root / f"{name}.wav"), "wb") as out:
        out.setparams((2, 2, 48000, 0, "NONE", ""))
        samples = (int(32767 * max(-1, min(1, sound(i / 48000)))) for i in range(seconds * 48000))
        out.writeframes(b"".join(struct.pack("<hh", s, s) for s in samples))


def sine(hertz, at):
    return math.sin(math.tau * hertz * at)


make_wave("tone", lambda t: 0.3 * sine(1000, t), 30)
# 120 beats a minute under a held chord.
make_wave("music", lambda t: 0.6 * math.exp(-(t % 0.5) * 12) * sine(55, t % 0.5) + 0.1 * sine(440, t) + 0.05 * sine(3000, t), 40)


def new_env(name):
    home, run = root / name / "home", root / name / "run"
    for directory in (home, run):
        directory.mkdir(parents=True, mode=0o700)
    env = {**os.environ, "HOME": str(home), "XDG_RUNTIME_DIR": str(run)}
    for key in ("PULSE_SERVER", "PULSE_COOKIE", "PULSE_RUNTIME_PATH", "WAYLAND_DISPLAY", "DBUS_SESSION_BUS_ADDRESS", "XDG_CONFIG_HOME"):
        env.pop(key, None)
    return env


def pactl(env, *args):
    return subprocess.run(["pactl", *args], env=env, capture_output=True, text=True, timeout=5)


class Ears:
    """The levels tool, running: each line is (listening, level, bass, beat, bands)."""

    def __init__(self, env):
        self.lines = []
        self.process = subprocess.Popen([LEVELS, "120"], env=env, stdout=subprocess.PIPE, text=True)
        started.append(self.process)
        threading.Thread(target=self.read, daemon=True).start()

    def read(self):
        for line in self.process.stdout:
            head, bands = line.split("|")
            state, *values = head.split()
            self.lines.append((state == "on", *map(int, values), list(map(int, bands.split()))))

    def last(self, seconds):
        """What came during the next while."""
        start = len(self.lines)
        time.sleep(seconds)
        return self.lines[start:]

    def listening(self):
        return bool(self.lines) and self.lines[-1][0]

    def loud(self):
        return bool(self.lines) and self.lines[-1][1] > 50


def check_hearing(env, name):
    ears = Ears(env)
    until("the stream", ears.listening)
    assert all(line[1:4] == (0, 0, 0) for line in ears.last(0.5)), "silence"
    tone = spawn("paplay", "--device=one", str(root / "tone.wav"), env=env)
    until("the tone", ears.loud)
    time.sleep(1)
    for _, level, bass, _, bands in ears.last(0.5):
        # 1 kHz is 17 steps of 20.6 % above 40 Hz.
        assert level > 90 and bass < 10 and bands.index(max(bands)) == 17, (level, bass, bands)
    stop(tone)
    until("silence", lambda: ears.lines[-1][1:4] == (0, 0, 0) and not any(ears.lines[-1][4]))
    print("ok", name, "tone and silence")

    music = spawn("paplay", "--device=one", str(root / "music.wav"), env=env)
    until("the music", ears.loud)
    time.sleep(1)
    peaks = [line[3] == 100 for line in ears.last(5)]
    # A peak that two lines share is one beat.
    beats = sum(now and not before for before, now in zip([False] + peaks, peaks))
    assert 9 <= beats <= 11, beats
    print("ok", name, "beats")

    # Something that is not the default sink: stands for a microphone as the default source.
    pactl(env, "set-default-source", "two.monitor")
    stop(music)
    other = spawn("paplay", "--device=two", str(root / "tone.wav"), env=env)
    time.sleep(1)
    assert all(line[1] == 0 for line in ears.last(1)), "heard the default source"
    print("ok", name, "ignores the default source")
    outputs = pactl(env, "list", "source-outputs").stdout
    assert outputs.count("Audio reactivity") == 1, outputs

    # Following the default sink, by choice and when it goes away.
    pactl(env, "set-default-sink", "two")
    until("the other sink", ears.loud)
    stop(other)
    other = spawn("paplay", "--device=one", str(root / "tone.wav"), env=env)
    time.sleep(1)
    assert ears.lines[-1][1] == 0
    unload = [l.split()[0] for l in pactl(env, "list", "short", "modules").stdout.splitlines() if "sink_name=two" in l]
    pactl(env, "unload-module", unload[0])
    until("the sink that is left", ears.loud)
    stop(other)
    outputs = pactl(env, "list", "source-outputs").stdout
    assert outputs.count("Audio reactivity") == 1, outputs
    print("ok", name, "follows the default sink")
    return ears


def shot(env):
    """The brightest colour value on screen."""
    data = subprocess.run(["grim", "-t", "ppm", "-"], env=env, check=True, capture_output=True).stdout
    return max(re.match(rb"P6\s\d+\s\d+\s\d+\s(.*)", data, re.S).group(1))


def shots(env, count):
    return [shot(env) for _ in range(count)]


def start_sway(env):
    config = root / "config"
    config.write_text("output * bg #000000 solid_color\nseat * hide_cursor 0\n")
    sway_env = {**env, "WLR_BACKENDS": "headless", "WLR_LIBINPUT_NO_DEVICES": "1", "WLR_RENDERER": "pixman"}
    sway = spawn("sway", "-c", str(config), env=sway_env, log="sway.log")
    display = until("sway", lambda: [p for p in glob.glob(env["XDG_RUNTIME_DIR"] + "/wayland-?")])[0]
    env["WAYLAND_DISPLAY"] = os.path.basename(display)
    time.sleep(0.5)
    return sway


def check_picture(env, name):
    sway = start_sway(env)
    art = root / "white.txt"
    art.write_text("\n".join(["█" * 40] * 10))
    command = [SAVER, "force", "--effect", "colorshift", "--input", str(art)]
    flag = pathlib.Path(env["HOME"], ".local/state/omarchy/toggles/screensaver-audio")
    music = spawn("paplay", "--device=one", str(root / "music.wav"), env=env)
    time.sleep(2.5)

    saver = spawn(*command, env=env)
    time.sleep(1.5)
    full = shots(env, 15)
    assert min(full) > 200, full
    assert "Audio reactivity" not in pactl(env, "list", "source-outputs").stdout, "off must not listen"
    stop(saver)
    for how in ("option", "flag file"):
        if how == "flag file":
            flag.parent.mkdir(parents=True, exist_ok=True)
            flag.touch()
        saver = spawn(*command, *(["--audio"] if how == "option" else []), env=env)
        time.sleep(3)
        moving = shots(env, 40)
        assert min(moving) < 0.8 * min(full) and max(moving) > 0.9 * max(full), (moving, full)
        if how == "option":
            stop(music)
            time.sleep(2.5)
            still = shots(env, 15)
            # The gradient itself moves by a few shades.
            assert min(still) >= min(full) - 8, (still, full)
            music = spawn("paplay", "--device=one", str(root / "music.wav"), env=env)
            time.sleep(2)
        stop(saver)
        assert saver.returncode == 0
    flag.unlink()
    print("ok", name, "picture moves with music and only then")
    stop(music)
    return sway, command


def keeps_running(env, command):
    """Runs the program a moment without music; it must neither fail nor hang."""
    log = root / "client.log"
    log.write_text("")
    begin = time.monotonic()
    saver = spawn(*command, "--audio", env=env, log="client.log")
    time.sleep(2)
    assert saver.poll() is None, log.read_text()
    assert min(shots(env, 5)) > 200
    stop(saver)
    assert saver.returncode == 0 and time.monotonic() - begin < 5


def packet(*numbers, channel=0xFFFFFFFF):
    body = b"".join(b"L" + struct.pack(">I", n) for n in numbers)
    return struct.pack(">IIIII", len(body), channel, 0, 0, 0) + body


def check_bad_servers(env, command):
    path = root / "fake"
    attempts = []

    def serve(answer):
        if path.exists():
            path.unlink()
        server = socket.socket(socket.AF_UNIX)
        server.bind(str(path))
        server.listen(4)
        kept = []
        attempts.clear()

        def run():
            while True:
                try:
                    client, _ = server.accept()
                except OSError:
                    return
                attempts.append(1)
                kept.append(client)
                hello = client.recv(65536)
                answer(client, hello)

        threading.Thread(target=run, daemon=True).start()
        return server

    def refuse(client, hello):
        tag = struct.unpack_from(">I", hello, 26)[0]
        client.sendall(packet(0, tag, 1))

    def flood(client, hello):
        def pour():
            try:
                while True:
                    client.sendall(packet(1, 2, channel=5) * 500)
            except OSError:
                pass
        threading.Thread(target=pour, daemon=True).start()

    fake = {**env, "PULSE_SERVER": f"unix:{path}"}
    for name, answer in {
        "refuses": refuse,
        "never answers": lambda client, hello: None,
        "hangs up": lambda client, hello: client.close(),
        "talks nonsense": lambda client, hello: client.sendall(os.urandom(5000)),
        "sends an impossible length": lambda client, hello: client.sendall(b"\xff" * 20),
        "floods": flood,
    }.items():
        server = serve(answer)
        keeps_running(fake, command)
        assert attempts, name
        server.close()
        print("ok a server that", name)
    # Full, so that connecting would wait.
    path.unlink()
    server = socket.socket(socket.AF_UNIX)
    server.bind(str(path))
    server.listen(0)
    waiting = [socket.socket(socket.AF_UNIX) for _ in range(3)]
    for client in waiting:
        client.setblocking(False)
        try:
            client.connect(str(path))
        except OSError:
            pass
    keeps_running(fake, command)
    print("ok a server with a full queue")
    keeps_running({**env, "PULSE_SERVER": "unix:/nowhere"}, command)
    keeps_running({**env, "PULSE_SERVER": "tcp:127.0.0.1:1"}, command)
    print("ok no server")


def pulse(env):
    config = root / "default.pa"
    config.write_text(
        "load-module module-native-protocol-unix\n"
        "load-module module-null-sink sink_name=one\nload-module module-null-sink sink_name=two\n"
        "load-module module-suspend-on-idle timeout=1\nset-default-sink one\n"
    )
    server = spawn("pulseaudio", "-n", "-F", str(config), "--daemonize=no", "--exit-idle-time=-1", "--use-pid-file=no", "--log-target=stderr", "-v", env=env, log="pulse.log")
    until("pulseaudio", lambda: pactl(env, "info").returncode == 0)
    return server


def check_pulseaudio():
    env = new_env("pulse")
    server = pulse(env)
    ears = check_hearing(env, "pulseaudio")
    stop(server, signal.SIGKILL)
    until("the loss of the server", lambda: not ears.listening())
    assert ears.process.poll() is None
    for left in glob.glob(env["XDG_RUNTIME_DIR"] + "/pulse/*"):
        os.unlink(left)
    server = pulse(env)
    until("the new server", ears.listening, 12)
    print("ok pulseaudio killed and restarted")
    stop(ears.process)
    sway, command = check_picture(env, "pulseaudio")
    check_bad_servers(env, command)
    stop(server)
    stop(sway)


def check_pipewire():
    if not all(map(shutil.which, ("pipewire", "wireplumber", "pipewire-pulse", "dbus-daemon"))):
        print("skipped pipewire: not installed")
        return
    env = new_env("pipewire")
    bus = f"unix:path={env['XDG_RUNTIME_DIR']}/bus"
    spawn("dbus-daemon", "--session", f"--address={bus}", "--nofork", env=env, log="dbus.log")
    until("dbus", lambda: os.path.exists(env["XDG_RUNTIME_DIR"] + "/bus"))
    env["DBUS_SESSION_BUS_ADDRESS"] = bus
    servers = [spawn("pipewire", env=env, log="pipewire.log")]
    until("pipewire", lambda: os.path.exists(env["XDG_RUNTIME_DIR"] + "/pipewire-0"))
    # WirePlumber 0.4 ends at once if its Bluetooth part finds no systemd-logind, as in a container.
    quirk = pathlib.Path(env["HOME"], ".config/wireplumber/bluetooth.lua.d/51-off.lua")
    quirk.parent.mkdir(parents=True)
    quirk.write_text("bluez_monitor.enabled = false\nbluez_midi_monitor.enabled = false\n")
    servers.append(spawn("wireplumber", env=env, log="wireplumber.log"))
    servers.append(spawn("pipewire-pulse", env=env, log="pipewire-pulse.log"))
    until("pipewire-pulse", lambda: "PipeWire" in pactl(env, "info").stdout)
    for sink in ("one", "two"):
        pactl(env, "load-module", "module-null-sink", f"sink_name={sink}")
    until("the sinks", lambda: pactl(env, "list", "short", "sinks").stdout.count("\n") >= 2)
    pactl(env, "set-default-sink", "one")
    time.sleep(1)
    ears = check_hearing(env, "pipewire")
    stop(ears.process)
    sway, _ = check_picture(env, "pipewire")
    stop(sway)
    for server in reversed(servers):
        stop(server)


failed = True
try:
    for check in (check_pulseaudio, check_pipewire):
        if len(sys.argv) < 4 or sys.argv[3] in check.__name__:
            check()
    failed = False
finally:
    for process in reversed(started):
        if process.poll() is None:
            process.kill()
            process.wait()
    if failed:
        print("kept", root, file=sys.stderr)
    else:
        shutil.rmtree(root)

#!/usr/bin/env python3
"""End-to-end test of the overlay in a headless sway.

Usage: tools/overlay_test.py PATH_TO_BINARY [SCREENSHOT_DIRECTORY]

Needs sway, grim and wtype. Everything runs in a temporary directory with its own
XDG_RUNTIME_DIR and HOME; stand-ins for hyprctl, walker, omarchy-shell and
omarchy-toggle-enabled record how they were called.
"""
import glob
import json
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
import time

BINARY = os.path.abspath(sys.argv[1])
SHOTS = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else None

root = pathlib.Path(tempfile.mkdtemp(prefix="saver-test-"))
run_dir, home, stubs = root / "run", root / "home", root / "bin"
for directory in (run_dir, home, stubs):
    directory.mkdir(mode=0o700)
calls = root / "calls"
server_log = root / "sway.log"

env = {
    **os.environ,
    "HOME": str(home),
    "XDG_RUNTIME_DIR": str(run_dir),
    "WLR_BACKENDS": "headless",
    "WLR_LIBINPUT_NO_DEVICES": "1",
    "WLR_RENDERER": "pixman",
    "WAYLAND_DEBUG": "server",
}
env.pop("WAYLAND_DISPLAY", None)
env.pop("WAYLAND_SOCKET", None)


def until(what, condition, seconds=5.0):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        result = condition()
        if result:
            return result
        time.sleep(0.02)
    raise AssertionError(f"timed out waiting for {what}")


def stub(name, body):
    path = stubs / name
    path.write_text(f'#!/bin/sh\necho "{name} $*" >> "{calls}"\n{body}\n')
    path.chmod(0o755)


def sway(*command):
    out = subprocess.run(["swaymsg", "-r", *command], env=env, capture_output=True, text=True)
    return json.loads(out.stdout or "null")


def trace():
    return server_log.read_text(errors="replace")


class Saver:
    """The program, started and on screen."""

    def __init__(self, *args, wait=True, **extra):
        self.log_start = len(trace())
        # One effect that shows the art from its first frame, so screenshots can be judged.
        args = ("--effect", "colorshift", *args)
        self.process = subprocess.Popen([BINARY, *args], env={**env, **extra}, stderr=subprocess.PIPE, text=True)
        if wait:
            count = len(outputs())
            until("first frames", lambda: self.process.poll() is not None or self.trace().count(".frame(") >= count)
            assert self.process.poll() is None, self.process.stderr.read()
            time.sleep(0.15)

    def trace(self):
        return trace()[self.log_start:]

    def surface(self):
        """Its first surface, as the trace names it; sway's wallpaper is in there too."""
        found = re.search(r'(wl_surface[@#]\d+), wl_output[@#]\d+, 3, "org.omarchy.screensaver"', self.trace())
        return re.escape(found.group(1))

    def running(self):
        time.sleep(0.25)
        return self.process.poll() is None

    def ends(self, code=0):
        try:
            got = self.process.wait(2)
        except subprocess.TimeoutExpired:
            self.process.kill()
            raise AssertionError("still running")
        assert got == code, (got, self.process.stderr.read())


class Pointer:
    """A virtual pointer, by hand, because no installed tool scrolls."""

    def __init__(self):
        self.socket = socket.socket(socket.AF_UNIX)
        self.socket.connect(str(run_dir / env["WAYLAND_DISPLAY"]))
        self.request(1, 1, struct.pack("<I", 2))
        self.request(1, 0, struct.pack("<I", 3))
        data = b""
        while struct.pack("<II", 3, 12 << 16) not in data:
            data += self.socket.recv(65536)
        at = 0
        while at < len(data):
            sender, word = struct.unpack_from("<II", data, at)
            if sender == 2 and word & 0xFFFF == 0:
                name, size = struct.unpack_from("<II", data, at + 8)
                text = data[at + 16 : at + 15 + size].decode()
                if text == "zwlr_virtual_pointer_manager_v1":
                    padded = text.encode().ljust((size + 3) // 4 * 4, b"\0")
                    self.request(2, 0, struct.pack("<II", name, size) + padded + struct.pack("<II", 1, 4))
                    self.request(4, 0, struct.pack("<II", 0, 5))
            at += word >> 16

    def request(self, target, opcode, body=b""):
        self.socket.sendall(struct.pack("<II", target, (len(body) + 8) << 16 | opcode) + body)

    def event(self, opcode, *args):
        self.request(5, opcode, struct.pack(f"<{len(args)}i", *args))
        self.request(5, 4)

    def move(self, dx, dy):
        self.event(0, 0, dx * 256, dy * 256)

    def button(self, pressed):
        self.event(2, 0, 272, pressed)

    def scroll(self, distance):
        self.event(3, 0, 0, distance * 256)

    def scroll_stop(self):
        self.request(5, 5, struct.pack("<I", 1))
        self.event(6, 0, 0)


def outputs():
    return {o["name"]: o for o in sway("-t", "get_outputs")}


def shot(name, output):
    path = (SHOTS or root) / f"{name}.ppm"
    subprocess.run(["grim", "-t", "ppm", "-s", str(outputs()[output]["scale"]), "-o", output, str(path)], env=env, check=True)
    data = path.read_bytes()
    _, width, height, _, pixels = re.match(rb"(P6)\s(\d+)\s(\d+)\s(\d+)\s(.*)", data, re.S).groups()
    return int(width), int(height), pixels


def is_overlay(picture):
    """Black surround with something lit, where sway's own background is blue."""
    return picture[2][:3] == b"\0\0\0" and any(picture[2])


def called():
    text = calls.read_text() if calls.exists() else ""
    calls.write_text("")
    return text.splitlines()


def check_start_and_stop():
    before = shot("desktop", "HEADLESS-1")
    saver = Saver()
    wire = saver.trace()
    assert is_overlay(shot("one", "HEADLESS-1"))
    assert re.search(r'get_layer_surface\(new id [^,]+, wl_surface[@#]\d+, wl_output[@#]\d+, 3, "org.omarchy.screensaver"\)', wire)
    for request in ("set_anchor(15)", "set_size(0, 0)", "set_exclusive_zone(-1)", "set_keyboard_interactivity(1)"):
        assert request in wire, request
    size = outputs()["HEADLESS-1"]["rect"]
    surface = saver.surface()
    first = re.search(rf"{surface}\.attach\(.*?{surface}\.commit\(\)", wire, re.S).group()
    assert f'.add(0, 0, {size["width"]}, {size["height"]})' in first and "set_opaque_region(wl_region" in first
    assert f'.damage_buffer(0, 0, {size["width"]}, {size["height"]})' in first
    later = re.findall(rf"{surface}\.damage_buffer\((\d+), (\d+), (\d+), (\d+)\)", wire)[1:]
    assert later and all(int(w) < size["width"] and int(h) < size["height"] for _, _, w, h in later)
    assert (run_dir / "omarchy-screensaver.lock").read_text() == f"{saver.process.pid}\n"
    # A second one leaves at once without disturbing the first.
    assert subprocess.run([BINARY, "force"], env=env).returncode == 0
    assert saver.running()
    saver.process.terminate()
    saver.ends()
    until("the desktop", lambda: shot("desktop-again", "HEADLESS-1")[2] == before[2])


def check_fixed_grid():
    saver = Saver("--cols", "10", "--rows=5")
    width, height, pixels = shot("fixed", "HEADLESS-1")
    lit = [i // 3 for i in range(0, len(pixels), 3) if any(pixels[i : i + 3])]
    assert lit and all(abs(i % width - width / 2) <= 70 and abs(i // width - height / 2) <= 80 for i in lit)
    saver.process.terminate()
    saver.ends()


def check_signals():
    for number in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP, signal.SIGQUIT):
        stub("hyprctl", "exit 0")
        called()
        saver = Saver()
        saver.process.send_signal(number)
        saver.ends()
        assert called() == [
            "hyprctl eval hl.config({ cursor = { invisible = true } })",
            "hyprctl eval hl.config({ cursor = { invisible = false } })",
        ]
    # During the hide itself, before there is a window.
    stub("hyprctl", "sleep 0.4")
    saver = Saver(wait=False)
    until("the hide", lambda: calls.read_text())
    saver.process.terminate()
    saver.ends()
    assert [line.split()[-3] for line in called()] == ["true", "false"]
    # Killed outright, as a runtime trap would end it: the watcher restores the cursor.
    stub("hyprctl", "exit 0")
    called()
    saver = Saver()
    saver.process.kill()
    saver.process.wait(2)
    until("the cursor to come back", lambda: "invisible = false" in calls.read_text())
    called()
    # An older hyprctl without `eval`.
    stub("hyprctl", 'test "$1" = keyword')
    saver = Saver()
    saver.process.terminate()
    saver.ends()
    assert [line for line in called() if "keyword" in line] == [
        "hyprctl keyword cursor:invisible true",
        "hyprctl keyword cursor:invisible false",
    ]
    (stubs / "hyprctl").unlink()


def check_keyboard():
    # wtype's keyboard is plugged in when it starts, so give the program time to see it.
    def wtype(*args):
        subprocess.run(["wtype", "-s", "100", *args], env=env, check=True)

    saver = Saver()
    wtype("-M", "shift", "-m", "shift")
    assert ".modifiers(" in saver.trace() and ".key(" not in saver.trace()
    assert saver.running(), "a change of modifier state alone is no key press"
    wtype("-k", "Shift_L")
    saver.ends()
    saver = Saver()
    wtype("a")
    saver.ends()


def check_pointer():
    pointer = Pointer()
    pointer.move(300, 200)
    saver = Saver()
    # The pointer's own enter: sway 1.12 sends it well after the keyboard's and the surface's.
    until("the pointer to enter", lambda: re.search(r"wl_pointer[@#]\d+\.enter\(", saver.trace()))
    assert saver.running(), "entering is not movement"
    pointer.button(0)
    pointer.scroll_stop()
    pointer.scroll(0)
    assert saver.running(), "a release or the end of a scroll is not activity"
    pointer.move(1, 0)
    saver.ends()
    for act in (lambda: pointer.button(1), lambda: pointer.scroll(3)):
        saver = Saver()
        act()
        saver.ends()
        pointer.button(0)
    pointer.socket.close()


def check_displays():
    sway("create_output")
    sway("output", "HEADLESS-1", "resolution", "1920x1080")
    sway("output", "HEADLESS-2", "resolution", "2560x1440", "scale", "2")
    until("two displays", lambda: len(outputs()) == 2 and outputs()["HEADLESS-2"]["scale"] == 2)
    saver = Saver()
    large, double = shot("large", "HEADLESS-1"), shot("double", "HEADLESS-2")
    assert is_overlay(large) and is_overlay(double)
    assert double[:2] == (2560, 1440)
    assert ".set_buffer_scale(2)" in saver.trace()
    # A third, smaller display arrives while it runs.
    sway("create_output")
    sway("output", "HEADLESS-3", "resolution", "400x300")
    # Not the whole line: swaybg logs to the same file and can split it.
    until("the overlay on the new display", lambda: len(re.findall(r', wl_output[@#]\d+, 3, "', saver.trace())) == 3)
    time.sleep(0.3)
    assert is_overlay(shot("small", "HEADLESS-3"))
    assert saver.running()
    # Resizing a display restarts the animation at the new size.
    sway("output", "HEADLESS-1", "resolution", "3000x1600")
    until("the new size", lambda: ".damage_buffer(0, 0, 3000, 1600)" in saver.trace())
    assert is_overlay(shot("resized", "HEADLESS-1"))
    assert saver.running()
    # sway closes the surface of a display that goes away, and a closed surface ends it all.
    sway("output", "HEADLESS-3", "unplug")
    saver.ends()
    sway("output", "HEADLESS-2", "unplug")


def check_switches():
    def status(*args):
        saver = subprocess.Popen([BINARY, *args], env=env)
        try:
            return saver.wait(1)
        except subprocess.TimeoutExpired:
            saver.terminate()
            assert saver.wait(2) == 0
            return "shown"

    called()
    stub("omarchy-toggle-enabled", "exit 0")
    assert status() == 1
    assert called() == ["omarchy-toggle-enabled screensaver-off"]
    assert status("force") == "shown"
    stub("omarchy-toggle-enabled", "exit 1")
    assert status() == "shown"
    (stubs / "omarchy-toggle-enabled").unlink()
    flag = home / ".local/state/omarchy/toggles/screensaver-off"
    flag.parent.mkdir(parents=True)
    flag.touch()
    assert status() == 1
    flag.unlink()
    called()
    stub("omarchy-shell", "echo ' true '")
    stub("walker", "exit 0")
    assert status() == 0
    assert called() == ["omarchy-shell lock isLocked"]
    assert status("--force") == "shown"
    assert called() == ["omarchy-shell lock isLocked", "walker -q"]
    stub("omarchy-shell", "echo false")
    assert status() == "shown"
    for name in ("omarchy-shell", "walker"):
        (stubs / name).unlink()
    # The terminal version is recognised by its command line.
    old = subprocess.Popen(["sh", "-c", "sleep 30; :", "org.omarchy.screensaver"])
    assert status("force") == 0
    old.kill()
    old.wait()


def check_failures():
    def failure(**changes):
        out = subprocess.run([BINARY], env={**env, **changes}, capture_output=True, text=True)
        assert out.returncode == 1, out
        return out.stderr

    stub("hyprctl", "exit 0")
    called()
    assert "connecting to Wayland" in failure(WAYLAND_DISPLAY="nowhere")
    assert len(called()) == 2, "the cursor comes back after a failure too"
    (stubs / "hyprctl").unlink()
    bare = {k: v for k, v in env.items() if k != "WAYLAND_DISPLAY"}
    out = subprocess.run([BINARY], env=bare, capture_output=True, text=True)
    assert out.returncode == 1 and "no WAYLAND_DISPLAY (use --headless on this box)" in out.stderr
    # A connection handed over as a descriptor.
    ours = socket.socket(socket.AF_UNIX)
    ours.connect(str(run_dir / env["WAYLAND_DISPLAY"]))
    saver = subprocess.Popen([BINARY], env={**bare, "WAYLAND_SOCKET": str(ours.fileno())}, pass_fds=[ours.fileno()])
    ours.close()
    until("the overlay", lambda: saver.poll() is not None or is_overlay(shot("socket", "HEADLESS-1")))
    assert saver.poll() is None
    saver.terminate()
    assert saver.wait(2) == 0


def check_compositor_dies():
    saver = Saver()
    compositor.terminate()
    assert saver.process.wait(3) in (0, 1)


config = root / "config"
config.write_text("output * bg #204060 solid_color\nseat * hide_cursor 0\n")
compositor = subprocess.Popen(["sway", "-c", str(config)], env=env, stdout=subprocess.DEVNULL, stderr=server_log.open("w"))
failed = False
try:
    until("sway", lambda: glob.glob(str(run_dir / "sway-ipc.*")) and glob.glob(str(run_dir / "wayland-?")))
    env["SWAYSOCK"] = glob.glob(str(run_dir / "sway-ipc.*"))[0]
    env["WAYLAND_DISPLAY"] = os.path.basename(glob.glob(str(run_dir / "wayland-?"))[0])
    env["PATH"] = f"{stubs}:{env['PATH']}"
    until("a display", outputs)
    time.sleep(0.5)
    for check in [value for name, value in list(globals().items()) if name.startswith("check_")]:
        check()
        print("ok", check.__name__[6:].replace("_", " "))
except BaseException:
    failed = True
    raise
finally:
    compositor.terminate()
    compositor.wait()
    if failed:
        print("kept", root, file=sys.stderr)
    else:
        shutil.rmtree(root)

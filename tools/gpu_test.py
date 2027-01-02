#!/usr/bin/env python3
"""Tests GPU drawing end to end, without a GPU: a small compositor written here takes the program's
buffers, and tools/fake_gpu.c stands in for the driver. What only a real driver does (tiling,
waiting for the drawing, speed) is not covered.

Usage: tools/gpu_test.py PATH_TO_BINARY

Needs a C compiler and Mesa's software OpenGL ES.
"""
import array
import mmap
import os
import pathlib
import re
import select
import shutil
import socket
import struct
import subprocess
import sys
import tempfile
import time

BINARY = os.path.abspath(sys.argv[1])
HERE = pathlib.Path(__file__).resolve().parent
root = pathlib.Path(tempfile.mkdtemp(prefix="saver-gpu-"))
fake = root / "lib"
fake.mkdir()
XRGB = 0x34325258


def build_fake():
    for name, real, define in (("libgbm.so.1", None, "GBM"), ("libEGL.so.1", "libEGL.so.1", "EGL"), ("libGLESv2.so.2", "libGLESv2.so.2", "GLES")):
        link = []
        if real:
            listing = subprocess.run(["/sbin/ldconfig", "-p"], capture_output=True, text=True).stdout
            path = re.search(rf"{re.escape(real)} .*x86-64.*=> (\S+)", listing) or re.search(rf"{re.escape(real)} .*=> (\S+)", listing)
            # An empty library whose name is the real one's path makes the fake load that one.
            stub = root / f"stub-{real}.so"
            subprocess.run(["cc", "-shared", "-x", "c", "/dev/null", f"-Wl,-soname,{path[1]}", "-o", stub], check=True)
            link = ["-Wl,--no-as-needed", stub]
        subprocess.run(["cc", "-shared", "-fPIC", "-O1", "-Wall", f"-D{define}", HERE / "fake_gpu.c", *link, "-o", fake / name], check=True)


class Compositor:
    """Just enough of one for a single client."""

    def __init__(self, dmabuf=4, accept=True, size=(700, 400), scale=1, keep=False):
        self.dmabuf, self.accept, self.size, self.scale = dmabuf, accept, size, scale
        # Whether the buffer on screen comes back only once another replaces it.
        self.keep = keep
        self.path = root / f"wayland-{time.monotonic_ns()}"
        self.listener = socket.socket(socket.AF_UNIX)
        self.listener.bind(str(self.path))
        self.listener.listen(1)
        self.client = None
        self.data, self.fds = b"", []
        self.kinds = {1: "wl_display"}
        self.params, self.buffers, self.pools = {}, {}, {}
        self.attached = self.shown = self.layer = self.surface = self.frame = None
        self.pictures, self.commits, self.damage, self.errors = [], [], [], []
        self.server_id = 0xFF000000

    def start(self, *args, libraries=True, **extra):
        env = {**os.environ, "WAYLAND_DISPLAY": str(self.path), "XDG_RUNTIME_DIR": str(root), "HOME": str(root), "SSAVER_GPU_NODE": "/dev/null", **extra}
        env.pop("WAYLAND_SOCKET", None)
        if libraries:
            env["LD_LIBRARY_PATH"] = str(fake)
        self.process = subprocess.Popen([BINARY, "force", "--seed", "5", *args], env=env, stderr=subprocess.PIPE, text=True)
        self.client, _ = self.listener.accept()

    def send(self, target, opcode, body=b"", fd=None):
        packet = struct.pack("<II", target, (len(body) + 8) << 16 | opcode) + body
        ancillary = [(socket.SOL_SOCKET, socket.SCM_RIGHTS, array.array("i", [fd]))] if fd is not None else []
        try:
            self.client.sendmsg([packet], ancillary)
        except BrokenPipeError:
            pass

    def run(self, condition, seconds=20, ending=False):
        end = time.monotonic() + seconds
        while not condition():
            assert time.monotonic() < end, f"timed out; commits {len(self.commits)}"
            if not select.select([self.client], [], [], 0.05)[0]:
                if self.process.poll() is not None:
                    assert ending, (self.process.returncode, self.process.stderr.read())
                    return
                continue
            try:
                data, ancillary, _, _ = self.client.recvmsg(65536, 4096)
            except ConnectionResetError:
                data = b""
            if not data:
                assert ending, (self.process.wait(5), self.process.stderr.read())
                self.process.wait(5)
                return
            for _, _, content in ancillary:
                fds = array.array("i")
                fds.frombytes(content[: len(content) // 4 * 4])
                self.fds.extend(fds)
            self.data += data
            while len(self.data) >= 8:
                target, word = struct.unpack_from("<II", self.data)
                size = word >> 16
                if len(self.data) < size:
                    break
                body, self.data = self.data[8:size], self.data[size:]
                self.request(target, word & 0xFFFF, body)

    def request(self, target, opcode, body):
        kind = self.kinds[target]
        words = struct.unpack(f"<{len(body) // 4}I", body)
        if kind == "wl_display" and opcode == 1:
            self.kinds[words[0]] = "wl_registry"
            self.globals = [("wl_compositor", 6), ("zwlr_layer_shell_v1", 4), ("wl_shm", 1), ("wl_output", 4)]
            if self.dmabuf:
                self.globals.append(("zwp_linux_dmabuf_v1", self.dmabuf))
            for name, (interface, version) in enumerate(self.globals, 1):
                text = interface.encode() + b"\0"
                self.send(words[0], 0, struct.pack("<II", name, len(text)) + text.ljust((len(text) + 3) // 4 * 4, b"\0") + struct.pack("<I", version))
        elif kind == "wl_display":
            self.send(words[0], 0, struct.pack("<I", 0))
            self.send(1, 1, struct.pack("<I", words[0]))
        elif kind == "wl_registry":
            interface, version, new = self.globals[words[0] - 1][0], words[-2], words[-1]
            self.kinds[new] = interface
            if interface == "wl_output":
                self.send(new, 3, struct.pack("<i", self.scale))
                self.send(new, 2)
            if interface == "zwp_linux_dmabuf_v1" and version == 3:
                for form, modifier in ((0x34325241, 0), (XRGB, 5), (XRGB, 0), (XRGB, (1 << 56) - 1)):
                    self.send(new, 1, struct.pack("<III", form, modifier >> 32, modifier & 0xFFFFFFFF))
        elif kind == "zwp_linux_dmabuf_v1":
            if opcode == 1:
                self.kinds[words[0]] = "params"
                self.params[words[0]] = []
            elif opcode == 2:
                self.kinds[words[0]] = "feedback"
                table = os.memfd_create("table")
                os.write(table, struct.pack("<IIQ", XRGB, 0, 0))
                self.send(words[0], 1, struct.pack("<I", 16), table)
                self.send(words[0], 2, struct.pack("<IQ", 8, 226 << 8 | 128))
                self.send(words[0], 0)
                os.close(table)
        elif kind == "params":
            if opcode == 1:
                self.params[target].append((self.fds.pop(0), *words))
            elif opcode in (2, 3):
                width, height, form = words[-4:-1]
                fd, plane, offset, stride, high, low = self.params[target][0]
                assert (form, plane, offset, stride, high, low) == (XRGB, 0, 0, width * 4, 0, 0)
                if opcode == 2 and not self.accept:
                    self.send(target, 1)
                    return
                new = words[0] if opcode == 3 else self.server_id
                self.kinds[new] = "wl_buffer"
                self.buffers[new] = ("gpu", fd, width, height, 0)
                if opcode == 2:
                    self.server_id += 1
                    self.send(target, 0, struct.pack("<I", new))
        elif kind == "wl_shm":
            self.kinds[words[0]] = "wl_shm_pool"
            self.pools[words[0]] = self.fds.pop(0)
        elif kind == "wl_shm_pool" and opcode == 0:
            self.kinds[words[0]] = "wl_buffer"
            self.buffers[words[0]] = ("cpu", self.pools[target], words[2], words[3], words[1])
        elif kind == "wl_buffer":
            assert target != self.shown or not self.keep, "destroyed while on screen"
            self.buffers.pop(target)
        elif kind == "wl_compositor":
            self.kinds[words[0]] = "wl_surface" if opcode == 0 else "wl_region"
        elif kind == "zwlr_layer_shell_v1":
            self.kinds[words[0]] = "layer"
            self.layer, self.surface = words[0], words[1]
        elif kind == "layer" and opcode == 6:
            pass
        elif kind == "wl_surface":
            if opcode == 1:
                self.attached = words[0]
            elif opcode == 9:
                self.damage.append(words)
            elif opcode == 3:
                self.frame = words[0]
                self.kinds[words[0]] = "wl_callback"
            elif opcode == 6:
                self.commit()

    def configure(self, *size):
        self.size = size
        self.send(self.layer, 0, struct.pack("<III", 1, *size))

    def commit(self):
        if self.attached is None:
            if self.scale > 1:
                self.send(self.surface, 2, struct.pack("<i", self.scale))
            self.configure(*self.size)
            return
        buffer, before = self.attached, self.shown
        kind, fd, width, height, offset = self.buffers[buffer]
        with mmap.mmap(fd, width * height * 4 + offset, prot=mmap.PROT_READ) as memory:
            if len(self.pictures) < 2:
                self.pictures.append((width, height, memory[offset : offset + width * height * 4]))
        self.commits.append((kind, width, height, buffer, self.damage))
        self.damage = []
        self.shown = buffer
        if not self.keep:
            self.send(buffer, 0)
        elif before is not None and before != buffer and before in self.buffers:
            self.send(before, 0)
        time.sleep(0.004)
        self.send(self.frame, 0, struct.pack("<I", 0))
        self.send(1, 1, struct.pack("<I", self.frame))

    def stop(self):
        """Closes the surface, which ends the program, and answers what it printed."""
        self.send(self.layer, 1)
        self.run(lambda: self.process.poll() is not None, 5, True)
        errors = self.process.communicate(timeout=5)[1]
        self.client.close()
        assert self.process.returncode == 0, (self.process.returncode, errors)
        return errors


def first_picture(*args, **more):
    settings = {key: more.pop(key) for key in ("size", "scale") if key in more}
    c = Compositor(**settings)
    c.start(*args, **more)
    c.run(lambda: c.commits)
    kind, picture = c.commits[0][0], c.pictures[0]
    said = c.stop()
    assert not said, said
    return kind, picture


def largest_difference(a, b):
    assert a[:2] == b[:2], (a[:2], b[:2])
    return max(abs(x - y) for x, y in zip(a[2], b[2]) if x != y) if a[2] != b[2] else 0


def check_pictures():
    for effect, size, scale in (("colorshift", (700, 400), 1), ("rain", (701, 403), 1), ("matrix", (1024, 768), 2), ("highlight", (401, 301), 3)):
        gpu, drawn = first_picture("--gpu", "--effect", effect, size=size, scale=scale)
        cpu, wanted = first_picture("--no-gpu", "--effect", effect, size=size, scale=scale)
        assert drawn[:2] == (size[0] * scale, size[1] * scale) and len(set(drawn[2][::4])) > 1, "blank"
        assert (gpu, cpu) == ("gpu", "cpu"), (gpu, cpu)
        assert largest_difference(drawn, wanted) <= 1, effect


def check_running():
    for keep in (False, True):
        c = Compositor(keep=keep)
        c.start("--gpu", "--effect", "colorshift")
        c.run(lambda: len(c.commits) >= 120)
        assert {commit[0] for commit in c.commits} == {"gpu"}
        assert len({commit[3] for commit in c.commits}) == (2 if keep else 1), "buffers"
        assert c.commits[0][4] == [(0, 0, 700, 400)] and c.commits[60][4] != [(0, 0, 700, 400)]
        assert c.stop() == ""


def check_flag_file():
    flag = root / ".local/state/omarchy/toggles/screensaver-gpu"
    assert first_picture()[0] == "cpu"
    flag.parent.mkdir(parents=True)
    flag.touch()
    assert first_picture()[0] == "gpu"
    assert first_picture("--no-gpu")[0] == "cpu"
    flag.unlink()


def falls_back(reason, compositor, **more):
    compositor.start("--gpu", "--effect", "colorshift", **more)
    compositor.run(lambda: len(compositor.commits) >= 20)
    assert {commit[0] for commit in compositor.commits} == {"cpu"}
    errors = compositor.stop()
    # Mesa adds lines of its own.
    ours = [line for line in errors.splitlines() if line.startswith("omarchy-")]
    assert len(ours) == 1 and "drawing without the GPU" in errors and reason in errors, errors


def check_fallbacks():
    falls_back("the compositor takes no GPU buffers", Compositor(dmabuf=0))
    falls_back("the compositor takes no GPU buffers", Compositor(dmabuf=3))
    falls_back("the compositor refuses", Compositor(accept=False))
    falls_back("no buffer", Compositor(), FAKE_GPU_BUFFERS="0")
    # The trial buffer works and the first real one does not.
    falls_back("no buffer", Compositor(), FAKE_GPU_BUFFERS="1")
    falls_back("ENOENT", Compositor(), SSAVER_GPU_NODE="/nowhere")
    # The real driver, given a node that is no GPU.
    falls_back("", Compositor(), libraries=False)


def check_losing_it():
    for keep in (False, True):
        c = Compositor(keep=keep)
        c.start("--gpu", "--effect", "colorshift", FAKE_GPU_BUFFERS="3" if keep else "2")
        c.run(lambda: len(c.commits) >= 20)
        c.configure(800, 600)
        c.run(lambda: len(c.commits) >= 60)
        assert c.commits[10][:3] == ("gpu", 700, 400) and c.commits[-1][:3] == ("cpu", 800, 600)
        assert c.stop().count("\n") == 1


def check_resizing():
    c = Compositor(keep=True)
    c.start("--gpu", "--effect", "colorshift")
    c.run(lambda: len(c.commits) >= 20)
    c.configure(800, 600)
    c.run(lambda: len(c.commits) >= 60)
    assert c.commits[-1][:3] == ("gpu", 800, 600)
    assert len(c.buffers) == 2, "old buffers go"
    assert c.stop() == ""


try:
    build_fake()
    for name, check in list(globals().items()):
        if name.startswith("check_"):
            check()
            print("ok", name[6:].replace("_", " "), flush=True)
finally:
    shutil.rmtree(root)

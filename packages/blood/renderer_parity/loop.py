"""Drives `loop.blood` in a pseudo-terminal and checks what it sends and when it wakes. Usage: loop.py <binary>"""
import fcntl, os, pty, re, select, signal, struct, subprocess, sys, termios, time

BINARY = sys.argv[1]
ONLY = sys.argv[2:]


class App:
    def __init__(self, cols=40, rows=6, env=None, answer=True, pipe=False, **extra):
        self.master, slave = pty.openpty()
        self.size(cols, rows, None)
        base = {k: v for k, v in os.environ.items() if not k.startswith("OTUI_")}
        environ = {**base, "TERM": "xterm-256color", "COLORTERM": "truecolor", "PARITY": "loop", **(env or {})}
        self.log, log = os.pipe()
        self.out, self.told, self.answer, self.over = b"", "", answer, False
        if pipe:
            self.proc = subprocess.Popen([BINARY], stdin=slave, stdout=slave, stderr=log, env=environ, **extra)
        else:
            self.proc = subprocess.Popen([BINARY], stdin=slave, stdout=slave, stderr=log, env=environ, start_new_session=True,
                                         preexec_fn=lambda: fcntl.ioctl(0, termios.TIOCSCTTY, 0), **extra)
        os.close(slave)
        os.close(log)
        self.read(0.25)

    def size(self, cols, rows, tell=signal.SIGWINCH):
        fcntl.ioctl(self.master, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))

    def read(self, seconds, master=True):
        """Reads for so long and returns what came on the terminal."""
        new, end = b"", time.monotonic() + seconds
        while (left := end - time.monotonic()) > 0 and not (self.over and not master):
            for fd in select.select(([] if self.over else [self.log]) + ([self.master] if master else []), [], [], left)[0]:
                try:
                    data = os.read(fd, 65536)
                except OSError:
                    data = b""
                if fd == self.log:
                    self.told += data.decode()
                else:
                    new += data
                    if self.answer and b"\x1b[c" in data:
                        # What a terminal with truecolour and the Kitty keyboard says.
                        os.write(self.master, b"\x1b]11;rgb:1000/1000/1000\x1b\\\x1b[?2026;2$y\x1b[?0u\x1b[?62c")
                if not data and fd == self.log:
                    self.over = True
                elif not data:
                    return self.add(new)
        return self.add(new)

    def add(self, new):
        self.out += new
        return new

    def type(self, keys, seconds=0.15):
        os.write(self.master, keys if isinstance(keys, bytes) else keys.encode())
        return self.read(seconds)

    def switches(self):
        with open(f"/proc/{self.proc.pid}/status") as f:
            return int(re.search(r"^voluntary_ctxt_switches:\s*(\d+)", f.read(), re.M)[1])

    def end(self):
        if self.proc.poll() is None:
            os.write(self.master, b"q")
        last = self.read(0.5)
        code = self.proc.wait(5)
        os.close(self.master)
        os.close(self.log)
        return last, code


def idle():
    a = App()
    a.read(0.3)
    before = a.switches()
    new = a.read(1.0)
    assert a.switches() - before <= 1 and new == b"", "an idle app wakes"
    a.end()


def rates():
    a = App(env={"OPTION": "shown"})
    a.type("i")
    assert "idle true" in a.told
    a.type("l", 0.05)
    a.told = ""
    a.read(1.0)
    n = a.told.count("shown")
    assert 26 <= n <= 32, f"{n} frames a second while live"
    a.type("l")
    a.told = ""
    a.read(0.5)
    assert a.told.count("shown") == 0, "frames go on"
    for _ in range(50):
        os.write(a.master, b"x")
        a.read(0.004)
    a.read(0.1)
    n = a.told.count("shown")
    assert 8 <= n <= 25, f"{n} frames for 50 keys in 0.2 s"
    a.told = ""
    a.type("a", 1.05)
    n = a.told.count("shown")
    assert 9 <= n <= 13, f"{n} frames for 10 ticks a second"
    a.type("z")
    before = a.switches()
    a.read(0.5)
    assert a.switches() - before <= 1, "an app without ticks wakes"
    a.end()


def post():
    a = App(env={"OPTION": "shown"})
    a.told = ""
    assert b"\x1b[0;1;" in a.type("p")
    before = a.switches()
    a.read(0.4)
    assert a.told.count("shown") <= 2 and a.switches() - before <= 1, "post-processing asks for frames"
    a.type("o", 0.5)
    assert "overlay true" in a.told
    a.told = ""
    a.read(0.5)
    assert a.told.count("shown") <= 1, "the overlay asks for frames"
    a.end()


def modes():
    a = App()
    assert b"\x1b[?1003h" in a.out and b"\x1b[>31u" in a.out
    assert b"\x1b[?1003l" in a.type("m")
    assert b"\x1b[?1003h" in a.type("m")
    assert a.type("n").endswith(b"\x1b[?1003l\x1b[?1000h\x1b[?1002h\x1b[?1006h") or b"\x1b[?1002h" in a.out
    assert b"\x1b[=5;1u" in a.type("k")
    assert b"\x1b[=0;1u" in a.type("j")
    assert b"\x1b]11;rgb:10/20/30\x07" in a.type("b")
    last, code = a.end()
    assert code == 0 and b"\x1b[<u" in last and b"\x1b]111\x07" in last and b"\x1b[?1003l" in last and b"\x1b[?1049l" in last
    assert a.told.rstrip().endswith("destroy\nstatus 0")


def answers():
    a = App()
    a.type("t")
    assert "theme ThemeMode.Dark" in a.told
    a.type("u", 0.3)
    assert "osc false" in a.told
    a.type(b"u\x1b]4;0;rgb:00/00/00\x07")
    assert "osc true" in a.told
    a.type("e")
    assert "error it broke" in a.told
    a.end()
    b = App(answer=False)
    b.type("t", 0.4)
    assert "theme unknown" in b.told
    b.end()


def sizes():
    a = App()
    a.size(50, 8)
    a.read(0.1)
    assert "resize 50x8" in a.told
    a.end()
    b = App(env={"OPTION": "debounce"})
    b.told = ""
    for cols in (45, 46, 47):
        b.size(cols, 9)
        b.read(0.05)
    assert "resize" not in b.told
    b.read(0.3)
    assert b.told.count("resize") == 1 and "resize 47x9" in b.told
    b.end()


def limits():
    a = App(env={"OPTION": "small"})
    assert "dropped" in a.told
    a.told = ""
    a.read(0.3)
    assert "dropped" not in a.told, "a dropped frame is tried again and again"
    a.end()


def memory():
    a = App(env={"OPTION": "memory"})
    a.read(0.3)
    assert "memory true" in a.told
    a.end()


def environment():
    a = App(env={"OTUI_DEBUG": "1", "OTUI_STDIN_LOG": "/tmp/loop-stdin", "OTUI_DUMP_CAPTURES": "true"})
    a.type("yc")
    assert re.search(r"input \d{4}-\d\d-\d\dT[\d:.]+Z 79\n", a.told), a.told
    last, _ = a.end()
    with open("/tmp/loop-stdin", "rb") as f:
        assert f.read().endswith(b"ycq")
    assert b"=== CAPTURED OUTPUT ===" in last and b"words" in last
    b = App(env={"OTUI_USE_ALTERNATE_SCREEN": "false", "OTUI_SHOW_STATS": "1"}, rows=20, cols=60)
    assert b"\x1b[?1049h" not in b.out and b"Debug Information" in b.out
    b.end()
    c = App(env={"OPTION": "env"})
    assert b"38;2;" not in c.out
    c.end()
    d = App(env={"OPTION": "sync"}, answer=False)
    assert b"\x1b[?2026h" in d.out
    d.end()


def resume():
    a = App(env={"OSC7577_TOKEN": "secret"})
    assert b"\x1b]7577;" in a.type("r") and "resume true" in a.told
    a.out = b""
    a.type("s", 0.4)
    assert "suspended ControlState.ExplicitSuspended" in a.told and "resumed" in a.told and b"\x1b]7577;" in a.out
    assert b"ready" in a.out, "nothing is drawn after a suspension"
    a.end()
    b = App()
    b.type("r")
    assert "resume false" in b.told
    b.end()


def signals():
    a = App(env={"OPTION": "signal"})
    a.proc.send_signal(signal.SIGTERM)
    a.read(0.3)
    assert a.told.rstrip().endswith("destroy\nstatus 0") and a.proc.wait(2) == 0
    b = App()
    b.proc.send_signal(signal.SIGTERM)
    last = b.read(0.3)
    assert b.proc.wait(2) == -signal.SIGTERM and b"\x1b[?1049l" in last


def slow():
    """Nobody reads the screen: the app goes on handling keys, and ends all the same."""
    for thread, expected in (("1", True), ("0", False)):
        a = App(cols=300, rows=100, env={"OTUI_STDOUT_THREAD": thread, "OPTION": "shown"})
        a.type("l", 0.05)
        for _ in range(60):
            a.size(300 - (_ % 2), 100)
            a.read(0.02, master=False)
        a.told = ""
        os.write(a.master, b"e")
        a.read(0.3, master=False)
        assert ("error it broke" in a.told) == expected, (thread, a.told)
        if expected:
            os.write(a.master, b"q")
            started = time.monotonic()
            a.read(2.0, master=False)
            assert a.proc.poll() == 0 and time.monotonic() - started < 2.1
            rest = a.read(0.2)
            assert rest.endswith(b"\x1b[?1049l") or b"\x1b[?1049l" in rest
        else:
            a.proc.kill()
        a.proc.wait()


def streams():
    """Two pipes in place of a terminal."""
    environ = {**os.environ, "TERM": "xterm-256color", "COLORTERM": "truecolor", "PARITY": "loop", "OPTION": "pipe"}
    p = subprocess.Popen([BINARY], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=environ)
    time.sleep(0.2)
    for keys in (b"\x1b[?0u\x1b[?62c", b"x", b"q"):
        p.stdin.write(keys)
        p.stdin.flush()
        time.sleep(0.1)
    out, err = p.communicate(timeout=5)
    assert b"ready" in out and b"\x1b[?1049h" in out and out.endswith(b"\x1b[?1049l") and b"\x1b[>31u" in out and b"\x1b[<u" in out
    assert b"status 0" in err and b"destroy" in err


failed = 0
for check in (idle, rates, post, modes, answers, sizes, limits, memory, environment, resume, signals, slow, streams):
    if ONLY and check.__name__ not in ONLY:
        continue
    try:
        check()
        print("ok    ", check.__name__)
    except (AssertionError, subprocess.TimeoutExpired) as e:
        failed += 1
        line = e.__traceback__
        while line.tb_next:
            line = line.tb_next
        print("FAILED", check.__name__, f"line {line.tb_lineno}", e)
sys.exit(failed > 0)

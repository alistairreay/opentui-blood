"""A pretend terminal for checking real output: answers the start-up questions, then rebuilds the
Kitty placements and Sixels an app sends. Needs Pillow. See README.md."""
import base64, fcntl, io, os, pty, re, select, signal, struct, subprocess, termios, time
from PIL import Image

COLS, ROWS, CW, CH = 80, 24, 10, 20
REPLIES = {
    "kitty": b"\x1bP>|kitty(0.40.1)\x1b\\\x1b_Gi=31337;OK\x1b\\\x1b[?62;c",
    "graphics-reply-only": b"\x1b_Gi=31337;OK\x1b\\\x1b[?62;c",
    "sixel": b"\x1b[?62;4;22c",
    "plain": b"\x1b[?62;c",
    "xterm.js": b"\x1bP>|xterm.js(5.5.0)\x1b\\\x1b_Gi=31337;OK\x1b\\\x1b[?62;c",
}

class App:
    def __init__(self, command, replies, env=None, pixels=True):
        self.master, slave = pty.openpty()
        self.size(COLS, ROWS, pixels)
        base = {"PATH": os.environ["PATH"], "HOME": "/tmp", "TERM": "xterm-256color", "COLORTERM": "truecolor"}
        self.process = subprocess.Popen(command, stdin=slave, stdout=slave, stderr=slave, start_new_session=True,
                                        env={**base, **(env or {})}, preexec_fn=lambda: fcntl.ioctl(0, termios.TIOCSCTTY, 0))
        os.close(slave)
        self.out = bytearray()
        self.read(0.3)
        os.write(self.master, REPLIES[replies])
        self.read(0.6)

    def size(self, cols, rows, pixels=True):
        fcntl.ioctl(self.master, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, cols * CW * pixels, rows * CH * pixels))

    def read(self, seconds):
        end = time.time() + seconds
        while time.time() < end:
            if select.select([self.master], [], [], 0.05)[0]:
                try: data = os.read(self.master, 1 << 20)
                except OSError: return
                self.out += data

    def press(self, keys, seconds=0.5):
        os.write(self.master, keys)
        self.read(seconds)

    def quit(self):
        os.write(self.master, b"q")
        for _ in range(50):
            self.read(0.1)
            if self.process.poll() is not None: break
        self.read(0.1)
        return self.process.returncode

def sixel_image(body):
    """Decodes a Sixel data string into an RGBA image, holes see-through."""
    m = re.match(rb'[0-9;]*q"1;1;(\d+);(\d+)', body)
    w, h = int(m[1]), int(m[2])
    im = Image.new("RGBA", (w, h)); px = im.load()
    palette, color, x, y = {}, None, 0, 0
    for t in re.finditer(rb"#(\d+);2;(\d+);(\d+);(\d+)|#(\d+)|!(\d+)([?-~])|([?-~])|([$-])", body[m.end():]):
        if t[1]: palette[int(t[1])] = tuple(round(int(v) * 255 / 100) for v in (t[2], t[3], t[4])) + (255,)
        elif t[5]: color = palette[int(t[5])]
        elif t[9]: x, y = 0, y + (6 if t[9] == b"-" else 0)
        else:
            run, ch = (int(t[6]), t[7]) if t[6] else (1, t[8])
            for _ in range(run):
                for bit in range(6):
                    if (ch[0] - 63) >> bit & 1:
                        assert x < w and y + bit < h, "sixel drew outside its size"
                        px[x, y + bit] = color
                x += 1
    return im

class Screen:
    """What is on the screen: Kitty images and placements, and Sixel pixels under later cells."""
    def __init__(self): self.images, self.places, self.partial, self.sixels, self.errors = {}, {}, None, [], []

    def feed(self, data):
        row = col = 0
        for t in re.finditer(rb"\x1b_G(.*?)\x1b\\|\x1bP([0-9;]*q.*?)\x1b\\|\x1b\[(\d+);(\d+)H", data, re.S):
            if t[3]: row, col = int(t[3]) - 1, int(t[4]) - 1
            elif t[2]: self.sixels.append((col, row, sixel_image(t[2])))
            else: self.graphics(t[1], row, col)

    def graphics(self, command, row, col):
        keys, _, payload = command.partition(b";")
        k = dict(p.split("=") for p in keys.decode().split(","))
        if k.get("a") == "q": return
        if k.get("a") == "t" or "a" not in k:
            if "a" in k: self.partial = (k, b"")
            head, data = self.partial
            assert len(payload) <= 4096
            self.partial = (head, data + base64.b64decode(payload))
            if k["m"] == "0":
                head, data = self.partial
                if head["f"] == "100": im = Image.open(io.BytesIO(data)).convert("RGBA")
                else:
                    mode = "RGB" if head["f"] == "24" else "RGBA"
                    im = Image.frombytes(mode, (int(head["s"]), int(head["v"])), data).convert("RGBA")
                self.images[int(head["i"])] = im
                self.places = {p: v for p, v in self.places.items() if p[0] != int(head["i"])}
        elif k["a"] == "p":
            if int(k["i"]) not in self.images: self.errors.append(("no image", k)); return
            assert -1073741824 <= int(k["z"]) < 0
            self.places[int(k["i"]), int(k["p"])] = (col, row, {a: int(b) for a, b in k.items() if a in "crxywh"})
        elif k["a"] == "d":
            i = int(k["i"])
            self.places = {p: v for p, v in self.places.items() if p[0] != i or ("p" in k and p[1] != int(k["p"]))}
            if k["d"] == "I": self.images.pop(i, None)

    def picture(self, cols=COLS, rows=ROWS):
        im = Image.new("RGBA", (cols * CW, rows * CH))
        for (i, _), (col, row, k) in self.places.items():
            source = self.images[i].crop((k["x"], k["y"], k["x"] + k["w"], k["y"] + k["h"]))
            assert k["x"] + k["w"] <= self.images[i].width and k["y"] + k["h"] <= self.images[i].height
            im.paste(source.resize((k["c"] * CW, k["r"] * CH), Image.NEAREST), (col * CW, row * CH))
        for col, row, s in self.sixels: im.paste(s, (col * CW, row * CH), s)
        return im

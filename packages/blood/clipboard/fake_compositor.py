"""A Wayland compositor with a clipboard and nothing else, for the tests.

fake_compositor.py SOCKET ext   ext-data-control-v1 and two seats, "left" and "right", each with its own selections
fake_compositor.py SOCKET wsl   what WSLg has: core Wayland alone, whose focused window may read the clipboard. It
                                holds a BMP, and takes the first window's focus away again.
"""
import array, os, select, socket, struct, sys

path, mode = sys.argv[1], sys.argv[2]
listener = socket.socket(socket.AF_UNIX)
listener.bind(path)
listener.listen(8)

BMP = (b"BM" + struct.pack("<IHHI", 62, 0, 0, 54)
       + struct.pack("<IiiHHIIiiII", 40, 2, 1, 1, 24, 0, 8, 0, 0, 0, 0) + bytes([0, 0, 255, 255, 0, 0, 0, 0]))
GLOBALS = {
    "ext": [(1, "wl_seat", 7), (2, "wl_seat", 7), (3, "ext_data_control_manager_v1", 1)],
    "wsl": [(1, "wl_seat", 7), (4, "wl_data_device_manager", 3), (5, "wl_compositor", 4), (6, "wl_shm", 1), (7, "wl_shell", 1)],
}[mode]
selections = {}  # (seat, primary) -> Source
clients = []
focus_count = 0


def string(s):
    b = s.encode() + b"\0"
    return struct.pack("=I", len(b)) + b + b"\0" * (-len(b) % 4)


class Source:
    def __init__(self, client, id):
        self.client, self.id, self.mimes = client, id, []


class Client:
    def __init__(self, sock):
        self.sock, self.data, self.fds, self.next = sock, b"", [], 0xff000000
        self.objects, self.offers, self.devices = {1: ("display", None)}, {}, []
        self.surface = self.keyboard = None

    def send(self, id, opcode, body=b"", fd=None):
        message = struct.pack("=II", id, (8 + len(body)) << 16 | opcode) + body
        anc = [(socket.SOL_SOCKET, socket.SCM_RIGHTS, array.array("i", [fd]))] if fd is not None else []
        try:
            self.sock.sendmsg([message], anc)
        except OSError:
            pass

    def offer(self, device, mimes, source):
        self.next += 1
        self.offers[self.next] = source
        self.objects[self.next] = ("offer", None)
        self.send(device, 0, struct.pack("=I", self.next))
        for m in mimes:
            self.send(self.next, 0, string(m))
        return self.next

    def show(self, device, seat, primary):
        source = selections.get((seat, primary))
        id = self.offer(device, source.mimes, source) if source else 0
        self.send(device, 3 if primary else 1, struct.pack("=I", id))

    def request(self, id, opcode, body):
        kind, extra = self.objects.get(id, (None, None))
        u = lambda i: struct.unpack_from("=I", body, 4 * i)[0]

        def text(at):
            n = struct.unpack_from("=I", body, at)[0]
            return body[at + 4:at + 3 + n].decode(), at + 4 + (n + 3) // 4 * 4

        if kind == "display" and opcode == 0:
            self.send(u(0), 0, struct.pack("=I", 1))
            self.send(1, 1, struct.pack("=I", u(0)))
        elif kind == "display":
            self.objects[u(0)] = ("registry", None)
            for name, what, version in GLOBALS:
                self.send(u(0), 0, struct.pack("=I", name) + string(what) + struct.pack("=I", version))
        elif kind == "registry":
            what, at = text(4)
            new = struct.unpack_from("=I", body, at + 4)[0]
            self.objects[new] = (what, u(0))
            if what == "wl_seat":
                self.send(new, 0, struct.pack("=I", 3))
                self.send(new, 1, string("left" if u(0) == 1 else "right"))
        elif kind == "ext_data_control_manager_v1" and opcode == 0:
            self.objects[u(0)] = ("source", Source(self, u(0)))
        elif kind == "ext_data_control_manager_v1" and opcode == 1:
            seat = self.objects[u(1)][1]
            self.objects[u(0)] = ("device", seat)
            self.devices.append((u(0), seat))
            self.show(u(0), seat, False)
            self.show(u(0), seat, True)
        elif kind == "source" and opcode == 0:
            extra.mimes.append(text(0)[0])
        elif kind == "device" and opcode in (0, 2):
            key = (extra, opcode == 2)
            old, source = selections.get(key), self.objects[u(0)][1] if u(0) else None
            selections[key] = source
            if old:
                old.client.send(old.id, 1)
            for c in clients:
                for device, seat in c.devices:
                    if seat == extra:
                        c.show(device, seat, opcode == 2)
        elif kind == "offer" and mode == "ext" and opcode == 0:
            fd, source = self.fds.pop(0), self.offers[id]
            if source:
                source.client.send(source.id, 0, string(text(0)[0]), fd)
            os.close(fd)
        elif kind == "wl_data_device_manager" and opcode == 1:
            self.objects[u(0)] = ("core_device", None)
            self.devices.append((u(0), 1))
        elif kind == "wl_seat" and opcode == 1:
            self.keyboard = u(0)
            fd = os.open("/dev/null", os.O_RDONLY)
            self.send(u(0), 0, struct.pack("=II", 0, 0), fd)
            os.close(fd)
        elif kind == "wl_compositor":
            self.objects[u(0)] = ("surface", None)
        elif kind == "wl_shm":
            self.objects[u(0)] = ("pool", None)
            os.close(self.fds.pop(0))
        elif kind == "surface" and opcode == 6:
            global focus_count
            focus_count += 1
            self.send(self.keyboard, 1, struct.pack("=III", 1, id, 0))
            if focus_count == 1:
                self.send(self.keyboard, 2, struct.pack("=II", 2, id))
                return
            device = self.devices[0][0]
            self.send(device, 5, struct.pack("=I", self.offer(device, ["image/bmp"], None)))
        elif kind == "offer" and mode == "wsl" and opcode == 1:
            fd = self.fds.pop(0)
            os.write(fd, BMP)
            os.close(fd)

    def read(self):
        try:
            data, fds, _, _ = socket.recv_fds(self.sock, 65536, 16)
        except OSError:
            data, fds = b"", []
        self.fds += fds
        self.data += data
        while len(self.data) >= 8:
            id, head = struct.unpack_from("=II", self.data)
            if len(self.data) < head >> 16:
                break
            body, self.data = self.data[8:head >> 16], self.data[head >> 16:]
            self.request(id, head & 0xffff, body)
        return bool(data)


print("ready", flush=True)
while True:
    for sock in select.select([listener] + [c.sock for c in clients], [], [])[0]:
        if sock is listener:
            clients.append(Client(listener.accept()[0]))
            continue
        client = next(c for c in clients if c.sock is sock)
        if client.read():
            continue
        clients.remove(client)
        for key, source in list(selections.items()):
            if source and source.client is client:
                selections[key] = None
                for c in clients:
                    for device, seat in c.devices:
                        if seat == key[0]:
                            c.show(device, *key)

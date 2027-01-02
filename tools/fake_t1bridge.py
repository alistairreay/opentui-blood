#!/usr/bin/env python3
"""A stand-in for T1Bridge's Touch Bar service, started by t1bridge_test.sh.

Written from T1Bridge's docs/interfaces.md, "Touch Bar hardware IPC v1", and the order of events in
its service.rs: one client at a time, the acknowledgement leaves before the picture is shown, and the
last picture stays when a client goes. Anything the document forbids ends the run with "WRONG".

    fake_t1bridge.py SOCKET MODE [PICTURE.ppm]

MODE: normal, slow, queue (another client for the first second), busy (another client for good), deny,
hangup, unplugged, refuse, garbage, silent.
"""
import fcntl, mmap, os, select, socket, struct, sys, time

WIDTH, HEIGHT = 2170, 60
STRIDE, SIZE = WIDTH * 4, WIDTH * 4 * HEIGHT
F_GET_SEALS, SEALS = 1034, 7  # shrink, grow, and no more sealing
HELLO, REGISTER, SUBMIT = 1, 2, 3
HELLO_ACK, ACK, ERROR, RELEASED, INPUT = 0x8001, 0x8002, 0x8003, 0x9001, 0x9002
path, mode = sys.argv[1:3]
picture_path = sys.argv[3] if len(sys.argv) > 3 else None


def check(ok, what):
    if not ok:
        print(f"WRONG: {what}", flush=True)
        os._exit(99)


def packet(kind, request, body=b""):
    return struct.pack("<4sHHII", b"T1HW", 1, kind, len(body), request) + body


def receive(client):
    """One request, or None once the client is gone."""
    try:
        data, control, flags, _ = client.recvmsg(65536, socket.CMSG_SPACE(4 * 8), socket.MSG_CMSG_CLOEXEC)
    except ConnectionResetError:
        return None
    if not data:
        return None
    check(not flags & (socket.MSG_TRUNC | socket.MSG_CTRUNC), "truncated packet")
    check(len(data) >= 16, "short packet")
    magic, major, kind, length, request = struct.unpack_from("<4sHHII", data)
    check(magic == b"T1HW" and major == 1 and length == len(data) - 16 and request != 0, f"header {data[:16]}")
    files = []
    for level, kind_of_control, value in control:
        check(level == socket.SOL_SOCKET and kind_of_control == socket.SCM_RIGHTS, "other ancillary data")
        files += struct.unpack(f"<{len(value) // 4}i", value)
    check(len(files) == (1 if kind == REGISTER else 0), f"{len(files)} descriptors with message {kind}")
    return kind, request, data[16:], files


def serve(client, panel):
    """Answers how many pictures were shown."""
    shown = [0]
    try:
        talk(client, panel, shown)
    except (BrokenPipeError, ConnectionResetError):
        pass  # the client went; as in the real one, a picture not acknowledged is not shown
    return shown[0]


def talk(client, panel, shown):
    got = receive(client)
    if got is None:
        return
    kind, request, body, _ = got
    check(kind == HELLO and len(body) == 12, "first message is not Hello")
    minor, reserved, features = struct.unpack("<HHQ", body)
    check(reserved == 0 and features & ~0x27 == 0 and features & 1, f"features {features:#x}")
    if mode == "garbage":
        client.send(b"T1HW\x02\x00" + bytes(10))
        return
    if mode == "silent":
        time.sleep(30)
    client.send(packet(HELLO_ACK, request, struct.pack("<HHIIII", min(minor, 1), 0, WIDTH, HEIGHT, 1, 3)))
    memory, last_frame = None, 0
    while True:
        # Fingers and the Fn key come at any time.
        if shown[0] % 7 == 3:
            client.send(packet(INPUT, 0, struct.pack("<QBBH", time.monotonic_ns(), 1, 2, 0)
                               + struct.pack("<BBBBII", 0, 1, 1, 0, 5, 5) + struct.pack("<BBBBII", 1, 1, 1, 0, 2169, 59)))
        got = receive(client)
        if got is None:
            return
        kind, request, body, files = got
        if kind == REGISTER:
            check(memory is None and len(body) == 16, "second buffer")
            buffer, stride, size = struct.unpack("<IIQ", body)
            check(buffer != 0 and stride == STRIDE and size == SIZE, f"buffer {buffer} {stride} {size}")
            check(os.fstat(files[0]).st_size == SIZE and os.fstat(files[0]).st_nlink == 0, "file size")
            check(fcntl.fcntl(files[0], F_GET_SEALS) & SEALS == SEALS, "seals")
            memory = mmap.mmap(files[0], SIZE, mmap.MAP_SHARED, mmap.PROT_READ)
            os.close(files[0])
            if mode == "refuse":
                client.send(packet(ERROR, request, struct.pack("<I", 4)))
                continue
            client.send(packet(ACK, request))
        elif kind == SUBMIT:
            check(memory is not None and len(body) >= 16, "picture without a buffer")
            used, frame, damage = struct.unpack_from("<IQI", body)
            check(used == buffer and frame > last_frame and damage <= 64 and len(body) == 16 + 16 * damage, "SubmitFrame")
            last_frame = frame
            client.send(packet(ACK, request))
            panel[:] = memory[:]
            times.append(time.monotonic())
            time.sleep(0.1 if mode == "slow" else 0.006)
            check(panel == memory[:], "the buffer changed while it was ours")
            shown[0] += 1
            if picture_path and shown[0] == 200:
                keep(panel)
            if mode == "hangup" and shown[0] == 30:
                return
            client.send(packet(RELEASED, 0, struct.pack("<IQ", used, frame)))
            if mode == "unplugged" and shown[0] == 30:
                return
        else:
            check(False, f"message {kind}")


def keep(panel):
    with open(picture_path, "wb") as out:
        out.write(b"P6\n%d %d\n255\n" % (WIDTH, HEIGHT))
        out.write(b"".join(bytes((panel[i + 2], panel[i + 1], panel[i])) for i in range(0, SIZE, 4)))


times = []
listener = socket.socket(socket.AF_UNIX, socket.SOCK_SEQPACKET)
listener.bind(path)
listener.listen(128)
print("ready", flush=True)
if mode == "busy":
    time.sleep(30)
if mode == "queue":
    time.sleep(1)
panel = bytearray(SIZE)
# The client of the test, and whatever comes within a moment after it.
while select.select([listener], [], [], 20 if not times else 0.3)[0]:
    client, _ = listener.accept()
    if mode == "deny":
        client.close()
        continue
    shown = serve(client, panel)
    client.close()
    # Pictures that do not change are not sent, so only the end, with sound, tells the pace.
    rate = sum(t > times[-1] - 1 for t in times) if times else 0
    print(f"client gone, pictures {shown}, {rate} in the last second, strip {'lit' if any(panel) else 'dark'}", flush=True)
    if mode in ("garbage",):
        break
    times = times or [0.0]

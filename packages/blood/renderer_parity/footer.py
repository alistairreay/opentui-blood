"""Presses the same keys in both split-footer apps, each in its own tmux, and compares what the terminal
holds after every key: the screen, the scrollback and the colours.

Usage: python3 footer.py <built renderer_parity binary> <folder with footer.ts and @opentui/core>
"""
import os, random, re, subprocess, sys, time

BLOOD, TS = sys.argv[1], sys.argv[2]
SOCKET = "opentui-parity-%d" % os.getpid()

def tmux(*args):
    return subprocess.run(["tmux", "-L", SOCKET, "-f", "/dev/null", *args], capture_output=True, text=True).stdout

def start(name, command, cols, rows, lines):
    tmux("new-session", "-d", "-s", name, "-x", str(cols), "-y", str(rows), "sh")
    tmux("set-option", "-g", "status", "off")
    time.sleep(0.2)
    tmux("send-keys", "-t", name, "PS1='$ '; clear; for i in $(seq %d); do echo before $i; done; %s" % (lines, command), "Enter")

def screen(name):
    return tmux("capture-pane", "-p", "-e", "-S", "-", "-t", name).rstrip("\n") + "\nhistory " + tmux("display-message", "-p", "-t", name, "#{history_size} #{?cursor_flag,cursor row #{cursor_y},no cursor}")

def settle(names, was, wait):
    """Waits until both screens have changed and then stand still."""
    end = time.time() + wait
    now = {n: screen(n) for n in names}
    while time.time() < end:
        time.sleep(0.12)
        next_ = {n: screen(n) for n in names}
        if next_ == now and all(now[n] != was.get(n) for n in names) and clean(now["blood"]) == clean(now["original"]):
            break
        now = next_
    return now

def script(label, keys, cols=60, rows=20, lines=3, mode="footer"):
    for n in ("blood", "original"):
        tmux("kill-session", "-t", n)
    start("blood", "PARITY=%s %s" % (mode, BLOOD), cols, rows, lines)
    start("original", "cd %s; bun footer.ts" % TS, cols, rows, lines)
    time.sleep(1.6)
    now = {}
    steps = 0
    for key in [None, *keys]:
        if isinstance(key, tuple):
            for n in ("blood", "original"):
                tmux("resize-window", "-t", n, "-x", str(key[0]), "-y", str(key[1]))
        elif key:
            for n in ("blood", "original"):
                tmux("send-keys", "-t", n, "-l", key)
        now = settle(("blood", "original"), now, 2.0)
        if clean(now["blood"]) != clean(now["original"]):
            print("DIFFERENT %s at %r (step %d of %s)" % (label, key, steps, keys))
            for n in ("blood", "original"):
                print("--- %s\n%s" % (n, tmux("capture-pane", "-p", "-S", "-", "-t", n).rstrip()))
            a, b = (clean(now[n]) for n in ("blood", "original"))
            for i in range(max(len(a), len(b))):
                x, y = a[i] if i < len(a) else None, b[i] if i < len(b) else None
                if x != y:
                    print(i, *([] if x is None else [k for k in x if k not in (y or [])][:8]), "\n ", *([] if y is None else [k for k in y if k not in (x or [])][:8]))
                    break
            return False
        steps += 1
    for n in ("blood", "original"):
        tmux("kill-session", "-t", n)
    print("same %s: %d states" % (label, steps))
    return True

def cells(line, look):
    """The visible cells of a captured line; the text colour of a space shows nowhere."""
    out, i = [], 0
    while i < len(line):
        m = re.match(r"\x1b\[([\d;:]*)m", line[i:])
        if not m:
            c = line[i]
            shown = {k: v for k, v in look.items() if c != " " or k in ("bg", "7", "4", "9")}
            out.append((c, tuple(sorted(shown.items()))))
            i += 1
            continue
        i += m.end()
        codes = [c or "0" for c in m.group(1).split(";")]
        while codes:
            c = codes.pop(0)
            if c == "0": look.clear()
            elif c in ("38", "48"):
                n = 4 if codes[0] == "2" else 2
                look["fg" if c == "38" else "bg"] = tuple(codes[:n])
                codes = codes[n:]
            elif c == "39": look.pop("fg", None)
            elif c == "49": look.pop("bg", None)
            elif c in ("22", "23", "24", "25", "27", "28", "29"):
                for k in {"22": "12", "23": "3", "24": "4", "25": "5", "27": "7", "28": "8", "29": "9"}[c]: look.pop(k, None)
            else: look[c] = True
    while out and out[-1] == (" ", ()): out.pop()
    return out

def clean(text):
    # tmux carries colours over from line to line. The two programs are started by different commands.
    look = {}
    rows = [(l, cells(l, look)) for l in text.split("\n")]
    return [row for l, row in rows if "PARITY=" not in l and "bun footer.ts" not in l]

def bottom_prompt():
    """With the prompt on the last row the original writes over the line above it. The port does not."""
    start("blood", "PARITY=footer %s" % BLOOD, 60, 20, 30)
    time.sleep(1)
    tmux("send-keys", "-t", "blood", "-l", "p")
    time.sleep(0.5)
    lines = tmux("capture-pane", "-p", "-S", "-", "-t", "blood").split("\n")
    kept = lines.index("before 30") + 1 == lines.index("line 1")
    print("bottom prompt: %s" % ("nothing lost" if kept else "LOST A LINE"))
    return kept

ok = True
try:
    for mode in ("footer", "stdout"):
        ok &= script("lines " + mode, "pppplpp", mode=mode)
        ok &= script("open rows " + mode, "oopoepeewpo", mode=mode)
        ok &= script("text " + mode, "tcwtc", mode=mode)
    ok &= script("renderables", "bpbobslsb")
    ok &= script("heights early", "p=p=-p--p=lp")
    ok &= script("heights late", "ll=p==p---lp-p")
    ok &= script("resized", ["l", "p", (50, 20), "p", "o", (60, 20), "p", (60, 24), "p", "l", (60, 14), "p", "l", "p"])
    ok &= script("resized full", ["l", "l", (60, 14), "p", (60, 24), "p", "l", (45, 24), "p", "l"])
    ok &= script("replay", "lpbrpprl")
    ok &= script("whole height", "======pobl--p", rows=12)
    ok &= script("quit", ["l", "p", "q"])
    rng = random.Random(7)
    for i in range(int(os.environ.get("RANDOM_SCRIPTS", "6"))):
        ok &= script("random %d" % i, "".join(rng.choice("ppowelbstc=-") for _ in range(14)), cols=rng.choice([30, 45, 80]), rows=rng.choice([10, 16, 24]), lines=rng.choice([0, 3, 5]))
    ok &= bottom_prompt()
finally:
    tmux("kill-server")
sys.exit(0 if ok else 1)

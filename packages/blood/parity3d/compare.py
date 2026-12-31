"""Compares two outputs case by case: python3 compare.py original.txt blood.txt

Rows made only of numbers count as close when no number is more than 2 apart.
"""
import sys


def load(path):
    cases, name = {}, None
    for line in open(path):
        if line.startswith("## "):
            name = line[3:].strip()
            cases[name] = []
        else:
            cases[name].append(line.split())
    return cases


def close(a, b):
    try:
        return len(a) == len(b) and all(abs(int(x) - int(y)) <= 2 for x, y in zip(a, b))
    except ValueError:
        return False


original, blood = load(sys.argv[1]), load(sys.argv[2])
assert original.keys() == blood.keys(), "different cases"
for name, rows in original.items():
    pairs = list(zip(rows, blood[name], strict=True))
    same = sum(a == b for a, b in pairs)
    near = sum(a != b and close(a, b) for a, b in pairs)
    print(f"{name}: {len(pairs)} rows, {same} the same, {near} close, {len(pairs) - same - near} different")

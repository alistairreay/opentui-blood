"""Writes yoga_tests.blood from cases that `yoga_record.ts` took down. See README.md."""
import sys

groups = {}
for line in open(sys.argv[1]):
    name, ops, places = line.rstrip("\n").split("|")
    group, name = name.split("/")
    groups.setdefault(group, []).append((name, ops, places))


def snake(name):
    return "".join("_" + c.lower() if c.isupper() else c for c in name).strip("_")


out = ["/// Yoga's own layout tests, as the original OpenTUI lays them out. Written by `yoga_upstream.py`; do not edit.",
       "/// The cases are Copyright (c) Meta Platforms, Inc. and affiliates, under the MIT License; see opentui/LICENSE-YOGA.",
       "namespace core_parity", "",
       "fn check_upstream(cases: [str]) {",
       "    let at: u64 = 0",
       "    while at < cases.len() {",
       '        assert "${cases[at]}: ${play(cases[at + 1])}" == "${cases[at]}: ${cases[at + 2]};"',
       "        at += 3",
       "    }",
       "}", ""]
for group, cases in groups.items():
    out.append(f'test "yoga: {snake(group).replace("_", " ")}" {{')
    out.append("    check_upstream([")
    for case in cases:
        for text in case:
            assert not set('"\\${}') & set(text)
            out.append(f'        "{text}",')
    out.append("    ])")
    out.append("}")
    out.append("")
open(sys.argv[2], "w").write("\n".join(out[:-1]) + "\n")

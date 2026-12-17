#!/usr/bin/env python3
"""One colour, one author: the seed's accent for a palette and the name table's must be the same hex.

WHY. On 2026-12-17 seven of eight palettes rendered an accent that was not theirs. The seed was right, the
page stored it right, and the colour on screen came from the [data-pal="name"] table in the shell's
index.html instead - a second place where the same colour is written. Jade passed because its two values
agreed; Lime failed by one digit in green because they nearly did. accent.js's own header had already said
it: "a colour defined twice is a colour that will disagree with itself on the page nobody looked at."

So this compares the two, for every palette, using the name the seed itself emits - not a name guessed from
the palette's display name, which is how the two tables drifted apart in the first place.

Exit codes: 0 they agree, 1 they do not (named), 3 nothing was measured.
"""
import json
import os
import re
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CHROOT = os.path.join(ROOT, "build/live/includes.chroot")
ENGINE = os.path.join(CHROOT, "usr/local/bin/orion-palette")
PALETTES = os.path.join(CHROOT, "usr/share/orion/palette/palettes.json")
INDEX = os.path.join(CHROOT, "usr/share/orion/shell/index.html")


def seed(index, boot):
    home = tempfile.mkdtemp()
    state = os.path.join(home, ".config/orion")
    os.makedirs(state, exist_ok=True)
    with open(os.path.join(state, "palette.json"), "w") as fh:
        json.dump({"index": index, "boot": boot, "mode": "dark"}, fh)
    env = dict(os.environ, HOME=home, XDG_CONFIG_HOME=os.path.join(home, ".config"),
               ORION_PALETTE_DIR=os.path.join(CHROOT, "usr/share/orion/palette"))
    out = subprocess.run([ENGINE, "bootstrap"], capture_output=True, text=True, env=env)
    return out.stdout or ""


def main():
    try:
        boot = open("/proc/sys/kernel/random/boot_id").read().strip()
        palettes = json.load(open(PALETTES))["palettes"]
        html = open(INDEX, encoding="utf-8", errors="replace").read()
    except OSError as exc:
        print("COULD-NOT-RUN: %s" % exc)
        return 3
    table = {m.group(1): m.group(2) for m in re.finditer(
        r'\[data-pal="([a-z]+)"\]\{--ac:(#[0-9a-fA-F]{6})', html)}
    if not table:
        print("COULD-NOT-RUN: no [data-pal] accent rules were found in the shell, so there is nothing to compare")
        return 3

    bad = []
    checked = 0
    for i, p in enumerate(palettes):
        out = seed(i, boot)
        a = re.search(r'a="(#[0-9a-fA-F]{6})"', out)
        n = re.search(r'p="([a-z]+)"', out)
        if not a or not n:
            print("COULD-NOT-RUN: the seed for palette %d carried no accent or no name" % i)
            return 3
        name = n.group(1)
        if name not in table:
            bad.append("%s: the seed calls it '%s' and the name table has no such rule" % (p.get("name"), name))
            continue
        checked += 1
        if a.group(1).lower() != table[name].lower():
            bad.append("%s ('%s'): the seed says %s, the name table says %s"
                       % (p.get("name"), name, a.group(1), table[name]))
    if bad:
        print("FAIL: %d palette(s) where the seed and the name table write different accents:" % len(bad))
        for b in bad:
            print("  " + b)
        print("  One colour, one author. Until they agree, the accent a person picks is not the accent painted.")
        return 1
    print("PASS: %d palette(s), the seed's accent and the name table's agree for every one" % checked)
    return 0


if __name__ == "__main__":
    sys.exit(main())

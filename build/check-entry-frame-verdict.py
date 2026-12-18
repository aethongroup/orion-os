#!/usr/bin/env python3
"""Known-answer exercise for the boot-entry frame verdict.

Three steps on every run used to end "unmeasured" whatever their frames showed, so nobody
read them. The verdict is now a real one - drawn against not-drawn - and this is what
keeps it honest: a directory of black frames must not read as a rendered screen, a single
lit frame must be found and named, and an empty directory is not a pass.
"""
import pathlib
import subprocess
import sys
import tempfile

from PIL import Image

HERE = pathlib.Path(__file__).resolve().parent
VERDICT = HERE / "entry-frame-verdict.py"


def run(directory):
    r = subprocess.run([sys.executable, str(VERDICT), str(directory), "fixture"],
                       capture_output=True, text=True)
    return r.returncode, r.stdout.strip()


def black(directory, name):
    Image.new("RGB", (320, 200), (0, 0, 0)).save(pathlib.Path(directory) / (name + ".ppm"))


def lit(directory, name):
    im = Image.new("RGB", (320, 200), (0, 0, 0))
    # a block of text-sized white: what a drawn dialog or menu looks like next to a black
    # screen, and big enough that resizing for the measurement cannot average it away
    for y in range(80, 120):
        for x in range(40, 280):
            im.putpixel((x, y), (255, 255, 255))
    im.save(pathlib.Path(directory) / (name + ".ppm"))


with tempfile.TemporaryDirectory(prefix="orion-entry-frames-") as tmp:
    root = pathlib.Path(tmp)

    # every frame black: nothing was drawn, and that is not a pass
    black(root, "t005"); black(root, "t010"); black(root, "t015")
    code, out = run(root)
    assert code == 3, ("a black screen must not read as a rendered entry", code, out)
    assert "first_drawn=none" in out, out

    # one lit frame among black ones: found, named, and a measured result
    lit(root, "t020")
    code, out = run(root)
    assert code == 0, ("a drawn entry must be a measured result", code, out)
    assert "first_drawn=t020" in out, out
    assert "frames=4" in out, out

    # an empty directory is not a pass either
    empty = root / "empty"
    empty.mkdir()
    code, out = run(empty)
    assert code == 3, ("no frames is not a rendered entry", code, out)

print("PASS: black frames are unmeasured, one lit frame is found and named, an empty "
      "directory is not a pass")

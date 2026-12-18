#!/usr/bin/env python3
"""Known-answer exercise for the proof's majority tally.

The property that matters: a duplicated serial byte may cost a false negative, never a
false pass. A value that two copies agree on is used; a value that does not agree in two
copies is not used at all; and a corrupt value that does reach two copies is still
rejected by the exact comparison the verdict makes.
"""
import importlib.util
from pathlib import Path
import sys
import tempfile

HERE = Path(__file__).resolve().parent
tmp = tempfile.mkdtemp(prefix="orion-tally-")
sys.argv = ["fixture", str(Path(tmp) / "fixture.iso"), str(Path(tmp) / "out")]
spec = importlib.util.spec_from_file_location("dm", HERE / "check-lightdm-boot.py")
dm = importlib.util.module_from_spec(spec)
spec.loader.exec_module(dm)

CLEAN = """known=orion-serial-known-answer
user=orion
graphical=active
manager=active
shell_pids=1774
visible_windows=6291458
greeter_pids=
xorg_pids=1256
xorg_user=root
lightdm_starts=1
session_starts=1
failed_units=
--- journal ---
"""


def dirty(text, old, new):
    return text.replace(old, new)


# three clean copies: every fact resolves
values, copies = dm.tally(CLEAN * 3)
assert values["user"] == "orion" and values["greeter_pids"] == "", values
assert values["known"] == dm.REQUIRED["known"], values
assert values["lightdm_starts"] == "1" and values["session_starts"] == "1", values
assert len(copies["user"]) == 3, copies

# one copy carrying the duplicated byte that actually happened: majority repairs it
values, _ = dm.tally(CLEAN + dirty(CLEAN, "user=orion", "user=oriion") + CLEAN)
assert values["user"] == "orion", ("one duplicated byte must not decide the fact", values)

# a duplicated byte inside a value the run really saw
values, _ = dm.tally(CLEAN + dirty(CLEAN, "manager=active", "manager=actiive") + CLEAN)
assert values["manager"] == "active", values

# a corrupted key name is ignored, not read as another key
values, _ = dm.tally(CLEAN + dirty(CLEAN, "user=", "uuser=") + CLEAN)
assert values["user"] == "orion" and "uuser" not in values, values

# two copies dirty: the majority now carries the corrupt value, so the exact comparison
# is what stops it. A false negative is allowed; a false pass is not.
values, _ = dm.tally(CLEAN + dirty(CLEAN, "user=orion", "user=oriion")
                     + dirty(CLEAN, "user=orion", "user=oriion"))
assert values["user"] == "oriion", values
assert values["user"] != dm.REQUIRED["user"], ("a corrupt majority must not satisfy the verdict", values)

# the same byte duplicated in all three copies is the worst case, and still fails the
# comparison rather than passing it
values, _ = dm.tally(dirty(CLEAN, "user=orion", "user=oriion") * 3)
assert values["user"] == "oriion" and values["user"] != dm.REQUIRED["user"], values

# a single copy is not a fact: two agreeing copies are the bar
values, _ = dm.tally(CLEAN)
assert "user" not in values, values

# The frame check is the other half of the verdict: a black frame must not count as a
# desktop. 18 Dec's frames were all black after the kernel console blanked at 600 s, and
# the old check treated any saved PNG as evidence.
from PIL import Image

Image.new("RGB", (64, 64), (0, 0, 0)).save(dm.out / "black.png")
assert dm.lit_pixels("black") == 0, "a black frame must carry no content"
canvas = Image.new("RGB", (64, 64), (0, 0, 0))
for x in range(0, 64, 2):
    canvas.putpixel((x, 32), (255, 255, 255))
canvas.save(dm.out / "lit.png")
assert dm.lit_pixels("lit") > 0, "a frame with content must carry some"
assert dm.lit_pixels("never-written") == 0, "a missing frame is not evidence"

print("PASS: majority repairs one bad copy, never invents a fact, cannot turn a "
      "duplicated byte into a passing value, and a black frame is not a desktop")

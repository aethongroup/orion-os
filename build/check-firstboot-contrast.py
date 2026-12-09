#!/usr/bin/env python3
"""Render the first-boot window and read the pixels of every button.

A stylesheet that sets a colour is not proof that a label can be read. Adwaita paints
button faces with a background image, which sits on top of a background-color, so
`color: #eef1f8` on a `background-color: #1b2138` button came out as near-white text
on a near-white face: run 48028503317's no-network frame shows two empty white bars
where "Try again" and "Add Windows support" belong. So this builds the window the way
the installed system does, lays it out offscreen, and measures the face against the
label from the rendered pixels.

Each state is built fresh and its state change is applied before the tree is laid out:
a box packed after the window is already allocated is handed 1x1 in a bare X server,
which would read as a defect in the layout rather than in the test.

A button passes when its own pixels contain a face and a label at 4.5:1 or better.

usage: xvfb-run -a python3 build/check-firstboot-contrast.py [--source PATH] [--save DIR]
"""
import argparse
import importlib.machinery
import importlib.util
import os
import sys

# importing the first-boot program must not leave a .pyc beside it: that directory
# is the live image, so a stray __pycache__ would ship inside /usr/local/bin
sys.dont_write_bytecode = True

WANT = 4.5
WIDTH = 780
HEIGHT = 700


def load(source):
    loader = importlib.machinery.SourceFileLoader("orion_firstboot", source)
    spec = importlib.util.spec_from_loader("orion_firstboot", loader)
    mod = importlib.util.module_from_spec(spec)
    loader.exec_module(mod)
    return mod


def lum(rgb):
    def ch(v):
        v = v / 255.0
        return v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4
    return 0.2126 * ch(rgb[0]) + 0.7152 * ch(rgb[1]) + 0.0722 * ch(rgb[2])


def contrast(a, b):
    la, lb = lum(a), lum(b)
    hi, lo = max(la, lb), min(la, lb)
    return (hi + 0.05) / (lo + 0.05)


def pixels(pb):
    data = pb.get_pixels()
    n = pb.get_n_channels()
    rs = pb.get_rowstride()
    grid = []
    for y in range(pb.get_height()):
        row = []
        base = y * rs
        for x in range(pb.get_width()):
            i = base + x * n
            row.append((data[i], data[i + 1], data[i + 2]))
        grid.append(row)
    return grid


def modal(colours):
    counts = {}
    for c in colours:
        counts[c] = counts.get(c, 0) + 1
    return max(counts.items(), key=lambda kv: kv[1])


def measure(grid, x0, y0, w, h, inset=7):
    """Face against label inside one button, from its rendered pixels."""
    xs, ys = max(0, x0 + inset), max(0, y0 + inset)
    xe, ye = min(len(grid[0]), x0 + w - inset), min(len(grid), y0 + h - inset)
    if xe - xs < 8 or ye - ys < 8:
        return None, "allocation %dx%d, too small to hold a label" % (w, h)
    box = [grid[y][x] for y in range(ys, ye) for x in range(xs, xe)]
    face, _ = modal(box)
    fl = lum(face)
    label = [c for c in box if abs(lum(c) - fl) > 0.02]
    if len(label) < 20:
        return 0.0, "no label pixels at all (face %s)" % (str(face),)
    # The label colour is the one that differs MOST from the face, not the one that
    # appears most often. Antialiased text is mostly blends: in run 48252197156 the
    # retry button's label is #eef1f8 over #1b2138, which is 14.1:1, but only 17 of its
    # 326 label pixels are that colour - the most common label pixel was a 3.35:1 blend
    # on the edge of a glyph. Reading the modal colour failed a button nobody would
    # struggle to read, and the same rule would pass a dim label whose blends happened
    # to be common. The extreme is the text; the blends lie between it and the face.
    counts = {}
    for c in label:
        counts[c] = counts.get(c, 0) + 1
    floor = max(10, len(label) // 500)
    strong = [c for c, n in counts.items() if n >= floor]
    lc = max(strong or list(counts), key=lambda c: abs(lum(c) - fl))
    return contrast(face, lc), "face %s label %s over %d label px" % (str(face), str(lc), len(label))


def pump(times=60):
    """Run queued work, including the idle callbacks that build a state.

    GTK's own events_pending() says nothing about idle callbacks, and every state in
    this window is applied from one.
    """
    from gi.repository import GLib
    ctx = GLib.MainContext.default()
    for _ in range(times):
        for _ in range(400):
            if not ctx.pending():
                break
            ctx.iteration(False)


def buttons(root):
    import gi
    gi.require_version("Gtk", "3.0")
    from gi.repository import Gtk
    found = []

    def walk(w):
        if isinstance(w, Gtk.Button) and w.get_visible() and w.get_realized():
            found.append(w)
        if isinstance(w, Gtk.Container):
            for c in w.get_children():
                walk(c)
    walk(root)
    return found


def render(mod, change):
    """Build the window, apply one state, then lay it out offscreen and grab it."""
    import gi
    gi.require_version("Gtk", "3.0")
    from gi.repository import Gtk
    apps = [
        {"id": "prism", "name": "PRISM", "kind": "deb"},
        {"id": "lucid", "name": "LUCID", "kind": "unavailable",
         "why": "no Linux .deb in the newest releases"},
    ]
    state = {"apps": {}, "wine": "unset"}
    win, _start = mod.build_ui(apps, state, {})
    win.show_all()
    pump()
    if change is not None:
        change(state)
        pump()
    outer = win.get_child()
    win.remove(outer)
    off = Gtk.OffscreenWindow()
    off.add(outer)
    off.set_size_request(WIDTH, HEIGHT)
    off.show_all()
    pump()
    return off, state, off.get_pixbuf()


def check(name, off, state, pb, save):
    from gi.repository import Gdk
    grid = pixels(pb)
    print("-- %s: %dx%d" % (name, pb.get_width(), pb.get_height()))
    if save:
        os.makedirs(save, exist_ok=True)
        pb.savev(os.path.join(save, "firstboot-%s.png" % name), "png", [], [])
    bad = []
    root = off.get_child()
    for b in buttons(root):
        # the frame is the offscreen window, and the tree sits inside its margins
        x, y = b.translate_coordinates(off, 0, 0)
        a = b.get_allocation()
        ratio, why = measure(grid, x, y, a.width, a.height)
        if ratio is None:
            print("   %-22s %s" % (b.get_label(), why))
            continue
        verdict = "readable" if ratio >= WANT else "UNREADABLE"
        print("   %-22s %5.2f:1  %s  %s" % (b.get_label(), ratio, verdict, why))
        if ratio < WANT:
            bad.append(b.get_label())
    return bad


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--source", default="build/live/includes.chroot/usr/local/bin/orion-firstboot")
    ap.add_argument("--save", default=None, help="write the captured frames here")
    a = ap.parse_args()
    if not os.environ.get("DISPLAY"):
        print("needs a display: run it under xvfb-run -a", file=sys.stderr)
        return 2
    mod = load(a.source)
    states = [
        ("waiting", None),
        ("no-network", lambda st: st["_ui"]["finished"]("no-network", None)),
        ("ready", lambda st: st["_ui"]["finished"]("apps-done", None)),
    ]
    bad = []
    for name, change in states:
        off, state, pb = render(mod, change)
        bad += check(name, off, state, pb, a.save)
    if bad:
        print("FAIL: no readable label on: %s" % ", ".join(sorted(set(bad))))
        return 1
    print("PASS: every button label reads at %.1f:1 or better" % WANT)
    return 0


if __name__ == "__main__":
    sys.exit(main())

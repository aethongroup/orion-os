#!/usr/bin/env python3
"""Write the files the launcher reads, before the image is built.

The desktop cannot list what it cannot see. ORION's shell draws its grid from its own
built-in apps and merges whatever it finds in /usr/share/orion/apps.d/ beside them, so a
program that is installed but has no entry there is, from where a person sits, not
installed at all. This writes one small file per program, in the shape that shell reads:

    {id, name_en, name_ar, exec, kind}

`kind` is the shell's own vocabulary: app, media and system become categories in the
grid, cmd puts the row in Tools. A row whose kind is cmd goes to tools.d instead and the
launcher never sees it: a tile that runs a bare command does nothing a person can watch
happen, so git and python belong in the terminal, where they work.

`opens` is not written here. In the shell that field is the document a program opens when
it launches, and an entry that names one is a program with a file attached, not a
classification. Nothing the image ships opens a document on start, so no entry carries it.

It runs at build time, from build.sh, so the entries are in the image from the first
frame - not created on first boot, where a slow or offline first boot would leave the
desktop empty and the programs invisible.

Three things it refuses, because each one puts a tile on the desktop that opens nothing:
  - an entry for a program the image does not install;
  - an entry whose kind the shell does not understand;
  - a .deb row the chroot hook does not install.

  python3 build/make-app-registry.py [--root REPO] [--check]
"""
import argparse
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
MANIFEST = os.path.join(HERE, "preinstall.json")
PACKAGE_LIST = os.path.join(HERE, "live/package-lists/orion.list.chroot")
HOOK = os.path.join(HERE, "live/hooks/live/0100-orion.hook.chroot")
ICONS = os.path.join(HERE, "app-icons")
KINDS = ("app", "media", "system", "cmd")

problems = []


def bad(msg):
    problems.append(msg)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", default=os.path.dirname(HERE))
    ap.add_argument("--check", action="store_true", help="only report, write nothing")
    a = ap.parse_args()
    with open(MANIFEST, encoding="utf-8") as fh:
        man = json.load(fh)

    chroot = os.path.join(a.root, "build/live/includes.chroot")
    appsd = os.path.join(chroot, "usr/share/orion/apps.d")
    toolsd = os.path.join(chroot, "usr/share/orion/tools.d")
    skel = os.path.join(chroot, "etc/skel")

    listed = set()
    with open(PACKAGE_LIST, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if line and not line.startswith("#"):
                listed.add(line)

    entries = []
    for row in man.get("apt") or []:
        # A part-two row is checked against the part-two set, not against this image's
        # package list: it is not installed here, so demanding it here would either fail
        # the build or force the base to keep the weight the split exists to remove.
        if row.get("part") != "part2" and row["pkg"] not in listed:
            bad("%s: %s is not in package-lists/orion.list.chroot" % (row["id"], row["pkg"]))
        entries.append(row)
    for row in man.get("deb") or []:
        if not row.get("exec", "").startswith("/"):
            bad("%s: an installed .deb program needs the absolute path it runs from" % row["id"])
        entries.append(row)

    seen = set()
    for row in entries:
        if row["id"] in seen:
            bad("%s: listed twice" % row["id"])
        seen.add(row["id"])
        if row.get("kind") not in KINDS:
            bad("%s: kind must be one of %s, not %r" % (row["id"], ", ".join(KINDS), row.get("kind")))
        if "opens" in row:
            bad("%s: opens is a document a program opens, not a classification; use kind" % row["id"])
        if not (row.get("name") or {}).get("en") or not (row.get("name") or {}).get("ar"):
            bad("%s: needs a name in both languages" % row["id"])
        if not (row.get("exec") or "").strip():
            bad("%s: needs the command it runs from" % row["id"])
        # A program on the desktop without a symbol is a tile with its first letter in it, and
        # two programs that share a first letter then look like each other. The shell falls back
        # to the letter silently, so nothing else would ever report it: this refuses instead.
        if row.get("kind") != "cmd":
            icon = row.get("icon")
            if not icon:
                bad("%s: no icon, so its tile would be a letter (add \"icon\": \"%s.png\")"
                    % (row["id"], row["id"]))
            elif not os.path.exists(os.path.join(ICONS, icon)):
                bad("%s: icon %s is not in build/app-icons" % (row["id"], icon))

    # A .deb row the chroot hook does not install is the same failure as a package that
    # is not in the list: a tile on the desktop that opens nothing.
    if man.get("deb"):
        try:
            hook = open(HOOK, encoding="utf-8").read()
        except OSError as exc:
            hook = ""
            bad("cannot read the chroot hook: %s" % exc)
        # the exact selection the hook installs from, not a printed sentence that a
        # wording change would break without anything being wrong
        if hook and 'a.get("preinstall") and a.get("kind") == "deb" and a.get("part") != "part2"' not in hook:
            bad("the chroot hook does not install the preinstall .deb files")

    if problems:
        print("FAIL: the preinstall manifest and the image disagree")
        for p in problems:
            print("  " + p)
        return 1
    if a.check:
        base = [r for r in entries if r.get("part") != "part2"]
        programs = [r for r in base if r["kind"] != "cmd"]
        print("PASS: %d programs on the desktop, %d tools beside them, every one installed by this image"
              " (%d rows belong to part two and are not counted)"
              % (len(programs), len(base) - len(programs), len(entries) - len(base)))
        return 0

    for d in (appsd, toolsd):
        os.makedirs(d, exist_ok=True)
        # a program taken out of the manifest must lose its entry too: a file left
        # behind is a tile on the desktop for something the image no longer installs
        for name in os.listdir(d):
            if name.endswith(".json") or name.endswith(".png"):
                os.unlink(os.path.join(d, name))
    # A row whose part is part2 is not this image's business: it belongs to the second
    # part, which carries its own entries when it is installed. Writing one here would be
    # a tile on the base desktop for a program the base does not install - the exact
    # failure this file exists to prevent.
    base_entries = [r for r in entries if r.get("part") != "part2"]
    for row in base_entries:
        doc = {
            "id": row["id"],
            "name_en": row["name"]["en"],
            "name_ar": row["name"]["ar"],
            "exec": row["exec"],
            "kind": row["kind"],
        }
        if row.get("icon"):
            doc["icon"] = row["icon"]
        dest = toolsd if row["kind"] == "cmd" else appsd
        if row.get("icon"):
            # beside the entry, which is where the shell resolves it: node(APPS_D + "/" + icon)
            with open(os.path.join(ICONS, row["icon"]), "rb") as src, \
                    open(os.path.join(dest, row["icon"]), "wb") as dst:
                dst.write(src.read())
        with open(os.path.join(dest, "%s.json" % row["id"]), "w", encoding="utf-8") as fh:
            json.dump(doc, fh, indent=1, ensure_ascii=False)
            fh.write("\n")

    for seed in man.get("seeds") or []:
        path = os.path.join(skel, seed["path"])
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(seed["content"])

    print("wrote %d entries to apps.d and %d to tools.d, and %d first-run seeds to etc/skel"
          " (%d rows are part two and are not in this image)"
          % (len([r for r in base_entries if r["kind"] != "cmd"]),
             len([r for r in base_entries if r["kind"] == "cmd"]),
             len(man.get("seeds") or []),
             len(entries) - len(base_entries)))
    return 0


if __name__ == "__main__":
    sys.exit(main())

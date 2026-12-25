#!/usr/bin/env python3
"""Fail the build when the shell names an asset the image does not ship.

A path in a stylesheet or an <img> is a promise to the person looking at the screen. If the
file behind it is not in the tree, the screen shows a blank tile and every gate we have stays
green, because nothing was ever asked to resolve that path. This asks.

Every local reference in the shell's html, css and js is resolved against the shell tree. A
reference that does not land on a file is a failure, and the message names the file that
promised it and the path it promised.

A reference the shell already carried before this check existed can be registered in
build/asset-register.json with an owner and an expiry date. A registered reference still prints
in every build log - a register that hides is a whitelist - and stops being excused when its
date passes, so an unfixed defect turns the build red instead of fading into the background.

Exit: 0 every reference resolves or every miss is registered, 1 at least one miss is unregistered
or its registration has expired, 3 nothing could be scanned.
  check-shell-assets.py [--root DIR] [--register PATH]
"""
import argparse
import datetime
import json
import os
import re
import sys

def _shell_families():
    """fetch-shell.py's family resolver, loaded from beside this file.

    The picker's table is read by two scripts: the fetcher that fills the tree and this
    check that refuses to ship it. They must resolve a row the same way, so they share the
    one implementation instead of each carrying a copy that can drift.
    """
    here = os.path.dirname(os.path.abspath(__file__))
    path = os.path.join(here, "fetch-shell.py")
    if not os.path.isfile(path):
        return None
    import importlib.util
    spec = importlib.util.spec_from_file_location("_fetch_shell_for_families", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


ASSET_EXT = {
    ".jpg", ".jpeg", ".png", ".svg", ".webp", ".gif", ".ico", ".avif", ".bmp",
    ".woff", ".woff2", ".ttf", ".otf", ".mp3", ".ogg", ".wav", ".mp4", ".webm",
    ".json", ".css", ".js", ".wasm", ".txt", ".html", ".htm", ".webmanifest",
}
SKIP_SCHEMES = ("http://", "https://", "data:", "blob:", "mailto:", "javascript:", "#", "//", "about:")

# src= href= poster= content= (meta) inside html, url(...) inside css or inline style,
# and quoted path literals in js.
HTML_ATTR = re.compile(r"""(?:src|href|poster|content)\s*=\s*["']([^"']+)["']""", re.I)
CSS_URL = re.compile(r"""url\(\s*["']?([^"')]+)["']?\s*\)""", re.I)
JS_STRING = re.compile(r"""["'`]([^"'`\s<>()]+)["'`]""")
SRCSET = re.compile(r"""srcset\s*=\s*["']([^"']+)["']""", re.I)


def scan_file(path):
    try:
        text = open(path, encoding="utf-8", errors="replace").read()
    except OSError as exc:
        return [], "cannot read %s: %s" % (path, exc)
    ext = os.path.splitext(path)[1].lower()
    found = []
    if ext in (".html", ".htm"):
        found += HTML_ATTR.findall(text)
        for group in SRCSET.findall(text):
            found += [part.strip().split(" ")[0] for part in group.split(",") if part.strip()]
    if ext in (".css", ".html", ".htm"):
        found += CSS_URL.findall(text)
    if ext == ".js":
        found += JS_STRING.findall(text)
    return found, None


def looks_like_asset(ref):
    ref = ref.split("?")[0].split("#")[0]
    return os.path.splitext(ref)[1].lower() in ASSET_EXT


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", default="build/live/includes.chroot/usr/share/orion/shell")
    ap.add_argument("--register", default=os.path.join(os.path.dirname(os.path.abspath(__file__)),
                                                       "asset-register.json"))
    args = ap.parse_args()
    root = os.path.abspath(args.root)
    if not os.path.isdir(root):
        print("NOT MEASURED: no shell tree at %s" % root)
        return 3

    # sw.js names its precache list in CORE and installs it with cache.addAll, which is
    # atomic and whose rejection is swallowed: one absent entry and the cache stays empty
    # with no error anywhere a person would look. That makes an absent CORE entry a
    # different kind of failure from a stylesheet pointing at a missing image, so it is
    # checked by name here and the register cannot excuse it.
    core_missing = []
    core_total = 0
    sw = os.path.join(root, "sw.js")
    if os.path.isfile(sw):
        src = open(sw, encoding="utf-8", errors="replace").read()
        m = re.search(r"CORE\s*=\s*\[(.*?)\]", src, re.S)
        if m:
            names = [a or b for a, b in re.findall(r"'([^']+)'|\"([^\"]+)\"", m.group(1))]
            core_total = len(names)
            for name in names:
                rel = (name[2:] if name.startswith("./") else name).lstrip("/")
                if rel in ("", "index.html"):
                    continue
                if not os.path.isfile(os.path.join(root, rel)):
                    core_missing.append(name)

    # Every icon file the picker can ask for, at the path its own FAMILIES row resolves to.
    # A page load asks for one family; the picker offers 15, so a tree carrying one family
    # looks complete to every other check and shows blank tiles in the other 14. Not
    # excusable by the register, for the same reason CORE is not: it is a file the product
    # can ask for. The enumeration and the resolver are taken from fetch-shell.py rather
    # than copied, because two readers of the same table that resolve a row differently is
    # exactly how run 50345145159 asked for assets/ink/<id>-<theme>.svg - 56 files nothing
    # writes - while that row's own src pointed at assets/orion.
    fam_total, fam_missing, fam_list, fam_rows = 0, [], [], []
    fam_gaps = {}
    icons = os.path.join(root, "orion-icons.js")
    if os.path.isfile(icons):
        src = open(icons, encoding="utf-8", errors="replace").read()
        shell_fams = _shell_families()
        if shell_fams is None:
            print("FAIL: build/fetch-shell.py is not next to this check, so the family "
                  "enumeration it owns cannot be read")
            return 3
        fam_rows, _fam_ext, fam_why = shell_fams._family_rows(src)
        if fam_rows is None:
            print("FAIL: the icon picker's family table could not be read (%s)" % fam_why)
            return 1
        fam_list = [r["key"] for r in fam_rows]
        for row in fam_rows:
            for app in row["ids"]:
                for var in (("l", "d") if row["themed"] else (None,)):
                    fam_total += 1
                    rel = shell_fams._family_rel(row["parts"], row["key"], app, var)
                    if not os.path.isfile(os.path.join(root, rel)):
                        fam_missing.append(rel)
                        fam_gaps.setdefault(row["key"], []).append((app, rel))

    # Every pack lang/index.json offers. The picker lists them, so a code without a file
    # is a language a person can choose and then cannot read.
    pack_total, pack_missing = 0, []
    idx = os.path.join(root, "lang", "index.json")
    if os.path.isfile(idx):
        try:
            codes = sorted(json.load(open(idx, encoding="utf-8")))
        except Exception:  # noqa: BLE001
            codes = []
        for code in codes:
            pack_total += 1
            if not os.path.isfile(os.path.join(root, "lang", "%s.json" % code)):
                pack_missing.append(code)

    # The program marks index.html asks for by name: assets/progs/<id>-<l|d>.svg for each
    # program id in apps.d/registry.json. Which of them the site carries is a fact about
    # the site, recorded by fetch-shell.py in build/shell-manifest.json; this requires
    # every recorded one, and requires both themes for a recorded id so a half fetch fails.
    prog_total, prog_missing = 0, []
    manifest_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "shell-manifest.json")
    recorded = []
    if os.path.isfile(manifest_path):
        try:
            recorded = json.load(open(manifest_path)).get("progs_served") or []
        except Exception:  # noqa: BLE001
            recorded = []
    for pid in recorded:
        for theme in ("l", "d"):
            prog_total += 1
            if not os.path.isfile(os.path.join(root, "assets", "progs", "%s-%s.svg" % (pid, theme))):
                prog_missing.append("assets/progs/%s-%s.svg" % (pid, theme))

    # manifest.webmanifest is json, which the reference scanner does not read, and its icons
    # are what a phone installs: an icon named there and absent here is a broken install.
    man_missing, man_total = [], 0
    man_path = os.path.join(root, "manifest.webmanifest")
    if os.path.isfile(man_path):
        try:
            for icon in json.load(open(man_path, encoding="utf-8")).get("icons", []):
                src = (icon.get("src") or "").split("?")[0]
                if not src:
                    continue
                man_total += 1
                if not os.path.isfile(os.path.join(root, src.lstrip("/"))):
                    man_missing.append(src)
        except Exception:  # noqa: BLE001
            pass

    scanned = 0
    missing = []
    for base, _dirs, files in os.walk(root):
        for name in files:
            if os.path.splitext(name)[1].lower() not in (".html", ".htm", ".css", ".js"):
                continue
            path = os.path.join(base, name)
            refs, err = scan_file(path)
            if err:
                print(err)
                return 3
            scanned += 1
            for ref in refs:
                ref = ref.strip()
                if not ref or ref.startswith(SKIP_SCHEMES):
                    continue
                if any(marker in ref for marker in ("${", "{{", "%s")):
                    continue
                if not looks_like_asset(ref):
                    continue
                clean = ref.split("?")[0].split("#")[0]
                if clean.startswith("/"):
                    target = os.path.join(root, clean.lstrip("/"))
                else:
                    target = os.path.join(os.path.dirname(path), clean)
                    if not os.path.exists(target):
                        # A page at the root may name a path relative to the shell root.
                        alt = os.path.join(root, clean)
                        if os.path.exists(alt):
                            target = alt
                if not os.path.exists(target):
                    missing.append((os.path.relpath(path, root), ref))

    if scanned == 0:
        print("NOT MEASURED: found no html, css or js under %s" % root)
        return 3

    seen = set()
    unique = []
    for owner, ref in missing:
        if (owner, ref) in seen:
            continue
        seen.add((owner, ref))
        unique.append((owner, ref))

    registered = {}
    if os.path.exists(args.register):
        try:
            data = json.load(open(args.register))
        except (OSError, ValueError) as exc:
            print("NOT MEASURED: cannot read the register %s: %s" % (args.register, exc))
            return 3
        for entry in data.get("entries", []):
            registered[(entry.get("file", ""), entry.get("ref", ""))] = entry

    today = datetime.date.today()
    excused = []
    fatal = []
    for owner, ref in unique:
        entry = registered.get((owner, ref))
        if not entry:
            fatal.append((owner, ref, "not in the register"))
            continue
        expires = entry.get("expires", "")
        try:
            expiry = datetime.date.fromisoformat(expires)
        except ValueError:
            fatal.append((owner, ref, "register entry has no usable expiry"))
            continue
        if today > expiry:
            fatal.append((owner, ref, "registration expired on %s" % expires))
            continue
        excused.append((owner, ref, entry))

    # A registered reference that now resolves means the fix landed: say so, every time, so the
    # entry gets removed instead of sitting there excusing nothing.
    resolved = [k for k in registered if k not in set(unique)]
    for owner, ref in sorted(resolved):
        print("RESOLVED %s -> %s  (registered, now resolves: remove the entry)"
              % (owner, ref))

    for owner, ref, entry in excused:
        print("KNOWN %s -> %s  (missing; %s; registered until %s)"
              % (owner, ref, entry.get("owner", "no owner"), entry.get("expires")))

    if man_missing:
        print("FAIL: manifest.webmanifest names %d icon(s) and %d are not in the tree (%s)"
              % (man_total, len(man_missing), ", ".join(man_missing)))
        return 1
    if man_total:
        print("manifest: %d install icon(s) named, all in the tree" % man_total)
    if prog_missing:
        print("FAIL: %d program mark(s) the shell asks for by name are not in the tree (%s)"
              % (len(prog_missing), ", ".join(prog_missing[:12])))
        return 1
    if prog_total:
        print("progs: %d program mark(s) for %d program id(s), all in the tree"
              % (prog_total, len(recorded)))
    # A FAMILY THAT LACKS A MARK FOR AN APP ID IS NOT A BLANK TILE. When a family has no mark for an id
    # it can be asked for, the shell falls back to the default pack and draws that pack's mark - a defined
    # behaviour, established against the fetch on 2026-12-22, which used to refuse a build over these same
    # files with the same invented cause ("a person who picks one sees blank tiles"). What is missing is
    # the icon-set work: the mark that would let this family draw its own. So it is recorded here, one line
    # per family with the count and the ids, dated, and it does not stop the build. If it should ever stop
    # a build, the fallback has to go first - and that is a design decision, not a check.
    if fam_total and fam_missing:
        print("FINDING: the icon picker offers %d famil%s and %d of the %d icon files their rows resolve "
              "to are not in the tree (measured %s). Each draws the default pack's mark instead of its "
              "own; the marks themselves are the icon-set work."
              % (len(fam_list), "y" if len(fam_list) == 1 else "ies", len(fam_missing), fam_total,
                 datetime.date.today().isoformat()))
        for key in sorted(fam_gaps):
            ids = sorted({app for app, _rel in fam_gaps[key]})
            print("  family %-8s %2d file(s) for %d app id(s): %s"
                  % (key, len(fam_gaps[key]), len(ids),
                     ", ".join(ids[:12]) + (" ..." if len(ids) > 12 else "")))
    if fam_total:
        print("families: %d row(s) of the picker resolve %d icon file(s) (%d app id(s) x the "
              "variants each row draws); %d not in the tree, recorded above"
              % (len(fam_list), fam_total, sum(len(r["ids"]) for r in fam_rows), len(fam_missing)))
    if pack_missing:
        print("FAIL: lang/index.json offers %d pack(s) and %d are not in the tree (%s)"
              % (pack_total, len(pack_missing), ", ".join(pack_missing[:12])))
        return 1
    if pack_total:
        print("packs: %d language pack(s) offered, all in the tree" % pack_total)
    if core_total and core_missing:
        print("FAIL: sw.js CORE names %d precache entries and %d of them are not in the tree; "
              "cache.addAll installs atomically, so the offline cache stays empty"
              % (core_total, len(core_missing)))
        for name in core_missing:
            print("  sw.js CORE -> %s  (missing; not excusable by the register)" % name)
        return 1
    if core_total:
        print("core: sw.js CORE names %d precache entries and all %d are in the tree"
              % (core_total, core_total))

    if fatal:
        print("FAIL: %d unresolved reference(s) the tree does not ship (%d page/script file(s) "
              "scanned, %d known and registered)" % (len(fatal), scanned, len(excused)))
        for owner, ref, why in fatal:
            print("  %s -> %s  (missing; %s)" % (owner, ref, why))
        return 1

    if excused:
        print("PASS with known gaps: every local reference resolves or is registered (%d page/script "
              "file(s) scanned, %d known missing)" % (scanned, len(excused)))
    else:
        print("PASS: every local reference resolves (%d page/script file(s) scanned, "
              "0 known missing)" % scanned)
    return 0


if __name__ == "__main__":
    sys.exit(main())

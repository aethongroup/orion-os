#!/usr/bin/env python3
"""Rank the language gap by what a reader meets first, and separate real English debt from words that never translate.

Two questions, both measured from the tree at a named commit and nothing else:
  1. of the cells a pack is missing or carrying in English, which does a person see on the first screen - before
     they have opened a menu, a settings page or a dialog?
  2. of the cells that repeat the English, which are language-neutral anyway - product names, units, numbers,
     acronyms, and values that no pack in the tree translates - and which are real English left standing?

The surface order is an ordering of what the shell shows, not of the pack list:
  1 boot and first run        2 desktop, dock, status bar, quick settings     3 window chrome and menus
  4 launcher and app names    5 settings pages opened on purpose              6 dialogs and notifications
  7 everything else
Every key is placed by its family, and the family is read from the key's own prefix. The mapping is written out
below so a reader can disagree with one line instead of the whole table.
"""
import collections
import json
import os
import sys

SHELL = "build/live/includes.chroot/usr/share/orion/shell"

# prefix -> (surface rank, surface name, family)
SURFACES = {
    1: "boot and first run",
    2: "desktop, dock, status bar, quick settings",
    3: "window chrome and menus",
    4: "launcher and app names",
    5: "settings pages opened on purpose",
    6: "dialogs and notifications",
    7: "everything else",
}
FAMILY = {
    # 1 - before the desktop settles. boot/first-run/setup strings.
    "boot": 1, "fr": 1, "welcome": 1, "firstrun": 1, "setup": 1, "oobe": 1,
    # 2 - always on screen once the desktop is up: quick settings, dock, desktop folders, status-bar notices.
    "qs": 2, "dir": 2, "dock": 2, "tray": 2, "desk": 2, "wse": 2, "ws": 2, "n": 2,
    # 3 - every window and every menu: browser chrome, menus, context bar, title bar, window snapping.
    "br": 3, "m": 3, "cb": 3, "tb": 3, "win": 3, "rp": 3, "cp": 3, "sc": 3, "sn": 3,
    # 4 - the launcher grid and the app names in it.
    "a": 4,
    # 5 - settings pages a person opens on purpose: appearance (s3, cat, icf), language, about, security,
    #     the counters the About screen draws (plf), the limitations page.
    "s3": 5, "st": 5, "ab": 5, "sec": 5, "cat": 5, "lng": 5, "lim": 5, "icf": 5, "plf": 5,
    # 6 - dialogs and notifications.
    "dlg": 6, "notif": 6, "err": 6, "warn": 6,
    # 7 - everything else: apps (files, camera, weather), the program registry, LUCID, preflight.
}
BRANDS = ("orbit", "lucid", "datum", "aethon", "al-hayat", "windows", "linux", "macos",
          "android", "chrome", "firefox", "github", "wifi", "wi-fi", "bluetooth")
UNITS = {"s", "ms", "min", "h", "kb", "mb", "gb", "tb", "hz", "w", "v", "mah", "px", "dpi", "%"}
ACRONYMS = {"pdf", "cpu", "gpu", "ram", "usb", "url", "html", "ssh", "vpn", "dns", "ip", "ok", "id",
            "api", "json", "sql", "css", "js", "os", "ui", "ux", "iso", "apk", "ai", "http", "https"}


def family(key):
    if key.startswith("_"):
        return "meta", 7
    head = key.split("_")[0]
    return head, FAMILY.get(head, 7)


def neutral_reason(value, same_in_packs):
    """Why a cell that repeats the English is not debt, or None when it is."""
    text = (value or "").strip()
    if not text:
        return None
    bare = text.replace("{n}", "").replace("{p}", "").replace("{m}", "").replace("{f}", "")
    bare = bare.replace("{v1}", "").replace("{v2}", "").replace("{v3}", "").strip(" ·:.,!?()[]")
    low = bare.lower()
    if not bare or not any(ch.isalpha() for ch in bare):
        return "number or symbol only"
    if low in UNITS:
        return "unit symbol"
    if low in ACRONYMS or (bare.isupper() and 2 <= len(bare) <= 6):
        return "acronym"
    words = [w for w in low.replace("/", " ").split() if w]
    if words and all(w.strip(".,:;!?()") in BRANDS for w in words):
        return "product or brand name"
    if same_in_packs >= 8:
        return "no pack in the tree translates it (%d packs carry the same text)" % same_in_packs
    return None


def main():
    shell = sys.argv[1] if len(sys.argv) > 1 else SHELL
    lang = os.path.join(shell, "lang")
    en = json.load(open(os.path.join(lang, "en.json"), encoding="utf-8"))
    packs = {}
    for name in sorted(os.listdir(lang)):
        if name.endswith(".json") and name not in ("en.json", "index.json"):
            packs[name[:-5]] = json.load(open(os.path.join(lang, name), encoding="utf-8"))
    waiver = json.load(open("build/lang-keys-waiver.json", encoding="utf-8"))
    open_cells = {(c[0], c[1]) for c in waiver["cells"]}

    # how many packs carry each exact string, to tell "nobody translates this" from "this pack left it in English"
    spread = collections.Counter()
    for code, pack in packs.items():
        for key, value in pack.items():
            if isinstance(value, str) and value.strip():
                spread[value] += 1

    rows = []
    for code, pack in sorted(packs.items()):
        for key, en_value in en.items():
            if key.startswith("_") or not isinstance(en_value, str):
                continue
            value = pack.get(key)
            kind = None
            if (code, key) in open_cells:
                kind = "open"
            elif isinstance(value, str) and value.strip() and value == en_value:
                kind = "english-copy"
            if not kind:
                continue
            head, surface = family(key)
            reason = neutral_reason(value if kind == "english-copy" else en_value, spread.get(en_value, 0))
            rows.append({
                "pack": code, "key": key, "family": head, "surface": surface,
                "surface_name": SURFACES[surface], "kind": kind,
                "neutral": bool(reason) if kind == "english-copy" else False,
                "neutral_reason": reason or "", "en": en_value,
            })
    out = {"rows": rows}
    json.dump(out, open("/tmp/lang-gap-table.json", "w", encoding="utf-8"), ensure_ascii=False)

    opens = [r for r in rows if r["kind"] == "open"]
    copies = [r for r in rows if r["kind"] == "english-copy"]
    neutral = [r for r in copies if r["neutral"]]
    real = [r for r in copies if not r["neutral"]]
    print("open cells %d | english copies %d (neutral %d, real %d)" % (len(opens), len(copies), len(neutral), len(real)))
    for surface in range(1, 8):
        o = sum(1 for r in opens if r["surface"] == surface)
        c = sum(1 for r in real if r["surface"] == surface)
        print("  %d %-44s open %5d   real english %5d" % (surface, SURFACES[surface], o, c))
    print("neutral by reason:", collections.Counter(r["neutral_reason"].split(" (")[0] for r in neutral).most_common())


if __name__ == "__main__":
    main()

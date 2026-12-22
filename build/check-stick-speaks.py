#!/usr/bin/env python3
"""Ask the stick page, in a real browser, which languages its menu actually reads in.

Not how many packs exist on disk and not how many options the picker draws. For each
code in build/stick-lang.json this sets the picker to that code, reads every word the
page renders (the menu screen, then the drawn file list), and compares each with that
language's own strings. A language counts only when the page shows that language's
words everywhere it speaks.

usage: python3 build/check-stick-speaks.py [--json]
exit 0 with a count, exit 1 when a language the page offers does not read in that
language, exit 3 when the page could not be measured (see build/GATES.md).
"""
import json, os, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import cdp

PAGE = os.path.join(HERE, "live/includes.binary/ORBIT.html")
DATA = os.path.join(HERE, "stick-lang.json")

MENU = ["runT", "runP", "insT", "insP", "filT", "filP", "howRun", "howIns", "noteB", "noteT"]
STATIC = ["filesT", "backT"]                   # words the page renders as elements of their own
ROWS = ["wBoot", "wAuto", "wPage", "wIcon", "wCmd"]   # the five rows this page draws
FOLDER = "folderT"                             # the size cell of a directory row
# pack keys this page never shows: they belong to the built stick (live system, installer)
UNRENDERED = ["wLive", "wInstall", "wList", "emptyT"]

READ = ("(function(code){var s=document.getElementById('lang');"
        "if(!Array.from(s.options).some(function(o){return o.value===code}))return null;"
        "s.value=code;s.dispatchEvent(new Event('change'));"
        "var o={};document.querySelectorAll('[data-i]').forEach(function(e){o[e.getAttribute('data-i')]=e.textContent});"
        "o.__dir=document.documentElement.dir;o.__label=s.options[s.selectedIndex].textContent;"
        "showFiles(true);var rows=Array.from(document.querySelectorAll('#flist .frow'));"
        "o.__rows=rows.map(function(r){var w=r.querySelector('.what'),z=r.querySelector('.fcol.size');"
        "return [w?w.textContent:null, z?z.textContent:null]});"
        "showFiles(false);return o})")


def main():
    if not os.path.exists(PAGE) or not os.path.exists(DATA):
        print("could not measure: %s or %s is missing" % (PAGE, DATA))
        return 3
    pack = json.load(open(DATA, encoding="utf-8"))
    keys, codes, st = pack["keys"], pack["codes"], pack["strings"]

    c = cdp.Chrome(port=9612)
    try:
        c.setup()
        c.cmd("Page.navigate", {"url": "file://" + PAGE})
        for _ in range(60):
            if c.js("typeof showFiles === 'function'"):
                break
            time.sleep(0.2)
        else:
            print("could not measure: the page never finished loading")
            return 3

        offered = c.js("Array.from(document.getElementById('lang').options).map(function(o){return o.value})")
        if not offered:
            print("could not measure: the picker drew no options")
            return 3

        speaks, fails = [], {}
        for code in codes:
            got = c.js("%s('%s')" % (READ, code))
            if got is None:
                fails[code] = ["no option in the picker"]
                continue
            want = {k: st[k][code] for k in keys}
            bad = []
            for k in MENU + STATIC:
                if k in want and got.get(k) != want[k]:
                    bad.append(k)
            rowtext = [r[0] for r in (got.get("__rows") or [])]
            rowsz = [r[1] for r in (got.get("__rows") or [])]
            for k in ROWS:
                if k in want and want[k] not in rowtext:
                    bad.append("row:" + k)
            if want.get(FOLDER) not in rowsz:
                bad.append("row:" + FOLDER)
            if bad:
                fails[code] = bad
            else:
                speaks.append(code)

        # the menu screen alone: the three items, their lines, the two how-to blocks, the note
        menu_only = []
        for code in speaks:
            w = {k: st[k][code] for k in MENU}
            menu_only.append(code) if all(w[k] for k in MENU) else None

        out = {
            "packs_on_disk": len(codes),
            "picker_options": len(offered),
            "packs_the_picker_does_not_offer": [k for k in codes if k not in offered],
            "options_with_no_pack": [o for o in offered if o not in codes],
            "menu_and_list_read_in": len(speaks),
            "languages": speaks,
            "menu_screen_read_in": len(menu_only),
            "keys_the_page_never_shows": UNRENDERED,
            "not_read_in": fails,
            "rtl_languages": [],
        }
        # direction, read once per language from the page itself
        dirs = {}
        for code in codes:
            if code in fails and fails[code] == ["no option in the picker"]:
                continue
            dirs[code] = c.js("(function(){var s=document.getElementById('lang');s.value='%s';"
                              "s.dispatchEvent(new Event('change'));return document.documentElement.dir})()" % code)
        out["rtl_languages"] = sorted([k for k, v in dirs.items() if v == "rtl"])
        out["ltr_but_should_be_rtl"] = [k for k in out["rtl_languages"] if k not in dirs]

        if "--json" in sys.argv:
            print(json.dumps(out, ensure_ascii=False, indent=1))
        else:
            print("packs on disk: %d" % out["packs_on_disk"])
            print("options the picker draws: %d" % out["picker_options"])
            print("languages the menu and the file list actually read in: %d" % out["menu_and_list_read_in"])
            print("languages that fail somewhere: %d" % len(out["not_read_in"]))
            for code, bad in list(out["not_read_in"].items())[:12]:
                print("  %-6s %s" % (code, ", ".join(bad[:6])))
        return 0 if not out["not_read_in"] else 1
    finally:
        c.close()


if __name__ == "__main__":
    sys.exit(main())

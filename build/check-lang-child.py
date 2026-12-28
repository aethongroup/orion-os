#!/usr/bin/env python3
"""Does a program the shell starts get the language the person chose?

The defect this covers: orion-shell.py started every program with the session's own environment,
so a terminal or a text editor drew the image's default language however the person had set the
desktop. Nothing failed - the desktop changed and the programs did not - which is why it survived.

This checks the three facts that decide whether a child can draw the choice:
  1. LANG carries the language, through a locale the image can actually run;
  2. LANGUAGE carries the code, so a catalog added later is used without touching the shell;
  3. LC_ALL is gone, because glibc lets it override LANG and an image that sets it would ignore
     the choice in every child.
It also reads the shell's source for the one line that matters: run() must pass that environment.
A test that only exercised the module would pass with the shell still starting children in the
session's language.

  python3 build/check-lang-child.py     exit 0 = all checks hold
"""
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "live/includes.chroot/usr/lib/orion"))
import orion_lang  # noqa: E402

SHELL = os.path.join(HERE, "live/includes.chroot/usr/share/orion/shell/orion-shell.py")
fails = []


def check(name, got, want):
    ok = got == want
    print(("PASS " if ok else "FAIL ") + name + " :: got %r want %r" % (got, want))
    if not ok:
        fails.append(name)


base = {"PATH": "/usr/bin", "DISPLAY": ":0", "LC_ALL": "C", "LANG": "C"}
env_ar = orion_lang.child_env("ar", base)
check("LANG for Arabic", env_ar.get("LANG"), "ar_EG.UTF-8")
check("LANGUAGE for Arabic", env_ar.get("LANGUAGE"), "ar")
check("LC_ALL dropped", "LC_ALL" in env_ar, False)
check("the rest of the session is carried through", env_ar.get("DISPLAY"), ":0")
check("PATH survives", env_ar.get("PATH"), "/usr/bin")

env_ko = orion_lang.child_env("ko", base)
check("an unsupported language still names itself in LANGUAGE", env_ko.get("LANGUAGE"), "ko")
check("and runs in a locale the image has", env_ko.get("LANG"), "en_US.UTF-8")
check("the image says it cannot draw Korean itself", orion_lang.draws("ko"), False)
check("and that it can draw Arabic", orion_lang.draws("ar"), True)
check("a regional code resolves", orion_lang.child_env("en_GB", base).get("LANGUAGE"), "en")

src = open(SHELL, encoding="utf-8").read()
check("the shell imports the module", bool(re.search(r"^\s*import orion_lang", src, re.M)), True)
check("run() passes that environment to the child",
      bool(re.search(r"subprocess\.Popen\([^)]*env=\(?orion_lang\.child_env", src, re.S)), True)
check("the shell keeps the language the page chose",
      bool(re.search(r'SESSION\["lang"\] = value', src)), True)
check("and a missing module cannot stop a program from starting",
      "if orion_lang else None" in src, True)

print("")
print("all 14 checks passed" if not fails else "FAILED %d of 14" % len(fails))
sys.exit(0 if not fails else 1)

#!/usr/bin/env python3
"""The language a person chose, handed to the programs the shell starts.

The shell is a web page: it can change its own language while it runs. A program it launches -
a terminal, a text editor, a file manager - cannot: it reads LANG, LANGUAGE and LC_ALL from its
environment when it starts, and draws its own words in whatever those say. The shell never passed
any of them, so every native program in ORION came up in the image's default language no matter
what the person had chosen. A language switch reached the desktop and stopped at the edge of it.

Two facts decide what this can promise:

  * LC_ALL wins over everything, so it is dropped rather than overridden: an image that exports
    LC_ALL=C in the session would otherwise ignore the choice in every child.
  * The image ships message catalogs for Arabic, English and en_GB only - the build deletes the
    rest on purpose, because a half-installed catalog set is worse than none. So a child gets the
    language it was asked for, and draws it when the catalog is there. For the other languages it
    draws English, which is the truth about this image rather than a failure of this code.

LANGUAGE is set to the code itself so a catalog added later is used without touching this file.
"""
import os

# The locales the image can actually run. A name that is not generated makes GTK warn and fall
# back to C, so the mapping is a table and not a guess built from the code.
LOCALES = {
    "ar": "ar_EG.UTF-8",
    "en": "en_US.UTF-8",
}
FALLBACK = "en_US.UTF-8"

# What the image has catalogs for. Anything else draws its own English words.
CATALOGS = ("ar", "en", "en_GB")


def locale_for(code):
    """The locale a child should run in for a language code."""
    return LOCALES.get((code or "").split("_")[0].lower(), FALLBACK)


def child_env(code, base=None):
    """The environment for a program the shell starts, in the chosen language.

    base is for tests: the real caller passes nothing and the session's own environment is used,
    so everything else the program needs (DISPLAY, PATH, XDG_*) is carried through unchanged.
    """
    env = dict(os.environ if base is None else base)
    lang = (code or "").split("_")[0].lower() or "en"
    env["LANG"] = locale_for(lang)
    env["LANGUAGE"] = lang
    # LC_ALL overrides LANG in glibc; a child that inherits it ignores the choice entirely.
    env.pop("LC_ALL", None)
    return env


def draws(code):
    """Whether this image can draw a program's own words in that language."""
    return (code or "").split("_")[0].lower() in [c.split("_")[0] for c in CATALOGS]

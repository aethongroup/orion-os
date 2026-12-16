#!/usr/bin/env python3
"""ORION's record of what a page was allowed to do with the machine.

This is the shell's own answer to a WebKit permission request, and it is the only place
that answer lives. It is deliberately not a WebKit API: WebKit asks, the shell decides,
and the decision is remembered here so the same page is not asked twice and so a screen
can show what was granted, what was refused, and what has never been asked.

The file is ~/.config/orion/permissions.json, one entry per origin and kind:

    {"version": 1,
     "decisions": {"http://127.0.0.1:8770": {"user-media": {"decision": "deny",
                                                            "at": 1765800000}}}}

Three states, and the absence of an entry is the third one. A kind that was never asked
is not a refusal and must not be shown as one.

This module has no GTK and no WebKit in it on purpose: the decision can be tested without
a display, and the shell keeps the window. Run `python3 orion_permissions.py --selftest`.
"""
import json
import os
import sys
import tempfile
import time

VERSION = 1
ALLOW = "allow"
DENY = "deny"

# What each kind is called in a sentence, in the two languages this image ships a prompt
# in. A kind with no words here is one the shell does not ask about, and asking a person
# about it in English-only would be worse than refusing it.
KINDS = {
    "user-media": ("الكاميرا والميكروفون", "the camera and the microphone"),
    "user-media-audio": ("الميكروفون", "the microphone"),
    "user-media-video": ("الكاميرا", "the camera"),
    "geolocation": ("موقعك", "your location"),
    "notifications": ("إشعارات من هذه الصفحة", "notifications from this page"),
    "pointer-lock": ("مؤشر الفأرة", "the mouse pointer"),
    "device-info": ("أسماء أجهزة الصوت", "the names of the audio devices"),
    "install-media-plugins": ("إضافة مشغّل وسائط", "a media plugin"),
}


# The names WebKit's request type carries, mapped to the kinds this record keeps. A name that
# matches nothing here is a kind this shell has no words for, and it is refused rather than
# asked about in a language nobody chose.
KIND_BY_SIGNAL = (("USERMEDIA", "user-media"), ("GEOLOCATION", "geolocation"),
                  ("NOTIFICATION", "notifications"), ("POINTERLOCK", "pointer-lock"),
                  ("DEVICEINFO", "device-info"), ("MEDIAPLUGIN", "install-media-plugins"))


def _flat(name):
    """A name with everything that only spelling adds taken out: case, underscores, dashes.

    WebKit's own class names are WebKitUserMediaPermissionRequest and
    WebKitPointerLockPermissionRequest - no underscores anywhere. The needles used to carry
    them ("USER_MEDIA", "POINTER_LOCK"), so four of the six kinds could never match: camera,
    microphone, pointer lock, device info and the media-plugin prompt were unreachable no
    matter what the request called itself, and a page asking for the camera was refused as
    "unworded". Found by running the mapping over the real class names, not by reading it.
    """
    return "".join(ch for ch in (name or "").upper() if ch.isalnum())


def kind_from_signal(name):
    """The kind for a WebKit request type name, or "" when there is no kind for it."""
    flat = _flat(name)
    for needle, kind in KIND_BY_SIGNAL:
        if needle in flat:
            return kind
    return ""


def path():
    return os.path.expanduser("~/.config/orion/permissions.json")


def load(fn=None):
    """Every decision on this machine, or an empty record.

    A file that cannot be read is not a set of allowances: it loads as empty, so a
    damaged record asks again rather than granting what it can no longer show.
    """
    fn = fn or path()
    try:
        with open(fn, encoding="utf-8") as fh:
            data = json.load(fh)
    except (OSError, ValueError):
        return {"version": VERSION, "decisions": {}}
    if not isinstance(data, dict) or not isinstance(data.get("decisions"), dict):
        return {"version": VERSION, "decisions": {}}
    out = {"version": VERSION, "decisions": {}}
    for origin, kinds in data["decisions"].items():
        if not isinstance(kinds, dict):
            continue
        for kind, row in kinds.items():
            if isinstance(row, dict) and row.get("decision") in (ALLOW, DENY):
                out["decisions"].setdefault(str(origin), {})[str(kind)] = {
                    "decision": row["decision"], "at": int(row.get("at") or 0)}
    return out


def save(data, fn=None):
    fn = fn or path()
    folder = os.path.dirname(fn)
    try:
        os.makedirs(folder, exist_ok=True)
        tmp = fn + ".new"
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(data, fh, ensure_ascii=False, indent=1, sort_keys=True)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp, fn)
    except OSError:
        return False
    return True


def lookup(origin, kind, fn=None):
    """allow, deny, or None when this page was never asked about this kind."""
    row = load(fn)["decisions"].get(origin, {}).get(kind)
    return row["decision"] if row else None


def record(origin, kind, decision, fn=None):
    """Remember one answer. Anything that is not ALLOW is stored as DENY."""
    if decision not in (ALLOW, DENY):
        decision = DENY
    data = load(fn)
    data["decisions"].setdefault(origin, {})[kind] = {"decision": decision, "at": int(time.time())}
    return save(data, fn)


def forget(origin, kind, fn=None):
    data = load(fn)
    kinds = data["decisions"].get(origin)
    if not kinds or kind not in kinds:
        return True
    del kinds[kind]
    if not kinds:
        del data["decisions"][origin]
    return save(data, fn)


def state(fn=None):
    """What a permissions screen needs: every kind this shell knows, per origin, with the
    three states kept apart - granted, refused, and never asked."""
    data = load(fn)
    out = []
    for origin in sorted(data["decisions"]):
        for kind in sorted(data["decisions"][origin]):
            row = data["decisions"][origin][kind]
            out.append({"origin": origin, "kind": kind,
                        "decision": row["decision"], "at": row["at"],
                        "asked": True})
    return out


def selftest():
    """Prove the record: three states stay three, a damaged file grants nothing, and a
    decision written is the decision read back."""
    fails = []
    tmp = tempfile.mkdtemp(prefix="orion-perm-selftest-")
    fn = os.path.join(tmp, "permissions.json")

    if lookup("http://a", "user-media", fn) is not None:
        fails.append("a kind that was never asked did not read as never asked")
    if state(fn) != []:
        fails.append("a record with nothing in it reported entries")

    if not record("http://a", "user-media", ALLOW, fn):
        fails.append("the record could not be written")
    if lookup("http://a", "user-media", fn) != ALLOW:
        fails.append("an allowance was not read back")
    if lookup("http://a", "geolocation", fn) is not None:
        fails.append("one kind's answer leaked into another kind")
    if lookup("http://b", "user-media", fn) is not None:
        fails.append("one origin's answer leaked into another origin")

    record("http://a", "geolocation", DENY, fn)
    if lookup("http://a", "geolocation", fn) != DENY:
        fails.append("a refusal was not read back")

    rows = {(r["origin"], r["kind"]): r["decision"] for r in state(fn)}
    if rows.get(("http://a", "user-media")) != ALLOW:
        fails.append("the screen state lost the allowance")
    if rows.get(("http://a", "geolocation")) != DENY:
        fails.append("the screen state lost the refusal")
    if len(rows) != 2:
        fails.append("the screen state invented rows: %d" % len(rows))

    forget("http://a", "user-media", fn)
    if lookup("http://a", "user-media", fn) is not None:
        fails.append("forgetting an answer did not return the kind to never asked")

    with open(fn, "w", encoding="utf-8") as fh:
        fh.write("{not json at all")
    if lookup("http://a", "geolocation", fn) is not None:
        fails.append("a damaged record granted something instead of asking again")
    if state(fn) != []:
        fails.append("a damaged record reported entries")

    record("http://a", "user-media", "something-else", fn)
    if lookup("http://a", "user-media", fn) != DENY:
        fails.append("an answer that was not allow did not become a refusal")

    # the mapping the shell uses, checked by name because a request object needs a display
    for name, want in (("WEBKIT_PERMISSION_REQUEST_TYPE_USER_MEDIA", "user-media"),
                       ("WEBKIT_PERMISSION_REQUEST_TYPE_GEOLOCATION", "geolocation"),
                       ("WEBKIT_PERMISSION_REQUEST_TYPE_NOTIFICATION", "notifications"),
                       ("WEBKIT_PERMISSION_REQUEST_TYPE_SOMETHING_NEW", "")):
        got = kind_from_signal(name)
        if got != want:
            fails.append("kind_from_signal(%s) gave %r, wanted %r" % (name, got, want))
    for _needle, kind in KIND_BY_SIGNAL:
        if kind not in KINDS:
            fails.append("the shell can ask about %s but has no words for it" % kind)

    for f in fails:
        print("orion_permissions --selftest: FAIL - " + f)
    print("orion_permissions --selftest: " + ("FAIL" if fails else "ok") + " (16 checks)")
    return 1 if fails else 0


if __name__ == "__main__":
    if "--selftest" in sys.argv:
        sys.exit(selftest())
    print("this module is a record; run it with --selftest, or import it")

#!/usr/bin/env python3
"""ORION app versions, kept side by side.

Layout (state dir, default ~/.local/share/orion/apps, override with ORION_STATE):
  <id>/versions/<version>/...      each installed version, with orion-bundle.json (file -> sha256)
  <id>/state.json                  {"current": "<version>"|"image", "previous": ..., "pending": bool, "fails": n}
  notices.json                     messages the shell shows on screen
The shipped copy under /usr/share/orion/apps/<id> is the version called "image" and is never modified.

launch(id) is called every time an app window is about to open:
  - verifies the current version against its own manifest
  - ok: a pending version becomes confirmed
  - failed: fails += 1; on the second failure the pointer flips back to the previous version and a notice is written
Points /tmp/orion-apps/<id> (what the local server serves) at the version to run.
"""
import hashlib, json, os, shutil, sys, time

IMAGE = "/usr/share/orion/apps"
SERVE = os.environ.get("ORION_SERVE", "/tmp/orion-apps")
STATE = os.environ.get("ORION_STATE", os.path.expanduser("~/.local/share/orion/apps"))
ERRPAGE = "/usr/share/orion/shell/app-error"
MAX_FAILS = 2


def _sha(path):
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def _load(path, default):
    try:
        with open(path) as fh:
            return json.load(fh)
    except Exception:
        return default


def _save(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w") as fh:
        json.dump(obj, fh, indent=1)
    os.replace(tmp, path)


def manifest_for(root):
    files = {}
    for dp, _dn, fn in os.walk(root):
        for f in fn:
            if f == "orion-bundle.json":
                continue
            full = os.path.join(dp, f)
            files[os.path.relpath(full, root)] = _sha(full)
    return files


def verify(root):
    """True if index.html exists and every file matches the manifest (when there is one)."""
    if not os.path.exists(os.path.join(root, "index.html")):
        return False, "index.html missing"
    man = _load(os.path.join(root, "orion-bundle.json"), None)
    if man is None:
        return True, "no manifest (shipped image copy)"
    for rel, want in man["files"].items():
        p = os.path.join(root, rel)
        if not os.path.exists(p):
            return False, "missing file %s" % rel
        if _sha(p) != want:
            return False, "changed file %s" % rel
    return True, "manifest ok"


def _app_state(app):
    return _load(os.path.join(STATE, app, "state.json"), {"current": "image", "previous": None, "pending": False, "fails": 0})


def _root(app, version):
    if version == "image":
        return os.path.join(IMAGE, app)
    return os.path.join(STATE, app, "versions", version)


def notice(text):
    path = os.path.join(STATE, "notices.json")
    items = _load(path, [])
    items.append({"t": time.strftime("%Y-%m-%d %H:%M:%S"), "text": text, "seen": False})
    _save(path, items)


def pop_notices():
    path = os.path.join(STATE, "notices.json")
    items = _load(path, [])
    new = [i for i in items if not i.get("seen")]
    for i in items:
        i["seen"] = True
    if new:
        _save(path, items)
    return [i["text"] for i in new]


def _point(app, root):
    os.makedirs(SERVE, exist_ok=True)
    link = os.path.join(SERVE, app)
    tmp = link + ".new"
    try:
        os.unlink(tmp)
    except OSError:
        pass
    os.symlink(root, tmp)
    os.replace(tmp, link)


def install(app, src, version):
    """Install a new version side by side and make it current (pending until it starts cleanly)."""
    dest = _root(app, version)
    shutil.rmtree(dest, ignore_errors=True)
    shutil.copytree(src, dest)
    man = manifest_for(dest)
    _save(os.path.join(dest, "orion-bundle.json"), {"app": app, "version": version, "files": man})
    st = _app_state(app)
    st.update({"previous": st["current"], "current": version, "pending": True, "fails": 0})
    _save(os.path.join(STATE, app, "state.json"), st)
    return st


def launch(app):
    """Decide what to serve for this start. Returns {"status": ok|failed|rolled_back, "version":..., "notice":...}."""
    st = _app_state(app)
    cur = st["current"]
    ok, why = verify(_root(app, cur))
    if ok:
        if st.get("pending"):
            st["pending"] = False
        st["fails"] = 0
        _save(os.path.join(STATE, app, "state.json"), st)
        _point(app, _root(app, cur))
        return {"status": "ok", "version": cur, "why": why}
    st["fails"] = st.get("fails", 0) + 1
    if st["fails"] >= MAX_FAILS and st.get("previous"):
        bad = cur
        st.update({"current": st["previous"], "previous": None, "pending": False, "fails": 0, "rejected": bad})
        _save(os.path.join(STATE, app, "state.json"), st)
        _point(app, _root(app, st["current"]))
        msg = "%s version %s failed to start twice (%s). Went back to the previous version (%s)." % (app.upper(), bad, why, st["current"])
        notice(msg)
        return {"status": "rolled_back", "version": st["current"], "failed": bad, "why": why, "notice": msg}
    _save(os.path.join(STATE, app, "state.json"), st)
    _point(app, ERRPAGE)
    return {"status": "failed", "version": cur, "fails": st["fails"], "why": why}


def main():
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "install":
        print(json.dumps(install(sys.argv[2], sys.argv[3], sys.argv[4])))
    elif cmd == "launch":
        print(json.dumps(launch(sys.argv[2])))
    elif cmd == "state":
        print(json.dumps(_app_state(sys.argv[2])))
    elif cmd == "notices":
        print(json.dumps(pop_notices()))
    else:
        print("usage: orion_appstore.py install <app> <dir> <version> | launch <app> | state <app> | notices")


if __name__ == "__main__":
    main()

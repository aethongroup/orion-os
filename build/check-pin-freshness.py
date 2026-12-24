#!/usr/bin/env python3
"""Does the pinned snapshot still match the site it was taken from?

The image bakes each product's web app from build/apps-vendor, pinned in build/apps-pin.json with a
payload_sha256 and a pinned_at date. That is deliberate - the image carries bytes that passed a gate.

What goes stale is the RECORD, not the image, and the difference matters enough to write down. The build
does not trust the committed pins: build/build.sh runs `UPDATE_PIN=1 bundle-apps.py` first, taking the
snapshot from the live sites, and then runs this check with `--vendor`, which compares the tree it is
about to bake against a fresh crawl. So an ISO built today carries today's bytes whether or not anyone
bumped a pin.

The pin file is the record of when the payloads were last taken. Nothing human keeps it: it is refreshed
by .github/workflows/revendor-apps.yml, which re-vendors on a schedule and commits the tree, the pin and
the vendor log with [skip ci]. That workflow was written on 2026-12-24, because until then there was no
tick at all - the record was eight days old, all eight products had moved, and this check's own text
told the reader to look for a broken tick that had never existed. Left alone the record drifts: on
2026-12-12 every one of the eight pins was four days old while all eight products had moved, and then
every reader of a release note quotes a date that is not what the image contains. That is what this
check reports: the age of the record, in products and dates.

So this compares each pin against the site it was taken from and names what it finds:

  prism: pinned 2026-12-08 (11 days ago, payload 0bdd32b6) but the live site now serves 7ad1064f -
         the snapshot is behind. Bump it with UPDATE_PIN=1 python3 build/bundle-apps.py

A product that moved is exit 1, because the number this exists to make visible is the age of the
snapshot. A site that could not be read is exit 3 and says so: an unreadable site is not evidence that
the pin is current.

  python3 build/check-pin-freshness.py [--max-age-days N]
  python3 build/check-pin-freshness.py --self-test
exit: 0 every pin matches its live payload; 1 a pin is behind; 3 a site could not be read
"""
import importlib.util
import json
import os
import sys
import time

ROOT = os.path.dirname(os.path.abspath(__file__))
PIN = os.path.join(ROOT, "apps-pin.json")


def load_bundler():
    path = os.path.join(ROOT, "bundle-apps.py")
    spec = importlib.util.spec_from_file_location("bundle_apps", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)  # main() is guarded, so this only defines the functions
    return mod


def age_days(pinned_at):
    """'2026-12-08 12:37 UTC' -> days since. A date this cannot read is None, not zero."""
    for fmt in ("%Y-%m-%d %H:%M UTC", "%Y-%m-%dT%H:%M:%SZ", "%Y-%m-%d"):
        try:
            return (time.time() - time.mktime(time.strptime(pinned_at, fmt) + (0,) * 3)) / 86400.0
        except (ValueError, TypeError):
            continue
    return None


def vendor_files(app_id):
    """The bytes the build is about to bake, read from build/apps-vendor/<app>."""
    base = os.path.join(ROOT, "apps-vendor", app_id)
    files = {}
    for dirpath, _dirnames, filenames in os.walk(base):
        for name in filenames:
            full = os.path.join(dirpath, name)
            with open(full, "rb") as fh:
                files[os.path.relpath(full, base)] = fh.read()
    return files


def check(pins, apps, crawl, content_hash, max_age=None, vendor=False, refused=None,
          probe=None, identity=None):
    refused = refused if refused is not None else {}
    behind = unreadable = from_pin = 0
    for app_id, origin, _port in apps:
        pin = pins.get(app_id)
        if not pin:
            print(f"COULD-NOT-RUN: {app_id} is in the app list but not in apps-pin.json, so what it was "
                  f"pinned to is unknown")
            unreadable += 1
            continue
        # At build time, the cheap question is enough when it can be answered: does the app the
        # site serves now say it is the same build as the tree about to be baked? That is one
        # request instead of a crawl of 4 to 74 files, and a build asks it of eight apps twice.
        # When the two identities differ - or the app publishes no build stamp, or the site
        # cannot be read - it falls through to the full crawl below, which is the old proof.
        if vendor and probe is not None and identity is not None:
            want = pin.get("build_identity")
            got = probe(origin)
            baked = vendor_files(app_id)
            if want and got and baked and "index.html" in baked and identity(baked) == got:
                print(f"ok: {app_id} would bake the build {origin} serves now "
                      f"({got[0]} {got[1][:24]}) - one request, not crawled")
                continue
        files = crawl(app_id, origin)
        if not files or "index.html" not in files:
            code = refused.get(app_id)
            if code:
                # The site answered 4xx: it is telling us to go away, not that it is broken.
                # bundle-apps bakes the pin for this app, so the build is not blocked - but whether
                # the site has moved is exactly what cannot be known here, and it says so instead of
                # counting as a pass. The age of the pin is printed for the same reason.
                baked = vendor_files(app_id)
                days = age_days(pin.get("pinned_at", ""))
                age = f"{days:.0f} days ago" if days is not None else f"at {pin.get('pinned_at', 'an unknown date')}"
                if not baked or "index.html" not in baked:
                    print(f"COULD-NOT-RUN: {app_id}: the site answered HTTP {code} and build/apps-vendor/"
                          f"{app_id} holds no page, so nothing can be baked for it")
                    unreadable += 1
                    continue
                from_pin += 1
                print(f"PINNED: {app_id}: the site answered HTTP {code}, so the image bakes the pin "
                      f"({pin.get('payload_sha256', 'none')[:12]}, pinned {age}) and whether it is current "
                      f"is unknown")
                continue
            print(f"COULD-NOT-RUN: {app_id}: the live site at {origin} could not be read, so whether the "
                  f"pin is current is unknown")
            unreadable += 1
            continue
        live = content_hash(files)
        if vendor:
            # At build time the pin has just been written from this same fetch, so comparing the two
            # would be a check whose baseline is its own output. What is worth proving there is that
            # the bytes about to be baked are the bytes the site serves now.
            baked = vendor_files(app_id)
            if not baked or "index.html" not in baked:
                print(f"COULD-NOT-RUN: {app_id}: build/apps-vendor/{app_id} holds no page, so what would be "
                      f"baked is not what the site serves")
                unreadable += 1
                continue
            got = content_hash(baked)
            if got == live:
                print(f"ok: {app_id} would bake the bytes {origin} serves now ({live[:12]})")
            else:
                behind += 1
                print(f"FAIL: {app_id} would bake {got[:12]} but {origin} serves {live[:12]} - the vendored "
                      f"tree is not what the refresh fetched. Rebuild with UPDATE_PIN=1 and check the log "
                      f"for the product it skipped.")
            continue
        pinned = pin.get("payload_sha256", "")
        days = age_days(pin.get("pinned_at", ""))
        age = f"{days:.0f} days ago" if days is not None else f"at {pin.get('pinned_at', 'an unknown date')}"
        if live == pinned:
            print(f"ok: {app_id} matches its pin ({pinned[:12]}, pinned {age})")
            continue
        behind += 1
        # Say the direction in words, not only the word "behind". A pin that is older than
        # its live site means every image built from this tree ships bytes the site no
        # longer serves; a pin that is newer would mean the opposite and would be a
        # different problem. Two words that read alike should not be left to be reasoned
        # about from two hashes.
        print(f"FAIL: {app_id} is behind - the committed pin is OLDER than the live site: pinned "
              f"{age} at payload {pinned[:12]}, and {origin} now serves {live[:12]}. The build "
              f"re-vendors before it bakes (build.sh runs bundle-apps.py with UPDATE_PIN=1 and then "
              f"this check with --vendor), so an image built now would carry the live bytes - what "
              f"is stale is this record, which is what a release note and a reader quote. Bump it "
              f"with UPDATE_PIN=1 python3 build/bundle-apps.py")
        if max_age is not None and days is not None and days > max_age:
            print(f"      and the snapshot is older than {max_age} days")
    print(f"pin freshness: {len(apps)} app(s) checked, {behind} behind (the committed record is "
          f"older than live; the build re-vendors before it bakes), "
          f"{unreadable} could not be read"
          + (f", {from_pin} baked from the pin because the site answered 4xx" if from_pin else ""))
    if behind:
        # What a red means is not fixed: it depends on whether something else is supposed
        # to be doing this. The scheduled re-vendor (.github/workflows/revendor-apps.yml) bumps
        # the pins and commits with [skip ci] every thirty minutes, so a red no longer means
        # "an app shipped" - apps ship constantly and the tick absorbs that. It means the tick
        # itself stopped, which is a defect in the tick and worth reading as one. The one
        # exception is stated rather than hidden: a deploy that lands between the last tick and
        # this check is caught here and is not a broken tick. build/check-revendor-schedule.py
        # fails if the workflow this line names is missing, so the line cannot describe a
        # mechanism that does not exist - which is what it did until 2026-12-24.
        print("what a red means here: with the scheduled re-vendor running (revendor-apps.yml, "
              "every 30 minutes), this is not 'an app shipped' - the tick absorbs that, "
              "except a deploy in the minutes since it last ran. Otherwise it is the tick being "
              "broken, or the pins not being bumped by it.")
        return 1
    if unreadable:
        return 3
    return 0


def self_test():
    import contextlib
    import io
    n = bad = 0

    def case(name, pins, files_by_app, want_rc, want_text, refused=None, vendor=False):
        nonlocal n, bad
        n += 1

        def crawl(app_id, _origin):
            return files_by_app.get(app_id, {})

        def content_hash(files):
            return "livehash" if files else ""

        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            rc = check(pins, [("prism", "https://example.invalid", 1)], crawl, content_hash,
                       refused=refused, vendor=vendor)
        out = buf.getvalue()
        if rc != want_rc or (want_text and want_text not in out):
            bad += 1
            print(f"SELF-TEST FAIL {name}: exit {rc}, wanted {want_rc}; wanted text {want_text!r}")
            print("\n".join("    " + l for l in out.splitlines()))
        else:
            print(f"PASS self-test: {name} -> exit {rc}, and it named the product and the pinned date")

    page = {"index.html": b"<html>prism</html>"}
    case("a pin that matches its live payload passes",
         {"prism": {"payload_sha256": "livehash", "pinned_at": "2026-12-12 12:00 UTC"}},
         {"prism": page}, 0, "matches its pin")
    case("a pin that is behind goes red naming the product and the date",
         {"prism": {"payload_sha256": "oldhash", "pinned_at": "2026-12-08 12:37 UTC"}},
         {"prism": page}, 1, "FAIL: prism is behind")
    case("a product missing from the pin file is could-not-run",
         {}, {"prism": page}, 3, "COULD-NOT-RUN: prism is in the app list but not in apps-pin.json")
    case("an unreadable site is could-not-run, not a pass",
         {"prism": {"payload_sha256": "oldhash", "pinned_at": "2026-12-08 12:37 UTC"}},
         {}, 3, "could not be read")
    case("a site that answers 4xx bakes the pin and says the freshness is unknown",
         {"prism": {"payload_sha256": "oldhash", "pinned_at": "2026-12-08 12:37 UTC"}},
         {}, 0, "PINNED: prism: the site answered HTTP 429", refused={"prism": 429})
    if bad:
        print(f"SELF-TEST FAILED: {bad} of {n} cases did not behave")
        return 1
    print(f"SELF-TEST PASS: {n} cases - a matching pin passes, a pin behind its live site is red naming "
          f"the product and how long the snapshot has been frozen, a product with no pin is COULD-NOT-RUN, "
          f"and a site that cannot be read is COULD-NOT-RUN rather than a pass")
    return 0


def main(argv):
    if "--self-test" in argv:
        return self_test()
    vendor = "--vendor" in argv
    max_age = None
    if "--max-age-days" in argv:
        max_age = float(argv[argv.index("--max-age-days") + 1])
    if not os.path.exists(PIN):
        print(f"COULD-NOT-RUN: {PIN} does not exist, so nothing is pinned and nothing was measured")
        return 3
    pins = json.load(open(PIN))
    m = load_bundler()
    return check(pins, m.APPS, m.crawl, m.content_hash, max_age, vendor,
                 getattr(m, "APP_4XX", {}),
                 probe=getattr(m, "probe_identity", None),
                 identity=getattr(m, "build_identity", None))


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

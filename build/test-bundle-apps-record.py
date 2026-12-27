#!/usr/bin/env python3
"""Planted cases for the two record readers in bundle-apps.py.

Why this file exists: run by hand without a GITHUB_TOKEN, bundle-apps.py rewrote build/apps-pin.json and
replaced four recorded source heads - eon, forge, ident, prism - with the string "unread: no GITHUB_TOKEN in
this build", and replaced ident's whole deploy record with it too. A reader could no longer tell "this app's
source has not been read since 2026-12-26T16:52:24Z" from "nobody has ever read it", which is the record
telling a lie about its own history rather than about the site.

The rule the fix rests on: a pass that could not read must keep what an earlier pass read and say which pass
could not read it. These cases prove both halves - the carry happens, and a first-ever failed read is still
recorded as unread rather than invented as a head. Every fixture is built here; nothing is read from the
machine or the network.

Usage: python3 build/test-bundle-apps-record.py   (exit 0 all pass, 1 a case failed, 3 could not run)
"""
import importlib.util
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "bundle-apps.py")
if not os.path.exists(SRC):
    print("COULD-NOT-RUN: %s is missing" % SRC)
    sys.exit(3)

spec = importlib.util.spec_from_file_location("bundle_apps", SRC)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

PASSED = FAILED = 0


def ok(what):
    global PASSED
    PASSED += 1
    print("PASS: " + what)


def bad(what):
    global FAILED
    FAILED += 1
    print("FAIL: " + what)


# Every case runs against a gh_api that cannot read, because that is the pass being tested.
mod.gh_api = lambda query: (None, "no GITHUB_TOKEN in this build")

PREV_SOURCE = {"repo": "aethongroup/eon", "path": "web/public",
               "head": "cdc875ec1b23234fd3c24d8227d1a960d7ff61d0",
               "head_at": "2026-12-26T16:52:24Z", "read": "github api"}
try:
    rec = mod.source_record("eon", PREV_SOURCE)
except TypeError as exc:
    # The reader does not even take the record it should keep. That is the defect this file exists for, said in
    # the plainest way: a pass that cannot read has nothing to keep it from overwriting.
    bad("the source reader does not accept the record an earlier pass read (%s), so a failed read can only erase it" % exc)
    rec = {"head": None, "read": "unread: " + str(exc)}
if rec.get("head") == PREV_SOURCE["head"] and rec.get("head_at") == PREV_SOURCE["head_at"]:
    ok("a source read that failed keeps the head an earlier pass read")
else:
    bad("a failed source read erased the head it could not re-read: %r" % (rec,))
if "unread on this pass" in (rec.get("read") or "") and "no GITHUB_TOKEN" in (rec.get("read") or ""):
    ok("the kept record says which pass could not read it and why")
else:
    bad("the kept record does not say why this pass could not read: %r" % (rec.get("read"),))

rec = mod.source_record("eon", {})
if rec.get("head") is None and (rec.get("read") or "").startswith("unread:"):
    ok("a first read that failed is recorded as unread, not invented as a head")
else:
    bad("a first failed read produced something other than an unread record: %r" % (rec,))

PREV_DEPLOY = {"record": "aethongroup/aethon-desktop:ident-console/provenance.json",
               "read": "recorded by the product itself", "page_build": "ident-console/4da6e44fc2af",
               "declared_sha256": "b06edf74411e", "runs_latest": "51906729525",
               "last": "verified: the host serves the page the commit declared",
               "last_at": "2026-12-26T06:07:30Z"}
try:
    dep = mod.deploy_record("ident", {}, PREV_DEPLOY)
except TypeError as exc:
    bad("the deploy reader does not accept the record an earlier pass read (%s), so a failed read can only erase it" % exc)
    dep = {"read": "unread: " + str(exc)}
if dep.get("declared_sha256") == PREV_DEPLOY["declared_sha256"] and dep.get("runs_latest") == PREV_DEPLOY["runs_latest"]:
    ok("a deploy record that could not be re-read keeps the deployment the product reported")
else:
    bad("a failed deploy read erased what the product had reported: %r" % (dep,))
if "unread on this pass" in (dep.get("read") or ""):
    ok("the kept deploy record says which pass could not read it")
else:
    bad("the kept deploy record does not say why this pass could not read: %r" % (dep.get("read"),))

dep = mod.deploy_record("ident", {}, {})
if dep.get("read", "").startswith("unread:") and "declared_sha256" not in dep:
    ok("a first deploy read that failed is unread, with nothing invented")
else:
    bad("a first failed deploy read produced invented fields: %r" % (dep,))

print("bundle-apps record self-test: %d passed, %d failed" % (PASSED, FAILED))
sys.exit(1 if FAILED else 0)

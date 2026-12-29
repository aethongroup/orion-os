#!/usr/bin/env python3
"""THE PACK FILLS ARE CELLS APPLIED BY KEY, NOT A DIFF AGAINST A VERSION.

Measured 2026-12-25. Every fill of the vendored shell's language packs was a declared patch: a diff whose
"-" side is the bytes of one shell generation. When the site deployed, the base moved under the patch and
the re-vendor refused - 0003 failed at 02:24 with a hunk that no longer applied, and 0010 failed twice in
one day (declared base orion-web-v855, site on v857). Regenerating the patch answers the failure and keeps
the cause: the next deploy costs another regeneration, and the site deployed three times in an hour.

So the fills live here as cells, and a cell names a pack and a key and nothing else:

    {"cells": {"de": {"a_sec": "Sicherheit", ...}, ...}}

A cell has no base, no line number and no context, so a deploy cannot make it fail. `apply` writes the cells
the fetched pack does not already carry - the site's own wording always wins - and `revert` takes exactly
those cells back out, so the upstream bytes can still be proved (verify-shell.py reverses the fills before it
hashes, and the reversed file is byte-identical to what the site served).

WHAT THIS REFUSES, and why each refusal is here:
  * a cell whose value is empty: an empty string is a missing translation wearing a value's clothes.
  * a cell whose value equals the English source: that is English with a different label, which is a gap,
    never a done cell.
  * a cell for a pack that is not in the tree: the cell would land nowhere and be counted as applied.
  * a tree with no packs at all: exit 3, because a run that read nothing is not a pass. It prints how many
    packs it read beside how many the cells name, every time, so a silent zero cannot look like success.

USAGE
  python3 build/shell-fills.py --tree build/live/includes.chroot/usr/share/orion/shell   # apply
  python3 build/shell-fills.py --tree DIR --revert                                        # take them back out
  python3 build/shell-fills.py --tree DIR --check                                         # are they all there?
  python3 build/shell-fills.py --self-test                                                # the fixture, no tree
"""
import argparse
import hashlib
import json
import os
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
CELLS = os.path.join(HERE, "shell-fill-cells.json")
# What a cell replaced, where the pack already answered the key with the ENGLISH. A cell that lands on an
# English copy cannot be reversed by deleting it: upstream carried the key, so deleting leaves a pack that
# no longer matches the bytes the site served. This record is written by apply and consumed by revert, and
# a cell that replaced an English copy and has no entry here is REFUSED rather than deleted.
OVER_ENGLISH = os.path.join(HERE, "shell-fill-over-english.json")
DEFAULT_TREE = os.path.join(HERE, "live", "includes.chroot", "usr", "share", "orion", "shell")


def load_cells(path):
    with open(path, encoding="utf-8") as fh:
        doc = json.load(fh)
    cells = doc.get("cells")
    if not isinstance(cells, dict) or not cells:
        raise SystemExit("%s names no cells; a fill file that fills nothing is a file that hides a gap" % path)
    for code, pack in cells.items():
        if not isinstance(pack, dict) or not pack:
            raise SystemExit("%s: pack %r carries no cells" % (path, code))
        for key, value in pack.items():
            if not isinstance(value, str) or not value.strip():
                raise SystemExit("%s: %s %s carries an empty value - an empty cell is a missing translation "
                                 "wearing a value's clothes" % (path, code, key))
    return cells


def load_over_english(path=None):
    """What the fills replaced, pack by pack: only cells that landed on an English copy are in here."""
    path = path or OVER_ENGLISH
    if not os.path.isfile(path):
        return {}
    try:
        with open(path, encoding="utf-8") as fh:
            doc = json.load(fh)
    except (OSError, ValueError):
        return {}
    got = doc.get("cells")
    return got if isinstance(got, dict) else {}


def save_over_english(cells, path=None):
    path = path or OVER_ENGLISH
    doc = {"_note": "what a fill replaced, where the pack already answered the key with the ENGLISH. Written by "
                    "build/shell-fills.py apply, consumed by its revert, so a cell that landed on an English copy "
                    "reverses to that English copy instead of deleting a key the site served. A cell that replaced "
                    "an English copy and is missing here is refused on revert, never deleted.",
           "cells": cells}
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(doc, fh, ensure_ascii=False, indent=1, sort_keys=True)
        fh.write("\n")


def load_identical(path):
    with open(path, encoding="utf-8") as fh:
        doc = json.load(fh)
    got = doc.get("identical")
    return got if isinstance(got, dict) else {}


def _pack_path(tree, code):
    return os.path.join(tree, "lang", code + ".json")


# THE PACK'S OWN SERIALISATION, NOT THIS FILE'S HABIT.
#
# Measured 2026-12-29, orion-web 38027923d. lang/ar.json is 95,331 bytes and sha256 55ce3144..., and
# json.dumps(doc, ensure_ascii=False, indent=1) + "\n" reproduces it byte for byte. lang/de.json, fr, ja and
# sw are the other way round: one compact line, no trailing newline, and only separators=(",", ":") reproduces
# them. THE PACKS DO NOT SHARE A FORMAT, and this function used to assume they did: it wrote every pack
# compact, so a fill of six cells in ar.json re-serialised all 1,329 of them and moved 8,663 bytes that no
# fill touched. revert() then restored every cell to the upstream value and still produced 5c9ad933 instead
# of 55ce3144 - the file was right and the bytes were not, which is a provenance failure that names the
# wrong thing. (The comment this replaces said the site's packs are one compact line, "checked 2026-12-25".
# It was true of the packs checked that day and false of ar.json now, which is how a byte-exactness rule
# goes stale: the format belongs to the file, not to a habit.)
#
# So the serialisation is read off the file being written, by reproducing its current bytes. A file whose
# bytes no known serialisation reproduces is REFUSED rather than rewritten in this file's favourite shape:
# a new format upstream must be measured and added here, not silently flattened.
SERIALISATIONS = (
    ("compact", lambda doc: json.dumps(doc, ensure_ascii=False, separators=(",", ":"))),
    ("pretty", lambda doc: json.dumps(doc, ensure_ascii=False, indent=1) + "\n"),
)


def serialisation_of(raw):
    """The serialisation this exact file is in, decided by reproducing it. None when none does."""
    try:
        doc = json.loads(raw)
    except ValueError:
        return None
    for name, render in SERIALISATIONS:
        if render(doc).encode("utf-8") == raw:
            return name, render
    return None


def _write(path, data, operation="fill"):
    try:
        with open(path, "rb") as fh:
            raw = fh.read()
    except OSError:
        raw = b""
    if raw:
        got = serialisation_of(raw)
        if got is None:
            raise SystemExit(
                "REFUSED: %s is in a serialisation this writer cannot reproduce, so writing it back would "
                "move bytes no fill touched and a revert could not be proved against upstream. Measure the "
                "file's format against the site and add it to SERIALISATIONS in build/shell-fills.py." % path)
        name, render = got
    else:
        name, render = SERIALISATIONS[0]
    rendered = render(data)
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(rendered)
    _say_record(path, raw, rendered.encode("utf-8"), operation)


def _say_record(path, before, after, operation="fill"):
    """One line saying what this write did to the record that names the file.

    A WRITER THAT SAYS WHAT IT DID IS WORTH MORE THAN A CHECKER THAT SAYS WHAT IT FOUND, because the writer
    knows why. On 2026-12-29 this writer re-serialised lang/ar.json - 1,329 keys, not one string changed,
    86,668 bytes became 95,346 - and SHELL-PROVENANCE.json stayed where it was. Nothing in the commit that did
    it said a word, and two workflows refused on it hours later. So every write that moves bytes now says so,
    names the file, and says whether the record that pins that file moved with it.
    """
    if before == after:
        return
    import hashlib
    here = os.path.dirname(os.path.abspath(path))
    rec_path = None
    for _ in range(4):
        cand = os.path.join(here, "SHELL-PROVENANCE.json")
        if os.path.isfile(cand):
            rec_path = cand
            break
        parent = os.path.dirname(here)
        if parent == here:
            break
        here = parent
    got = hashlib.sha256(after).hexdigest()
    label = "RECORD (%s):" % operation
    if rec_path is None:
        print("%s %s is %s (%d bytes, was %d) and no record sits above it, so nothing pins it"
              % (label, path, got[:16], len(after), len(before)))
        return
    try:
        rec = (json.load(open(rec_path, encoding="utf-8")).get("files") or {})
    except (OSError, ValueError) as exc:
        print("%s %s is %s (%d bytes) and %s could not be read (%s), so whether it moved is not known"
              % (label, path, got[:16], len(after), rec_path, exc))
        return
    rel = os.path.relpath(path, os.path.dirname(rec_path)).replace(os.sep, "/")
    entry = rec.get(rel) or {}
    recorded = entry.get("sha256") or ""
    if recorded == got:
        print("%s %s is %s (%d bytes, was %d) and its record already says so"
              % (label, rel, got[:16], len(after), len(before)))
    else:
        print("%s %s is %s (%d bytes, was %d) and %s records %s (%s bytes) - MOVE THE RECORD IN THIS COMMIT, "
              "or the next build refuses on it"
              % (label, rel, got[:16], len(after), len(before), os.path.basename(rec_path),
                 (recorded[:16] or "<nothing>"), entry.get("bytes", "?")))


def plan(tree, cells, english=None, enforce=False):
    """What would change, without changing it.

    Returns (adds, carried, problems, packs_read, packs_named). `carried` counts cells the fetched pack
    already carries a value for: those are left alone, because the site's own wording is the source of
    truth and a fill that overwrites it is a fill that argues with the product.
    """
    adds, carried, problems = {}, 0, []
    kept = {}
    packs_read = 0
    for code in sorted(cells):
        path = _pack_path(tree, code)
        if not os.path.isfile(path):
            problems.append("no pack for %s at %s - the cells it names would land nowhere" % (code, path))
            continue
        try:
            with open(path, encoding="utf-8") as fh:
                pack = json.load(fh)
        except (OSError, ValueError) as exc:
            problems.append("cannot read %s: %s" % (path, exc))
            continue
        packs_read += 1
        for key in sorted(cells[code]):
            value = cells[code][key]
            if key in pack:
                if isinstance(pack[key], str) and pack[key].strip():
                    # THE SITE'S WORDING WINS - unless what the pack carries IS the English. An English copy is not
                    # a wording, it is the gap standing in the cell, and a fill that leaves it there leaves the gap.
                    # Measured 2026-12-25: 3,952 of the 7,107 English copies are 42 keys, and a fill that only
                    # added absent keys could never touch one of them.
                    if pack[key].strip() != (english.get(key) or "").strip():
                        # A FILL CELL IS AN OVERRIDE, NOT A SUGGESTION. This used to count the cell as carried
                        # and leave the pack alone - "the site's wording wins" - which is right for a pack the
                        # fill has never touched and wrong the moment a fetch replaces a cell we wrote on
                        # purpose. Measured 2026-12-26: e49202ce re-vendored upstream v874 over eight Russian
                        # cells the fill had written, and the next fill run counted all eight as carried, so the
                        # only thing that noticed was a provenance guard, one run later.
                        # In enforce mode the fill wins, and the value the pack carried is kept beside it as a
                        # candidate for a native reader - recorded, never silently dropped.
                        if pack[key] == value:
                            # THE PACK ALREADY SAYS EXACTLY WHAT THE FILL SAYS. That is the ordinary case on a
                            # tree the fill has landed on, and it is not a conflict - only a DIFFERENT value is.
                            carried += 1
                            continue
                        if not enforce:
                            carried += 1
                            continue
                        kept.setdefault(code, {})[key] = pack[key]
                        adds.setdefault(code, {})[key] = value
                        continue
                    adds.setdefault(code, {})[key] = value
                    continue
                # A key the pack carries with an empty string is a gap, and filling it here would not be
                # reversible byte-for-byte: revert removes the key, and the upstream file had it present.
                # Named, so the gap is visible, and left for a form that can restore it.
                problems.append("%s %s is in the pack with an empty value - filling it here would not "
                                "reverse cleanly; fix it upstream or as a patch" % (code, key))
                continue
            adds.setdefault(code, {})[key] = value
    return adds, carried, problems, packs_read, len(cells), kept


def english_source(tree):
    path = os.path.join(tree, "lang", "en.json")
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return {}


def check_against_english(adds, english, identical):
    """A cell identical to the English source is refused unless the fill file names it and says why.

    Measured before this rule was narrowed: 36 of the 608 cells are identical to the English, and most are
    correct - the minute and second symbols are "min" and "s" in Czech, Danish, German and French too, and
    "ORBIT Browser" is a product name. A rule that refused them would have refused the right answer. So the
    fill file carries an entry per cell: "same-word" (the language really uses that word or symbol) or
    "english-gap" (an English copy kept because nothing verified is better). The second kind is not a pass:
    it is printed as a gap on every run, so it cannot go quiet.
    """
    bad, source_cells = [], []
    for code, pack in sorted(adds.items()):
        for key, value in sorted(pack.items()):
            source = english.get(key)
            if not (isinstance(source, str) and source == value):
                continue
            entry = (identical or {}).get("%s %s" % (code, key))
            if not isinstance(entry, dict) or not entry.get("why") or entry.get("kind") not in ("same-word", "english-gap"):
                bad.append("%s %s is the English source (%r) and the fill file does not say why that is right - "
                           "an English copy in a pack is a gap, not a translation" % (code, key, value))
            elif entry["kind"] == "english-gap":
                source_cells.append("%s %s" % (code, key))
    return bad, source_cells


def index_tool_path():
    """The generator that owns the picker's counting rule, wherever this tree keeps it.

    The rule lives in tools/lang_index.py in orion-web and is fetched by the re-vendor; it is deliberately NOT
    copied into this file. A second copy of a counting rule is a second answer to the same question, and the
    picker's numbers are what a person reads.
    """
    env = os.environ.get("ORION_LANG_INDEX")
    if env and os.path.isfile(env):
        return env
    for cand in (os.path.join(HERE, "lang_index.py"),
                 os.path.join(os.path.dirname(HERE), "tools", "lang_index.py"),
                 # where the re-vendor workflow puts the generator it fetched: -pre before the fetch,
                 # and the same file again after it, so a fill at fetch time and a gate run both find it
                 "/tmp/lang_index-pre.py", "/tmp/lang_index.py"):
        if os.path.isfile(cand):
            return cand
    return None


def maintain_index(tree, wrote, tool, verbose=True):
    """Recompute lang/index.json after cells land, because a picker that describes the old packs is a lie.

    Measured 2026-12-25: 224 cells landed in 47 packs and the index was carried forward, so 47 picker rows named
    numbers no pack in that image held, and the disc run died at build/check-lang-index.py. A fill that writes the
    packs and not the index is half a fill. This recomputes with the generator that owns the rule rather than
    bumping the row's fields, because a fill cell does not move absent / value_not_translated / pending the way a
    count bump assumes - that was tried on the Android lane and reverted.
    """
    if not wrote:
        return 0
    index = os.path.join(tree, "lang", "index.json")
    if not os.path.isfile(index):
        return 0  # no picker in this tree, so nothing to drift
    if not tool or not os.path.isfile(tool):
        print("REFUSED: %d cell(s) were written into the packs and %s would then describe numbers the packs no "
              "longer hold. Pass --index-tool <the generator that owns the counting rule> or set "
              "ORION_LANG_INDEX; a fill that leaves the picker stale is half a fill." % (wrote, index),
              file=sys.stderr)
        return 1
    r = subprocess.run([sys.executable, tool, "--lang", os.path.join(tree, "lang")],
                       capture_output=True, text=True)
    if r.returncode != 0:
        print("REFUSED: the index generator %s exited %d after %d cell(s) landed, so the picker was not "
              "recomputed: %s" % (tool, r.returncode, wrote, (r.stdout + r.stderr).strip()[:400]),
              file=sys.stderr)
        return 1
    if verbose:
        print("index: recomputed by %s after %d cell(s) landed" % (os.path.basename(tool), wrote))
    return 0


def apply(tree, cells, identical=None, index_tool=None, verbose=True, record_path=None,
          enforce=False, upstream_commit="", cells_path=None, actions_path=None):
    english = english_source(tree)
    adds, carried, problems, packs_read, packs_named, kept = plan(tree, cells, english, enforce=enforce)
    english_bad, source_cells = check_against_english(adds, english, identical)
    problems += english_bad
    if problems:
        for p in problems:
            print("REFUSED: %s" % p, file=sys.stderr)
    if packs_read == 0:
        print("UNMEASURED: read 0 of %d pack(s) under %s - nothing to fill and nothing to say"
              % (packs_named, tree), file=sys.stderr)
        return 3
    if problems:
        return 1
    # BEFORE ANYTHING IS WRITTEN: a fill that would leave the picker stale is refused with the tree untouched.
    # A refusal after the packs are already rewritten leaves a half-filled tree that no gate can describe.
    total = sum(len(p) for p in adds.values())
    if total and os.path.isfile(os.path.join(tree, "lang", "index.json")) and not (index_tool and os.path.isfile(index_tool)):
        print("REFUSED: %d cell(s) would be written into the packs and lang/index.json would then describe numbers "
              "the packs no longer hold. Pass --index-tool <the generator that owns the counting rule> or set "
              "ORION_LANG_INDEX; a fill that leaves the picker stale is half a fill. Nothing was written."
              % total, file=sys.stderr)
        return 1
    named = 0
    applied = 0
    unchanged = 0
    replaced = load_over_english(record_path)
    # THE RECORD ACCUMULATES WITHIN A GENERATION. Starting from {} meant a second apply over a tree the fill had
    # already touched rewrote the file with only that pass's entries, so a cell the fill wrote earlier read as
    # "found-equal" and a revert left it behind. The fetch clears this file once per fetched generation, which is
    # the boundary that matters: what the fill did to THESE bytes.
    actions = load_actions(actions_path)
    for code, pack in sorted(adds.items()):
        path = _pack_path(tree, code)
        with open(path, encoding="utf-8") as fh:
            data = json.load(fh)
        for key, value in pack.items():
            if key in data and data[key] == value:
                # A CELL THE PACK ALREADY SAYS EXACTLY, SO NOTHING IS REPLACED AND NOTHING IS RECORDED. The value
                # here is either the site's own word or a fill that landed on an earlier run, and there is no way
                # to tell them apart from the tree - so this used to record it as "the English this fill replaced",
                # which invents a key the site never carried whenever the fill is re-run over its own output.
                # Measured 2026-12-26: 42 cells were recorded that way by a second apply, the re-vendor's revert
                # then put those keys back, and seven packs hashed to bytes the site never served.
                unchanged += 1
                # SET, NOT OVERWRITE: a cell this fill wrote on an earlier pass and still carries is still the
                # fill's, and a revert has to be able to take it out. The record describes what the fill did to
                # this tree, not what the last pass happened to do.
                actions.setdefault(code, {}).setdefault(key, {"action": "found-equal"})
                continue
            if (key in data and isinstance(data[key], str) and data[key].strip()
                    and not (code in kept and key in kept[code])):
                # The only way a cell is written over an existing value is that the value IS the English:
                # an English copy is the gap standing in the cell, not the site's wording. The position is
                # recorded too, because a key put back at the end of the pack moves bytes no fill touched
                # and the reverted file would no longer be the file the site served.
                replaced.setdefault(code, {})[key] = {"english": data[key], "at": list(data).index(key)}
                actions.setdefault(code, {})[key] = {"action": "replaced-english", "english": data[key],
                                                     "at": list(data).index(key)}
            elif code in kept and key in kept[code]:
                actions.setdefault(code, {})[key] = {"action": "override"}
            else:
                actions.setdefault(code, {})[key] = {"action": "added"}
            data[key] = value
            applied += 1
        _write(path, data)
        named += len(pack)
    # Only a cell that actually replaced a value can have been recorded as over-English: the unchanged branch
    # records nothing, by design.
    if applied:
        save_over_english(replaced, record_path)
    # EVERY CELL THE FILL NAMES GETS AN ENTRY, NOT ONLY THE ONES THIS RUN WROTE. A cell the pack already said
    # our word for was not written by this run - it agrees - and a revert has to leave it alone rather than
    # delete a word the site carries. A cell the pack answers in its own words is not ours at all and a revert
    # leaves that alone too. Without this pass a revert over a clean tree refused 1,767 cells for having no
    # record, which is the honest answer to a missing record and a useless one when the record was never needed.
    for code in sorted(cells):
        path = _pack_path(tree, code)
        if not os.path.isfile(path):
            continue
        with open(path, encoding="utf-8") as fh:
            data = json.load(fh)
        for key, value in sorted(cells[code].items()):
            if code in actions and key in actions[code]:
                continue
            if key not in data:
                continue
            actions.setdefault(code, {})[key] = (
                {"action": "found-equal"} if data[key] == value else {"action": "foreign"})
    if actions:
        save_actions(actions, actions_path, upstream_commit)
    if kept and cells_path:
        save_kept(cells_path, kept, upstream_commit)
        print("fills: %d cell(s) the fill kept over what the tree carried - each one recorded in %s as a "
              "candidate for a native reader, with the commit that brought the other wording"
              % (sum(len(v) for v in kept.values()), os.path.basename(cells_path)))
    if verbose:
        # A NAMED CELL IS NOT AN APPLIED CELL. This counted every cell the file names as "written" and then
        # reported "42 of the 42 written cells re-wrote a value the pack already held", which reads as 42 cells
        # of work and is 42 cells of nothing: the pack already carried every one of them byte for byte. A cell
        # that overwrites an identical value is unchanged, and it is counted and printed as unchanged.
        print("fills: read %d pack(s) of %d the cells name, applied %d of %d named cell(s), %d already carried by the pack"
              % (packs_read, packs_named, applied, named, carried))
        if unchanged:
            print("fills: %d named cell(s) were already carried byte for byte by their pack - left alone, so they"
                  " count as unchanged, not as applied" % unchanged)
        # THE OTHER DIRECTION OF THE SAME MISTAKE. These cells are not keys the pack is missing - the key is
        # there and its value is the English. Calling that a gap counted a present string as an absent one, so
        # it is named for what it is: the source, sitting in the pack, not translated.
        if source_cells:
            print("fills: %d cell(s) in this file carry the English source itself; named as source - the key is"
                  " present and its value is the English - not counted as done and not as missing: %s"
                  % (len(source_cells), ", ".join(source_cells)))
    return maintain_index(tree, applied, index_tool, verbose=verbose)


ACTIONS = os.path.join(HERE, "shell-fill-actions.json")


def load_actions(path=None):
    """What the fill did to each cell on the generation it was last applied to.

    THIS IS NOT A GUESS ABOUT HISTORY, IT IS A STATEMENT ABOUT THE CURRENT BYTES. Four things can happen to a
    cell a fill names: the pack did not carry the key (added), the pack carried the English (replaced-english),
    the pack already said exactly what the fill says (found-equal), or the pack carried a real translation and we
    kept ours over it (override). Without that record a revert cannot tell an addition from an agreement - both
    look like "the pack carries the fill's word" - and it has to choose between deleting a key the site carries
    and writing English back over a translation the site now has. Measured 2026-12-26: a revert over the ru pack
    wrote 30 English values into a pack the site had translated and dropped two keys, so the reverted bytes were
    ac9e2270 instead of the site's e58909b2.
    """
    try:
        with open(path or ACTIONS, encoding="utf-8") as fh:
            return (json.load(fh) or {}).get("cells") or {}
    except (OSError, ValueError):
        return {}


def save_actions(actions, path=None, stamp=""):
    doc = {"_note": "What the fill did to each cell on the generation it last ran against. Written by "
                    "build/shell-fills.py on every apply; read by --revert, which needs it to tell an addition "
                    "from an agreement. A cell with no entry here has no recorded provenance, and a revert "
                    "refuses it rather than guessing.",
           "generation": stamp, "cells": actions}
    target = path or ACTIONS
    tmp = target + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(doc, fh, indent=1, ensure_ascii=False, sort_keys=True)
        fh.write("\n")
    os.replace(tmp, target)


def load_kept(cells_path):
    """The cells this lane kept over a wording a fetch brought, with the value it beat."""
    try:
        with open(cells_path, encoding="utf-8") as fh:
            return (json.load(fh) or {}).get("kept_over_upstream") or {}
    except (OSError, ValueError):
        return {}


def save_kept(cells_path, kept, upstream_commit=""):
    """Record, in the cells file itself, every cell the fill kept over another wording.

    The fill file is the record of what this lane decided. A fetch that brings a different translation for a
    cell we wrote does not get to replace it quietly, so the fill wins - and the wording it beat is kept here,
    beside the cell, with the commit that brought it. That way a native reader can compare two real strings
    instead of being told one of them was wrong, and the next person sees the history rather than a clean file.
    """
    try:
        with open(cells_path, encoding="utf-8") as fh:
            doc = json.load(fh)
    except (OSError, ValueError) as exc:
        print("COULD-NOT-RECORD: %s could not be read (%s), so the kept cells are not written down"
              % (cells_path, exc), file=sys.stderr)
        return
    store = doc.setdefault("kept_over_upstream", {})
    stamp = time.strftime("%Y-%m-%dT%H:%M:%S%z")
    for code in sorted(kept):
        for key in sorted(kept[code]):
            entry = store.setdefault(code, {}).setdefault(key, {})
            entry["upstream"] = kept[code][key]
            entry["kept"] = doc.get("cells", {}).get(code, {}).get(key)
            if upstream_commit:
                entry["upstream_commit"] = upstream_commit
            entry["kept_at"] = stamp
            entry.setdefault("why", "a fill cell is an override this lane wrote on purpose; a fetch does not "
                                    "replace it, and both strings go to a native reader")
    tmp = cells_path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(doc, fh, indent=2, ensure_ascii=False, sort_keys=False)
        fh.write("\n")
    os.replace(tmp, cells_path)


def revert(tree, cells, verbose=True, record_path=None, cells_path=None, actions_path=None):
    """Take the fills back out, so the upstream bytes can be proved.

    A cell is removed when its pack carries exactly the value this file names - that is the cell this file
    wrote. A cell whose key is in the pack with a different value is a translation nobody here wrote (the
    site's own, or a later fix), and it is left alone and named: removing it would delete work to make a
    hash come out right.
    """
    problems = []
    packs_read = 0
    removed = 0
    restored = 0
    record = load_over_english(record_path)
    kept_record = load_kept(cells_path) if cells_path else {}
    actions = load_actions(actions_path)
    left_equal = 0
    left_foreign = 0
    english = english_source(tree)
    for code in sorted(cells):
        path = _pack_path(tree, code)
        if not os.path.isfile(path):
            problems.append("no pack for %s at %s" % (code, path))
            continue
        try:
            with open(path, encoding="utf-8") as fh:
                data = json.load(fh)
        except (OSError, ValueError) as exc:
            problems.append("cannot read %s: %s" % (path, exc))
            continue
        packs_read += 1
        drop = []
        for key in sorted(cells[code]):
            value = cells[code][key]
            if key not in data:
                continue
            if data[key] == value:
                drop.append(key)
            elif isinstance(data[key], str) and data[key].strip():
                if data[key].strip() == (english.get(key) or "").strip():
                    # The English copy this cell would replace, on a tree the fill has not been applied to:
                    # nothing this file wrote, and not a translation anyone would lose. Left alone, unnamed -
                    # refusing here would make every unfilled tree look like a provenance failure.
                    continue
                problems.append("%s %s carries %r, not the %r this file wrote - leaving it alone"
                                % (code, key, data[key], value))
        if not drop:
            continue
        # ONE PASS, IN THE PACK'S OWN ORDER. Deleting first and re-inserting afterwards moves keys the fill
        # never touched, and then the reverted file is not the file the site served even though every value
        # in it is right. A restored key goes back where it stood; a cell over a missing key is simply gone.
        restore = {}
        kept_here = kept_record.get(code, {})
        acts_here = actions.get(code, {})
        for key in list(drop):
            a = (acts_here.get(key) or {}).get("action")
            if key in kept_here:
                # AN OVERRIDE. The key was upstream's before the fill took it, so the reverted pack puts that
                # wording back rather than dropping the key - dropping it would make the reverted bytes differ
                # from the bytes the site served, for a reason that has nothing to do with the site.
                restore[key] = kept_here[key].get("upstream", "")
            elif a == "replaced-english":
                restore[key] = (acts_here[key].get("english") or "")
            elif a == "added":
                pass  # the key was not there before the fill, so un-applying it removes it
            elif a == "foreign":
                # THE PACK ANSWERS THIS CELL IN ITS OWN WORDS. The fill names it and the pack does not say what the
                # fill says, so this generation's fill did not write it - un-applying it would delete the site's
                # wording to make a hash come out right, which is the mistake revert exists to avoid.
                drop.remove(key)
                left_foreign += 1
            elif a == "found-equal":
                # THE PACK ALREADY SAID WHAT THE FILL SAYS. Un-applying it must leave the cell exactly as it is:
                # the fill did not write it, and removing it would delete a word the site carries.
                drop.remove(key)
                left_equal += 1
            else:
                entry = record.get(code, {}).get(key)
                if entry is not None:
                    restore[key] = entry if isinstance(entry, str) else entry.get("english", "")
                else:
                    problems.append("%s %s carries the fill's word and there is no record of what the fill did "
                                    "to it on this generation - an addition, an override and an agreement cannot "
                                    "be told apart, so un-applying it would be a guess" % (code, key))

        rebuilt = {}
        for key, value in data.items():
            if key in drop:
                if key in restore:
                    rebuilt[key] = restore[key]
                    restored += 1
                record.get(code, {}).pop(key, None)
            else:
                rebuilt[key] = value
        _write(path, rebuilt, operation="revert")
        removed += len(drop)
    if packs_read == 0:
        print("UNMEASURED: read 0 of %d pack(s) under %s" % (len(cells), tree), file=sys.stderr)
        return 3
    if problems:
        for p in problems:
            print("REFUSED: %s" % p, file=sys.stderr)
        return 1
    if restored or os.path.isfile(OVER_ENGLISH):
        save_over_english({c: v for c, v in record.items() if v}, record_path)
    if verbose:
        print("fills reverted: read %d pack(s) of %d the cells name, removed %d cell(s), %d of them put the "
              "English copy back that the fill had replaced" % (packs_read, len(cells), removed, restored))
    return 0


def check(tree, cells):
    """Are the cells there - and when they are not, which way are they not?

    THREE ANSWERS, NAMED APART. Measured 2026-12-25 on this tree: this function printed "42 missing" while
    apply printed "applied 0" on the same packs. Both were reading the same fact - plan() puts a cell the pack
    answers with the ENGLISH into the add list, which is right, because an English copy is the gap standing in
    the cell rather than a wording - but only one of them was naming it correctly. "Missing" says the pack does
    not carry the key; the pack carried it, with the word the English uses, which no write can change. A check
    that disagrees with the tool it checks is worse than no check: the next reader either believes the red or
    learns to skip it, and both are wrong.

    So an add is split by what it is:
      missing      the pack does not carry the key at all - the site dropped a cell the file still names
      over-english the pack answers with the English copy and the fill carries another word - apply lands these
      same-word    the fill's word is the English word too (Czech "Menu", French "1 min", the product name
                   "ORBIT Browser") - no write can change it, and the gate counts it as a gap and never as done.
                   It is NOT a fault and it is NOT required on the record: the record holds the cells a fill
                   replaced where the site already answered in English, and a same-word cell the fill added
                   upstream never had is deleted on revert, which is what makes the reverted bytes the site's.
    Exit 0 when nothing is missing and nothing would be landed.
    """
    english = english_source(tree)
    adds, carried, problems, packs_read, packs_named, _kept = plan(tree, cells, english)
    if packs_read == 0:
        print("UNMEASURED: read 0 of %d pack(s) under %s" % (packs_named, tree), file=sys.stderr)
        return 3
    if problems:
        for p in problems:
            print("REFUSED: %s" % p, file=sys.stderr)
        return 1

    absent, over = {}, {}
    for code in sorted(adds):
        try:
            with open(_pack_path(tree, code), encoding="utf-8") as fh:
                pack = json.load(fh)
        except (OSError, ValueError) as exc:
            print("UNMEASURED: cannot read %s: %s" % (_pack_path(tree, code), exc), file=sys.stderr)
            return 3
        for key, value in sorted(adds[code].items()):
            bucket = over if key in pack else absent
            bucket.setdefault(code, {})[key] = value

    same, landed = {}, {}
    for code in sorted(over):
        for key, value in sorted(over[code].items()):
            source = english.get(key)
            if isinstance(source, str) and source.strip() == value.strip():
                same.setdefault(code, {})[key] = value
            else:
                landed.setdefault(code, {})[key] = value
    n_absent = sum(len(p) for p in absent.values())
    n_landed = sum(len(p) for p in landed.values())
    n_same = sum(len(p) for p in same.values())

    print("fills: read %d pack(s) of %d the cells name, %d cell(s) present" % (packs_read, packs_named, carried))
    if n_same:
        print("  same-word: %d cell(s) answer with the word the English uses too, so no write can change them - "
              "a gap the gate counts, never a done cell" % n_same)
        for code in sorted(same):
            print("    %s: %s" % (code, ", ".join(sorted(same[code])[:8])))
    if n_landed:
        print("  over-english: %d cell(s) answer with the English copy and the fill carries another word - "
              "apply would land these" % n_landed)
        for code in sorted(landed):
            print("    %s: %s" % (code, ", ".join(sorted(landed[code])[:8])))
    if n_absent:
        print("  missing: %d cell(s) the pack does not carry at all" % n_absent)
        for code in sorted(absent):
            print("    %s: %s" % (code, ", ".join(sorted(absent[code])[:8])))
    if n_absent or n_landed:
        return 1
    print("PASS: every cell the file names is in its pack, or is the same word the English uses - and a same-word "
          "cell is a gap the gate counts, not a fault in the fill")
    return 0


def self_test():
    import shutil
    import tempfile
    fails = 0

    def ok(cond, what):
        nonlocal fails
        if cond:
            print("PASS: " + what)
        else:
            fails += 1
            print("FAIL: " + what)

    def tree(root, packs):
        os.makedirs(os.path.join(root, "lang"), exist_ok=True)
        for code, body in packs.items():
            with open(os.path.join(root, "lang", code + ".json"), "w", encoding="utf-8") as fh:
                fh.write(json.dumps(body, ensure_ascii=False, separators=(",", ":")))

    cells = {"cells": {"de": {"a_sec": "Sicherheit", "b_new": "Neu"}}}
    with tempfile.TemporaryDirectory() as td:
        # The self-test writes its own record: a test that writes into the tree it is testing leaves a file
        # behind that the next run reads, and then a passing case depends on what an earlier case did.
        global OVER_ENGLISH, ACTIONS
        OVER_ENGLISH = os.path.join(td, "over-english.json")
        # THE ACTION RECORD IS THE SAME KIND OF FIXTURE. A self-test that wrote the repo's action file would
        # leave entries about packs that only exist in the temp tree, and the next real revert would read them.
        ACTIONS = os.path.join(td, "actions.json")
        cells_path = os.path.join(td, "cells.json")
        with open(cells_path, "w", encoding="utf-8") as fh:
            json.dump(cells, fh)
        loaded = load_cells(cells_path)

        # 1. the same cells land on two different pack sets: no base, no version, nothing to go stale
        for stamp, body in (("v855", {"_meta": {"agent": 1}, "a_sec": "Sicherheit alt"}),
                            ("v857", {"_meta": {"agent": 2}, "z": "Z"})):
            root = os.path.join(td, stamp)
            tree(root, {"de": body, "en": {"a_sec": "Security", "b_new": "New"}})
            rc = apply(root, loaded, verbose=False)
            got = json.load(open(os.path.join(root, "lang", "de.json"), encoding="utf-8"))
            ok(rc == 0 and got.get("b_new") == "Neu", "the cells land on the %s pack set" % stamp)
            if stamp == "v855":
                ok(got.get("a_sec") == "Sicherheit alt",
                   "a cell the pack already carries is left alone - the site's wording wins")
        # 2. revert puts the exact upstream bytes back
        root = os.path.join(td, "v857")
        rc = revert(root, loaded, verbose=False)
        got = json.load(open(os.path.join(root, "lang", "de.json"), encoding="utf-8"))
        ok(rc == 0 and "b_new" not in got and "a_sec" not in got, "revert removes exactly what it wrote")
        ok(sorted(got) == ["_meta", "z"], "revert leaves the upstream keys and their order alone")
        # 3. an English copy is refused, by name
        bad = {"cells": {"de": {"b_new": "New"}}}
        p = os.path.join(td, "bad.json")
        json.dump(bad, open(p, "w", encoding="utf-8"))
        root = os.path.join(td, "fresh")
        tree(root, {"de": {"_meta": {}}, "en": {"b_new": "New"}})
        ok(apply(root, load_cells(p), verbose=False) == 1, "a cell equal to the English source is refused")
        # 4. an empty value is refused at load
        empty = {"cells": {"de": {"b_new": "  "}}}
        p = os.path.join(td, "empty.json")
        json.dump(empty, open(p, "w", encoding="utf-8"))
        try:
            load_cells(p)
            ok(False, "an empty cell value is refused")
        except SystemExit:
            ok(True, "an empty cell value is refused")
        # 5. a pack the tree does not have is named
        gone = {"cells": {"xx": {"b_new": "Neu"}, "de": {"c_ok": "Gut"}}}
        p = os.path.join(td, "gone.json")
        json.dump(gone, open(p, "w", encoding="utf-8"))
        ok(apply(os.path.join(td, "v855"), load_cells(p), verbose=False) == 1,
           "a cell for a pack the tree does not carry is refused, not counted as applied")
        # 6. a tree with no packs is not a pass
        bare = os.path.join(td, "bare")
        os.makedirs(bare, exist_ok=True)
        ok(apply(bare, loaded, verbose=False) == 3, "a tree with no packs exits 3, never 0")

        # 7. cells landing in a tree that has a picker: the index is recomputed by the generator that owns the
        #    rule, and a fill that would leave the picker stale is refused by name.
        pick = os.path.join(td, "pick")
        tree(pick, {"de": {"_meta": {}}, "en": {"a_sec": "Security", "b_new": "New"}})
        with open(os.path.join(pick, "lang", "index.json"), "w", encoding="utf-8") as fh:
            json.dump({"de": {"pack_keys": 0}}, fh)
        ok(apply(pick, loaded, verbose=False) == 1,
           "cells landing in a tree with an index and no generator are refused, not written quietly")
        stub = os.path.join(td, "stub_index.py")
        with open(stub, "w", encoding="utf-8") as fh:
            fh.write("import json,os,sys\n"
                     "lang=sys.argv[sys.argv.index('--lang')+1]\n"
                     "d=json.load(open(os.path.join(lang,'de.json'),encoding='utf-8'))\n"
                     "json.dump({'de':{'pack_keys':len([k for k in d if not k.startswith('_')])}},\n"
                     "          open(os.path.join(lang,'index.json'),'w',encoding='utf-8'))\n")
        ok(apply(pick, loaded, index_tool=stub, verbose=False) == 0,
           "cells landing with a generator recompute the index")
        got = json.load(open(os.path.join(pick, "lang", "index.json"), encoding="utf-8"))
        ok(got["de"]["pack_keys"] == 2, "the index was recomputed from the packs, not carried")

        # 8. an English copy is the gap standing in the cell, so a fill replaces it; a pack's own wording is not
        #    touched. Both directions, because the difference decides whether 3,952 cells can ever be cleared.
        mix = os.path.join(td, "mix")
        tree(mix, {"de": {"_meta": {}, "a_sec": "Security", "b_new": "Neu von der Seite"},
                   "en": {"a_sec": "Security", "b_new": "New"}})
        rc = apply(mix, loaded, verbose=False)
        got = json.load(open(os.path.join(mix, "lang", "de.json"), encoding="utf-8"))
        ok(rc == 0 and got.get("a_sec") == "Sicherheit", "a cell the pack carries as English is replaced")
        ok(got.get("b_new") == "Neu von der Seite", "a cell the pack translates its own way is left alone")

        # 9. THE CASE THAT WAS INVISIBLE, AND THE ONE THAT COST A RE-VENDOR ITS RUN. The fill's word is the word
        #    the English uses too (Czech "Menu", French "1 min"), and the site does not carry the key at all. apply
        #    writes it, check calls it a same-word cell - a gap the gate counts, not a cell the site dropped - and
        #    NOTHING IS RECORDED, because nothing was replaced. Recording it would invent a key the site never
        #    carried; the revert would then put it back and the bytes would stop being the site's. Measured
        #    2026-12-26: exactly that, on 42 cells across seven packs, and the re-vendor failed on the hashes.
        same = os.path.join(td, "same")
        tree(same, {"de": {"_meta": {}}, "en": {"br_menu": "Menu"}})
        upstream_bytes = open(os.path.join(same, "lang", "de.json"), "rb").read()
        same_cells = {"cells": {"de": {"br_menu": "Menu"}},
                      "identical": {"de br_menu": {"kind": "same-word",
                                                   "why": "German, Danish and Czech all call it Menu"}}}
        p = os.path.join(td, "same.json")
        json.dump(same_cells, open(p, "w", encoding="utf-8"))
        same_loaded = load_cells(p)
        same_identical = load_identical(p)
        ok(apply(same, same_loaded, identical=same_identical, verbose=False) == 0, "apply lands the same-word cell")
        ok(check(same, same_loaded) == 0,
           "check counts it as a gap, not as a missing cell and not as a fault")
        ok("br_menu" not in (load_over_english().get("de") or {}),
           "nothing is recorded for a cell that replaced nothing - the record holds what a fill replaced")
        ok(revert(same, same_loaded, verbose=False) == 0, "revert runs")
        ok(open(os.path.join(same, "lang", "de.json"), "rb").read() == upstream_bytes,
           "revert gives the upstream bytes back byte for byte, with no key the site never carried")

        # 10. the other side of the same split: the pack answers with the English and the fill carries another
        #     word. check must name it as work apply would do, not as a missing cell, and the two must agree
        #     before and after it lands.
        side = os.path.join(td, "side")
        tree(side, {"de": {"_meta": {}, "a_sec": "Security"}, "en": {"a_sec": "Security"}})
        side_cells = {"cells": {"de": {"a_sec": "Sicherheit"}}}
        p = os.path.join(td, "side.json")
        json.dump(side_cells, open(p, "w", encoding="utf-8"))
        side_loaded = load_cells(p)
        ok(check(side, side_loaded) == 1, "check refuses a cell still answered by the English copy")
        ok(apply(side, side_loaded, verbose=False) == 0, "apply lands it")
        got = json.load(open(os.path.join(side, "lang", "de.json"), encoding="utf-8"))
        ok(got.get("a_sec") == "Sicherheit", "the pack now carries the fill's word")
        ok(check(side, side_loaded) == 0, "check is green on the tree apply just finished")

        # 11. THE PROVENANCE PAIR. The record exists so a revert can give the site its bytes back, and the shell's
        #     provenance hashes are taken of those bytes - so three things have to hold together, and each one is a
        #     way the re-vendor failed or could fail:
        #       - apply then revert gives the upstream bytes back;
        #       - a second apply over its own output records nothing new, because a re-run replaces nothing;
        #       - a CHANGED fill set changes the tree's own bytes, so the provenance record's file hash has to be
        #         re-derived in the same cut as the change and never after it.
        # 12. A FILL CELL IS AN OVERRIDE, AND A FETCH DOES NOT REPLACE IT. The pack carries a translation the
        #     fetch brought and the fill carries ours. Without the flag the pack's word wins - the old behaviour,
        #     and why eight Russian cells the fill had written survived a re-vendor's overwrite. With it the fill
        #     wins, the beaten word is recorded beside the cell, and a revert puts that word back rather than
        #     deleting the key, so the reverted pack is still the bytes the site served.
        over = os.path.join(td, "over")
        tree(over, {"de": {"_meta": {}, "b_new": "Neu von der Seite"}, "en": {"b_new": "New"}})
        p = os.path.join(td, "over.json")
        json.dump({"cells": {"de": {"b_new": "Neu von uns"}}}, open(p, "w", encoding="utf-8"))
        over_loaded = load_cells(p)
        rec = os.path.join(td, "over-rec.json")
        ok(apply(over, over_loaded, verbose=False, record_path=rec) == 0,
           "apply runs against a pack that carries its own wording")
        got = json.load(open(os.path.join(over, "lang", "de.json"), encoding="utf-8"))
        ok(got.get("b_new") == "Neu von der Seite", "without the flag the pack's own wording is left alone")
        upstream_bytes = open(os.path.join(over, "lang", "de.json"), "rb").read()
        ok(apply(over, over_loaded, verbose=False, record_path=rec, enforce=True,
                 upstream_commit="e49202ce", cells_path=p) == 0, "with the flag the fill is enforced")
        got = json.load(open(os.path.join(over, "lang", "de.json"), encoding="utf-8"))
        ok(got.get("b_new") == "Neu von uns", "the fill's word wins over the one the fetch brought")
        kept = (json.load(open(p, encoding="utf-8")).get("kept_over_upstream") or {}).get("de", {})
        ok((kept.get("b_new") or {}).get("upstream") == "Neu von der Seite",
           "the wording it beat is recorded beside the cell, not dropped")
        ok((kept.get("b_new") or {}).get("upstream_commit") == "e49202ce",
           "and the commit that brought it is recorded with it")
        ok(revert(over, over_loaded, verbose=False, record_path=rec, cells_path=p) == 0,
           "revert runs over an enforced fill")
        ok(open(os.path.join(over, "lang", "de.json"), "rb").read() == upstream_bytes,
           "revert puts the upstream wording back, so the reverted pack is still the bytes the site served")

        prov = os.path.join(td, "prov")
        tree(prov, {"de": {"_meta": {}, "a_sec": "Security", "b_new": "New"},
                    "en": {"a_sec": "Security", "b_new": "New"}})
        prov_upstream = open(os.path.join(prov, "lang", "de.json"), "rb").read()
        p = os.path.join(td, "prov.json")
        json.dump({"cells": {"de": {"a_sec": "Sicherheit"}}}, open(p, "w", encoding="utf-8"))
        prov_loaded = load_cells(p)
        ok(apply(prov, prov_loaded, verbose=False) == 0, "the provenance case lands its cell")
        filled_first = hashlib.sha256(open(os.path.join(prov, "lang", "de.json"), "rb").read()).hexdigest()
        first_record = json.dumps(load_over_english().get("de"), sort_keys=True)
        ok(revert(prov, prov_loaded, verbose=False) == 0, "and reverts")
        ok(open(os.path.join(prov, "lang", "de.json"), "rb").read() == prov_upstream,
           "revert reproduces the upstream bytes, which is what the provenance hash is taken of")
        ok(apply(prov, prov_loaded, verbose=False) == 0, "a second apply over its own output")
        ok(json.dumps(load_over_english().get("de"), sort_keys=True) == first_record,
           "a second apply records nothing new - it replaced nothing")
        p = os.path.join(td, "prov2.json")
        json.dump({"cells": {"de": {"a_sec": "Sicherheit", "b_new": "Neu"}}}, open(p, "w", encoding="utf-8"))
        grew_loaded = load_cells(p)
        ok(apply(prov, grew_loaded, verbose=False) == 0, "a fill set that grew lands its new cell")
        filled_grew = hashlib.sha256(open(os.path.join(prov, "lang", "de.json"), "rb").read()).hexdigest()
        ok(filled_grew != filled_first,
           "a changed fill set changes the tree's own bytes, so the provenance file hash is re-derived in the same cut")
        ok(revert(prov, grew_loaded, verbose=False) == 0, "and reverts")
        ok(open(os.path.join(prov, "lang", "de.json"), "rb").read() == prov_upstream,
           "and still gives the upstream bytes back, because the record grew with it")
    print("%s: %d failure(s)" % ("FAIL" if fails else "PASS", fails))
    return 1 if fails else 0


def main(argv):
    ap = argparse.ArgumentParser()
    ap.add_argument("--tree", default=DEFAULT_TREE)
    ap.add_argument("--cells", default=CELLS)
    ap.add_argument("--revert", action="store_true")
    ap.add_argument("--index-tool", default=None,
                    help="the generator that owns the picker counting rule (tools/lang_index.py); required when cells land in a tree that has a lang/index.json")
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--quiet", action="store_true")
    ap.add_argument("--self-test", action="store_true")
    ap.add_argument("--enforce-fill", action="store_true",
                    help="a cell the fill file names wins over a different value the tree carries, and the value "
                         "it beat is recorded beside the cell as a candidate for a native reader. This is what a "
                         "fetch uses: a fill is an override, not a suggestion.")
    ap.add_argument("--actions", default=None,
                    help="where the record of what the fill did to each cell lives "
                         "(default: build/shell-fill-actions.json)")
    ap.add_argument("--upstream-commit", default="",
                    help="with --enforce-fill: the commit that brought the other wording, recorded with it")
    ap.add_argument("--record", default=None,
                    help="where the record of what a fill replaced lives (default: build/shell-fill-over-english.json). "
                         "The fixture passes its own, so a test run cannot write into the tree it is testing.")
    args = ap.parse_args(argv[1:])
    if args.self_test:
        return self_test()
    cells = load_cells(args.cells)
    identical = load_identical(args.cells)
    if args.revert:
        return revert(args.tree, cells, verbose=not args.quiet, record_path=args.record, cells_path=args.cells,
                      actions_path=args.actions)
    if args.check:
        return check(args.tree, cells)
    return apply(args.tree, cells, identical=identical,
                 index_tool=args.index_tool or index_tool_path(), verbose=not args.quiet,
                 record_path=args.record, enforce=args.enforce_fill,
                 upstream_commit=args.upstream_commit, cells_path=args.cells, actions_path=args.actions)


if __name__ == "__main__":
    sys.exit(main(sys.argv))

#!/usr/bin/env python3
"""Is the APK the proof installs actually signed, by a key we can see, over the bytes it ships?

"Signed" has been a claim this tree made twice without checking the chain: the APK carries
META-INF/ORION.SF and ORION.RSA, which is APK Signature Scheme v1, and a v2/v3 signature lives in
the APK Signing Block that never appears as a zip entry - so a listing of the archive cannot tell
the two apart. This reads the file itself:

  * the APK Signing Block's ID-value pairs, which say whether v2 (0x7109871a) and v3
    (0xf05368c0) are present;
  * the v1 signature: the PKCS#7 block in META-INF is checked over MANIFEST.MF, and every entry
    MANIFEST.MF lists has its digest recomputed from the archive's bytes, so a file that changed
    after signing is caught here rather than at install;
  * the signer's certificate subject and SHA-256 fingerprint, so the run names who signed it.

The certificate is not chained to a public root: the key is generated per build and thrown away
with the work directory (build/android-sample/build.sh), and that is deliberate - a keystore in the
tree is a private key in a public repository. What this proves is that the bytes are the bytes the
signer signed, and which key signed them. What it cannot prove is that the key belongs to anybody
in particular, and it says so instead of implying otherwise.

    build/check-apk-signer.py [APK]

Exit codes are build/GATES.md's: 0 measured and signed, 1 measured and not, 3 could not measure
(no APK, no openssl, no META-INF) - and 3 is not a pass.
"""
import base64
import hashlib
import os
import struct
import subprocess
import sys
import tempfile
import zipfile

V2 = 0x7109871A
V3 = 0xF05368C0


def signing_block(path):
    """(list of scheme IDs, note) from the APK Signing Block, read from the bytes."""
    with open(path, "rb") as handle:
        data = handle.read()
    eocd = data.rfind(b"PK\x05\x06")
    if eocd < 0:
        return [], "no end-of-central-directory record"
    cd = struct.unpack("<I", data[eocd + 16:eocd + 20])[0]
    if cd < 32 or data[cd - 16:cd] != b"APK Sig Block 42":
        return [], "no APK Signing Block before the central directory (v1 only, if anything)"
    size = struct.unpack("<Q", data[cd - 24:cd - 16])[0]
    pos, end, ids = cd - size, cd - 24, []
    while pos + 12 <= end:
        length = struct.unpack("<Q", data[pos:pos + 8])[0]
        ident = struct.unpack("<I", data[pos + 8:pos + 12])[0]
        ids.append(ident)
        pos += 8 + length
    return ids, ""


def manifest_digests(raw):
    """[(name, algorithm, base64 digest)] from MANIFEST.MF, in file order."""
    out, name = [], None
    for line in raw.decode("utf-8", "replace").splitlines():
        if line.startswith("Name: "):
            name = line[6:].strip()
        elif line and ":" in line and name:
            head, _, value = line.partition(": ")
            if head.strip().endswith("-Digest"):
                out.append((name, head.strip().replace("-Digest", "").lower(), value.strip()))
    return out


def normalise(fingerprint):
    """A SHA-256 fingerprint as lowercase hex with no separators, from any common spelling."""
    return "".join(c for c in (fingerprint or "").lower() if c in "0123456789abcdef")


def check(path, expect=None):
    """(ok, lines) - the verdict and what it read.

    expect is an expected signer fingerprint, when the caller has one recorded. It is what makes
    this a gate for a product rather than a report about a sample: Android refuses to install an
    update signed by a different key (INSTALL_FAILED_UPDATE_INCOMPATIBLE), and every product here
    has to update itself from inside with no manual reinstall - so a build that regenerates its
    key must go red in CI, not in the field on a phone that already has the app.
    """
    if not os.path.isfile(path):
        return None, ["no APK at %s" % path]
    lines, ok = [], True
    try:
        archive = zipfile.ZipFile(path)
    except Exception as exc:
        return None, ["not a zip: %s: %s" % (type(exc).__name__, exc)]
    names = set(archive.namelist())
    ids, note = signing_block(path)
    schemes = []
    if V2 in ids:
        schemes.append("v2")
    if V3 in ids:
        schemes.append("v3")
    rsa = [n for n in names if n.startswith("META-INF/") and n.endswith((".RSA", ".EC", ".DSA"))]
    if rsa:
        schemes.append("v1")
    lines.append("signature schemes: %s%s" % (", ".join(schemes) or "none",
                                              (" (%s)" % note) if note else ""))
    if not rsa:
        return None, lines + ["no v1 signature block in META-INF, so the chain cannot be read here"]
    block = rsa[0]
    with tempfile.TemporaryDirectory() as work:
        sig = os.path.join(work, os.path.basename(block))
        with open(sig, "wb") as handle:
            handle.write(archive.read(block))
        if "META-INF/MANIFEST.MF" not in names:
            return None, lines + ["no META-INF/MANIFEST.MF beside %s" % block]
        mf = os.path.join(work, "MANIFEST.MF")
        with open(mf, "wb") as handle:
            handle.write(archive.read("META-INF/MANIFEST.MF"))
        # A JAR signature is a chain of three: the PKCS#7 block signs the .SF file, the .SF file
        # digests MANIFEST.MF, and MANIFEST.MF digests every entry. Checking the block against
        # MANIFEST.MF directly is what a first version of this did, and it reported "bad
        # signature" on an APK that was perfectly signed.
        sf_name = os.path.splitext(block)[0] + ".SF"
        sf = os.path.join(work, "SIG.SF")
        if sf_name not in names:
            return None, lines + ["no %s beside %s, so the v1 chain is incomplete" % (sf_name, block)]
        with open(sf, "wb") as handle:
            handle.write(archive.read(sf_name))
        try:
            verified = subprocess.run(["openssl", "smime", "-verify", "-binary", "-inform", "DER",
                                       "-in", sig, "-content", sf, "-noverify", "-out", os.devnull],
                                      capture_output=True, text=True, timeout=120)
        except FileNotFoundError:
            return None, lines + ["openssl is not on this machine, so the v1 signature "
                                  "cannot be checked here"]
        except Exception as exc:
            return None, lines + ["openssl could not run: %s: %s" % (type(exc).__name__, exc)]
        if verified.returncode != 0:
            ok = False
            why = (verified.stderr.strip().splitlines() or ["no message"])[0][:160]
            lines.append("the v1 signature does not verify over %s: %s" % (sf_name, why))
        else:
            lines.append("the v1 signature verifies over %s" % sf_name)
            # The middle link: the .SF digests MANIFEST.MF, so a manifest that changed after
            # signing is caught here even though every entry digest below still matches itself.
            sf_text = archive.read(sf_name).decode("utf-8", "replace")
            want_mf = ""
            for line in sf_text.splitlines():
                if line.startswith("SHA-256-Digest-Manifest:"):
                    want_mf = line.split(":", 1)[1].strip()
            got_mf = base64.b64encode(
                hashlib.sha256(archive.read("META-INF/MANIFEST.MF")).digest()).decode()
            if want_mf and want_mf != got_mf:
                ok = False
                lines.append("%s digests MANIFEST.MF as %s and the archive's manifest hashes to %s"
                             % (sf_name, want_mf[:12], got_mf[:12]))
            elif want_mf:
                lines.append("%s's digest of MANIFEST.MF matches the archive" % sf_name)
            signed_by = [l.strip() for l in sf_text.splitlines()
                         if l.startswith("X-Android-APK-Signed:")]
            if signed_by:
                lines.append("the .SF says it was also signed by APK Signature Scheme %s"
                             % signed_by[0].split(":", 1)[1].strip())
        certs = subprocess.run(["openssl", "pkcs7", "-inform", "DER", "-in", sig, "-print_certs",
                                "-noout"], capture_output=True, text=True, timeout=120)
        subject = [l.strip() for l in (certs.stdout or "").splitlines() if l.startswith("subject=")]
        if subject:
            lines.append("signer: %s" % subject[0][len("subject="):][:160])
        der = subprocess.run(["openssl", "pkcs7", "-inform", "DER", "-in", sig, "-print_certs"],
                             capture_output=True, timeout=120).stdout
        if der:
            begin = der.find(b"-----BEGIN CERTIFICATE-----")
            end = der.find(b"-----END CERTIFICATE-----")
            if begin >= 0 and end > begin:
                pem = der[begin:end + len(b"-----END CERTIFICATE-----")]
                body = b"".join(pem.splitlines()[1:-1])
                try:
                    raw = base64.b64decode(body)
                    got = hashlib.sha256(raw).hexdigest()
                    lines.append("signer certificate sha256: %s" % got)
                    want = normalise(expect)
                    if want:
                        if want != got:
                            ok = False
                            lines.append(
                                "the signer is not the key this build is supposed to carry: "
                                "expected %s, got %s - an update signed by a different key is "
                                "refused by Android with INSTALL_FAILED_UPDATE_INCOMPATIBLE, and "
                                "this app has to update itself from inside"
                                % (want[:16], got[:16]))
                        else:
                            lines.append("the signer matches the recorded fingerprint (%s)" % want[:16])
                    else:
                        lines.append(
                            "no expected fingerprint was given, so a regenerated key would not be "
                            "caught here - a product's gate must pass --expect-sha256, and a "
                            "per-build key is only safe for a sample nobody updates")
                except Exception:
                    pass
    digests = manifest_digests(archive.read("META-INF/MANIFEST.MF"))
    bad = []
    for name, algorithm, want in digests:
        if name not in names:
            bad.append("%s is listed in MANIFEST.MF and not in the archive" % name)
            continue
        got = base64.b64encode(hashlib.new(algorithm, archive.read(name)).digest()).decode()
        if got != want:
            bad.append("%s: %s digest is %s in MANIFEST.MF and %s in the archive"
                       % (name, algorithm, want[:12], got[:12]))
    if bad:
        ok = False
        lines.extend(bad[:5])
    else:
        lines.append("all %d entries MANIFEST.MF lists match their digests" % len(digests))
    return ok, lines


def lines_fingerprint(lines):
    """The fingerprint a previous check() reported, so the self-test can expect the right one."""
    for line in lines:
        if line.startswith("signer certificate sha256: "):
            return line.split(": ", 1)[1].strip()
    return ""


def self_test(path):
    """The check has to fail when the bytes are not the bytes that were signed.

    Two plants, both on a copy: one byte changed inside classes.dex (a modified payload), and one
    byte changed inside MANIFEST.MF (a manifest that no longer matches the .SF's digest of it).
    A check that passes either of those is a check that cannot fail on the thing it names.
    """
    if not os.path.isfile(path):
        print("COULD NOT MEASURE: no APK to plant defects in at %s" % path)
        return False
    with tempfile.TemporaryDirectory() as work:
        ok, lines = check(path)
        good = ok is True
        print("the APK as built reads %s" % ("signed" if good else "NOT signed"))
        if not good:
            print("  " + " / ".join(lines[-3:]))
        caught = 0
        for name, target, offset in (("a byte changed inside classes.dex", "classes.dex", 100),
                                     ("a byte changed inside MANIFEST.MF", "META-INF/MANIFEST.MF", 40)):
            broken = os.path.join(work, "broken.apk")
            with zipfile.ZipFile(path) as zin, zipfile.ZipFile(broken, "w") as zout:
                for item in zin.infolist():
                    data = zin.read(item.filename)
                    if item.filename == target and len(data) > offset:
                        data = bytearray(data)
                        data[offset] ^= 0xFF
                        data = bytes(data)
                    zout.writestr(item, data)
            verdict, _ = check(broken)
            if verdict is False:
                caught += 1
                print("  caught: %s" % name)
            else:
                print("  MISS a planted defect passed: %s" % name)
        # A wrong expectation has to fail too, or the mode is decoration.
        wrong = check(path, expect="00" * 32)[0]
        if wrong is False:
            caught += 1
            print("  caught: an expected fingerprint that does not match the signer")
        else:
            print("  MISS a planted defect passed: an expected fingerprint that does not match")
        right = check(path, expect=lines_fingerprint(lines))[0]
        if right is True:
            caught += 1
            print("  caught: no false alarm when the expectation matches the signer")
        else:
            print("  MISS the right fingerprint was rejected")
        print("\nself-test: %d of 4 planted cases caught" % caught)
        return good and caught == 4


def main(argv):
    # Positional arguments are the ones that are not a flag or a flag's value, so
    # `--expect-sha256 X apk` names the APK rather than reading the flag as its path.
    args, skip = [], False
    for a in argv[1:]:
        if skip:
            skip = False
            continue
        if a in ("--self-test",):
            continue
        if a in ("--expect-sha256", "--expect-file"):
            skip = True
            continue
        args.append(a)
    path = args[0] if args else os.path.join(os.path.dirname(os.path.abspath(__file__)),
                                             "android-sample", "ORION-Sample.apk")
    expect = None
    for i, a in enumerate(argv):
        if a == "--expect-sha256" and i + 1 < len(argv):
            expect = argv[i + 1]
        elif a == "--expect-file" and i + 1 < len(argv):
            try:
                with open(argv[i + 1]) as handle:
                    for line in handle:
                        line = line.strip()
                        if line and not line.startswith("#"):
                            expect = line
                            break
            except OSError as exc:
                print("COULD NOT MEASURE: cannot read the expected fingerprint from %s: %s"
                      % (argv[i + 1], exc))
                return 3
    if "--self-test" in argv:
        return 0 if self_test(path) else 1
    ok, lines = check(path, expect=expect)
    for line in lines:
        print(line)
    if ok is None:
        print("COULD NOT MEASURE: the signer of %s was not read. This is not a pass." % path)
        return 3
    print("%s: %s" % ("SIGNED" if ok else "NOT SIGNED AS CLAIMED", path))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))

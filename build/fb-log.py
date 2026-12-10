#!/usr/bin/env python3
"""Put the installed machine's own first-boot log into the proof, whole.

The first boot writes what it did to /var/log/orion-firstboot.log. Until now the run
kept thirty lines of it, which is always the tail of some dpkg transaction, so every
failed program read "the archive did not install" with nothing behind it. The console
is the only channel out of the guest, so the log travels base64 (gzipped first, since
dpkg progress lines are most of the bytes) between two markers, and this turns that
block back into a file beside the serial log it came in.

  fb-log.py <serial-log> <out-file>

Exit 0 when a log was written, 3 when the serial log carries no block (the step did
not run), 1 when the block is there but cannot be unpacked. A missing log is not an
empty log, and the difference is the whole point of the file.
"""
import base64
import gzip
import io
import sys

BEGIN = "FBLOG_BEGIN"
END = "FBLOG_END"
PREFIX = "FBLOGB64 "


def main():
    if len(sys.argv) != 3:
        print("usage: fb-log.py <serial-log> <out-file>", file=sys.stderr)
        return 3
    serial, out = sys.argv[1], sys.argv[2]
    try:
        with open(serial, "r", errors="replace") as fh:
            text = fh.read()
    except OSError as exc:
        print("fb-log: cannot read %s: %s" % (serial, exc), file=sys.stderr)
        return 3
    if BEGIN not in text:
        print("fb-log: %s carries no %s marker: the dump step did not run" % (serial, BEGIN))
        return 3
    body = text.split(BEGIN, 1)[1]
    body = body.split(END, 1)[0] if END in body else body
    chunks = []
    for line in body.splitlines():
        line = line.strip()
        # The console echoes and wraps; a line only counts when it is one of ours.
        idx = line.find(PREFIX)
        if idx >= 0:
            chunks.append(line[idx + len(PREFIX):].strip())
    if not chunks:
        print("fb-log: %s has %s but no base64 lines under it" % (serial, BEGIN))
        return 1
    joined = "".join(chunks)
    # A serial console may still lose a character; a block that is short of a final
    # group is padded here and decoded, so a truncated tail costs the last few lines
    # of the log instead of all of it.
    joined = joined.strip()
    # A base64 body can never leave a single character over: if it does, a character was
    # lost in transit, and the fix is to drop it rather than pad a group that cannot
    # exist. Run 144 came back "number of data characters (8293) cannot be 1 more than a
    # multiple of 4" and the whole first-boot log was thrown away over one byte.
    if len(joined) % 4 == 1:
        joined = joined[:-1]
    if len(joined) % 4:
        joined += "=" * (4 - len(joined) % 4)
    try:
        raw = base64.b64decode(joined, validate=False)
        plain = gzip.GzipFile(fileobj=io.BytesIO(raw)).read()
    except Exception as exc:
        print("fb-log: the block in %s does not decode: %s" % (serial, exc))
        return 1
    with open(out, "wb") as fh:
        fh.write(plain)
    lines = plain.count(b"\n") + 1
    print("fb-log: %d bytes, %d lines of the first boot's own log -> %s" % (len(plain), lines, out))
    return 0


if __name__ == "__main__":
    sys.exit(main())

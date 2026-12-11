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
import sys
import zlib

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
    # Records first: each carries its own offset, checksum and padding, so a damaged one
    # is dropped and the rest still decode. The old continuous base64 is still read, for
    # the serial logs already in past runs' artifacts.
    import re
    records = {}
    damaged = []
    for m in re.finditer(r"FBLOGP (\d+) ([0-9a-f]{4}) ([A-Za-z0-9+/=]+)", body):
        idx, crc, b64 = int(m.group(1)), int(m.group(2), 16), m.group(3)
        try:
            rec = base64.b64decode(b64, validate=True)
        except Exception:  # noqa: BLE001
            damaged.append(idx)
            continue
        if zlib.crc32(rec) & 0xffff != crc:
            damaged.append(idx)
            continue
        records[idx] = rec
    if records:
        last = max(records)
        gaps = [i for i in range(last + 1) if i not in records]
        # Each record is its own gzip stream, so one that will not decompress costs its
        # own 3 KB and the rest of the log still arrives.
        plain = b""
        broken = []
        for i in sorted(records):
            try:
                plain += gzip.decompress(records[i])
            except Exception:  # noqa: BLE001
                broken.append(i)
        if not plain:
            print("fb-log: the records in %s decoded to nothing" % (serial))
            return 1
        with open(out, "wb") as fh:
            fh.write(plain)
        lost = sorted(set(gaps + damaged + broken))
        print("fb-log: %d of %d record(s), %d bytes, %d lines of the first boot's own log -> %s%s"
              % (len(records), last + 1, len(plain), plain.count(b"\n") + 1, out,
                 "" if not lost else
                 " (PARTIAL: record(s) %s did not arrive; the rest of the log is whole)"
                 % ",".join(str(g) for g in lost[:12])))
        return 0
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
    except Exception as exc:
        print("fb-log: the block in %s is not base64: %s" % (serial, exc))
        return 1
    # Decompress what arrived instead of all of it or none of it. gzip.GzipFile insists
    # on the end-of-stream marker, so one character lost in transit threw away a whole
    # first-boot log - twice, over 8293 characters that could not be a multiple of four.
    # A decompressor that takes bytes as they come gives back every line up to the damage
    # and says how far it got.
    d = zlib.decompressobj(16 + zlib.MAX_WBITS)
    try:
        plain = d.decompress(raw) + d.flush()
    except zlib.error as exc:
        print("fb-log: the block in %s is damaged beyond the first line: %s" % (serial, exc))
        return 1
    if not plain:
        print("fb-log: the block in %s decoded to nothing" % (serial))
        return 1
    partial = not d.eof
    with open(out, "wb") as fh:
        fh.write(plain)
    lines = plain.count(b"\n") + 1
    print("fb-log: %d bytes, %d lines of the first boot's own log -> %s%s"
          % (len(plain), lines, out,
             " (PARTIAL: the stream ended early, so the last lines are missing)" if partial else ""))
    return 0


if __name__ == "__main__":
    sys.exit(main())

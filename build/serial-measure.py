#!/usr/bin/env python3
"""Measure one bounded guest command and preserve its exit status and output."""
import argparse
import base64
import binascii
import json
from pathlib import Path
import re
import secrets
import subprocess
import sys
import time


SERIAL = Path(__file__).with_name("serial-run.py")


def probe(sock, log, tag, command, timeout):
    nonce = secrets.token_hex(10)
    frame = f"ORION_PROBE_{nonce}"
    end = f"{frame}_END"
    # Build the result markers at execution time. Echoing the submitted command
    # cannot satisfy the transport's wait or count as a guest response.
    line = (f"ORIONPROBE={nonce}; ORIONV=$({command} 2>&1); ORIONRC=$?; "
            "printf '\\nORION_PROBE_%s:%s:' \"$ORIONPROBE\" \"$ORIONRC\"; "
            "printf '%s' \"$ORIONV\" | base64 -w 0; "
            "printf ':ORION_PROBE_%s_END\\n' \"$ORIONPROBE\"")
    try:
        tx = subprocess.run(
            [sys.executable, str(SERIAL), str(sock), str(log), "--send", line,
             "--wait", end, "--connect-timeout", "5", "--timeout", str(timeout)],
            capture_output=True, encoding="utf-8", errors="replace", timeout=timeout + 10,
        )
    except (OSError, subprocess.TimeoutExpired) as exc:
        return 3, {"probe": tag, "state": "unmeasured", "reason": type(exc).__name__}
    if tx.returncode:
        return 3, {"probe": tag, "state": "unmeasured", "reason": "serial transport did not receive a complete frame", "transport_exit": tx.returncode}

    # The serial socket and QEMU's log have independent delivery. Wait briefly
    # for a complete record in the evidence file, not just a prefix or an echo.
    pattern = re.compile(rb"(?m)^" + frame.encode() + rb":([0-9]{1,3}):([A-Za-z0-9+/=]*):" + end.encode() + rb"\r?$")
    match = None
    for _ in range(12):
        try:
            with Path(log).open("rb") as stream:
                stream.seek(max(0, Path(log).stat().st_size - 131072))
                matches = list(pattern.finditer(stream.read()))
            if matches:
                match = matches[-1]
                break
        except OSError:
            pass
        time.sleep(0.1)
    if not match:
        return 3, {"probe": tag, "state": "unmeasured", "reason": "transport saw the terminal marker but the evidence log lacks a complete frame"}
    try:
        value = base64.b64decode(match.group(2), validate=True).decode("utf-8", "replace")
    except binascii.Error:
        return 3, {"probe": tag, "state": "unmeasured", "reason": "invalid guest payload"}
    guest_exit = int(match.group(1))
    state = "command-error" if guest_exit else ("measured" if value.strip() else "empty")
    report = {"probe": tag, "state": state, "guest_exit": guest_exit}
    if value.strip():
        report["output"] = value[:1000]
    return (0 if state == "measured" else 1), report


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("sock", type=Path)
    ap.add_argument("log", type=Path)
    ap.add_argument("tag")
    ap.add_argument("command")
    ap.add_argument("--timeout", type=int, default=12)
    ap.add_argument("--expect")
    args = ap.parse_args()
    status, report = probe(args.sock, args.log, args.tag, args.command, args.timeout)
    if args.expect is not None and (status != 0 or report.get("output") != args.expect):
        report.update(state="unmeasured", reason="known-answer control did not match")
        status = 3
    print(json.dumps(report, ensure_ascii=True))
    return status


if __name__ == "__main__":
    sys.exit(main())

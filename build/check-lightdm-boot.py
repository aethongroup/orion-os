#!/usr/bin/env python3
"""Prove the rebuilt ISO's display manager, user session and visible desktop in QEMU."""
import os
from pathlib import Path
import re
import subprocess
import sys
import time

HERE = Path(__file__).resolve().parent
iso, out = Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve()
out.mkdir(parents=True, exist_ok=True)
log = out / "boot-serial.log"
sock, mon = Path("/tmp/orion-display-serial.sock"), Path("/tmp/orion-display-qmon.sock")
for path in (sock, mon):
    path.unlink(missing_ok=True)
status = subprocess.run([sys.executable, str(HERE / "kvm-ready.py")], check=False).returncode
flags = ["-accel", "kvm", "-cpu", "host"] if status == 0 else ["-accel", "tcg"]


def claim(code, output):
    (out / "verdict.txt").write_text(output + "\n")
    print(output)
    return code


def capture(name):
    from PIL import Image
    ppm = out / (name + ".ppm")
    r = subprocess.run([sys.executable, str(HERE / "qmon-shot.py"), str(mon), str(ppm)],
                       capture_output=True, timeout=12, check=False)
    if r.returncode or not ppm.exists():
        return False
    try:
        with Image.open(ppm) as img:
            img.convert("RGB").save(out / (name + ".png"))
        return True
    finally:
        ppm.unlink(missing_ok=True)


def read_guest(command, end):
    r = subprocess.run([sys.executable, str(HERE / "serial-run.py"), str(sock), str(log),
                        "--send", command, "--wait", end, "--timeout", "60", "--connect-timeout", "4"],
                       capture_output=True, timeout=72, check=False)
    if r.returncode:
        return ""
    data = log.read_text(errors="replace").replace("\r", "\n")
    start = end.replace("_END", "_BEGIN")
    m = re.search(r"(?s)(?:^|\n)" + start + r"\n(.*?)\n" + end + r"(?:\n|$)", data)
    return m.group(1) if m else ""


def no_escape(text):
    return re.sub(r"\x1b\[[0-?]*[ -/]*[@-~]", "", text)


with (out / "qemu.log").open("wb") as host:
    proc = subprocess.Popen(["qemu-system-x86_64", *flags, "-m", "3072", "-smp", "2", "-machine", "q35",
        "-cdrom", str(iso), "-boot", "d", "-vga", "std", "-display", "none", "-nic", "none",
        "-monitor", f"unix:{mon},server,nowait", "-chardev", f"socket,id=ser,path={sock},server=on,wait=off,logfile={log}",
        "-serial", "chardev:ser", "-no-reboot"], stdout=host, stderr=host)
    try:
        now = time.monotonic()
        first = now + 25
        ready = prompt = False
        capture_no = 0
        while time.monotonic() < now + 900 and proc.poll() is None:
            data = log.read_bytes() if log.exists() else b""
            ready = b"ORION_DESKTOP_READY" in data
            prompt = b"orion@orion:" in data
            if ready and prompt:
                break
            if mon.exists() and time.monotonic() > first:
                capture_no += 1
                capture(f"boot-{capture_no:02d}")
                first = time.monotonic() + 15
            time.sleep(2)
        if mon.exists():
            frame = capture("desktop" if ready else "last-screen")
        else:
            frame = False
        if not prompt:
            sys.exit(claim(3, "UNMEASURED: no live serial shell; see QEMU exit and trace"))
        counts = read_guest(
            "K=ORION_DISPLAY_CONTROL; printf '\\n%s_BEGIN\\n' \"$K\"; "
            "printf 'user=%s\\n' \"$(id -un)\"; printf 'graphical=%s\\n' \"$(systemctl is-active graphical.target)\"; "
            "printf 'manager=%s\\n' \"$(systemctl is-active lightdm.service)\"; "
            "printf 'shell_pids=%s\\n' \"$(pgrep -U orion -f '[o]rion-shell[.]py' | paste -sd ,)\"; "
            "printf 'visible_windows=%s\\n' \"$(DISPLAY=:0 xdotool search --onlyvisible --class orion-shell 2>/dev/null | paste -sd ,)\"; "
            "printf 'greeter_pids=%s\\n' \"$(pgrep -f '[l]ightdm-gtk-greeter' | paste -sd ,)\"; "
            "printf '%s_END\\n' \"$K\"", "ORION_DISPLAY_CONTROL_END")
        journal = read_guest(
            "K=ORION_DISPLAY_JOURNAL; printf '\\n%s_BEGIN\\n' \"$K\"; "
            "printf '%s\\n' live | sudo -S journalctl -b --no-pager -o short-monotonic -n 35 -u lightdm.service -u orion-display-fallback.service; "
            "printf '%s\\n' live | sudo -S journalctl -b --no-pager -o short-monotonic -n 10 -t orion-session; "
            "printf '%s_END\\n' \"$K\"", "ORION_DISPLAY_JOURNAL_END")
        counts, journal = no_escape(counts), no_escape(journal)
        (out / "guest-status.txt").write_text(counts)
        (out / "guest-journal.txt").write_text(journal)
        if not counts or not journal:
            sys.exit(claim(3, "UNMEASURED: a complete guest status or journal reply did not arrive"))
        values = dict(line.split("=", 1) for line in counts.splitlines() if "=" in line)
        matched = (values.get("user") == "orion" and values.get("graphical") == "active" and
                   values.get("manager") == "active" and values.get("shell_pids") and values.get("visible_windows") and
                   values.get("greeter_pids") == "")
        unit_started = bool(re.search(r"Started [^\n]*Light Display Manager", journal))
        if not (ready and frame and matched and unit_started and "ORION_SESSION_START manager=lightdm user=orion" in journal):
            broken = values.get("manager") == "failed" or "ORION_SESSION_ERROR" in journal
            label = "FAIL: the guest reported a display/session failure" if broken else "UNMEASURED: desktop proof is incomplete"
            sys.exit(claim(1 if broken else 3, label + "; see guest-status.txt, guest-journal.txt and frames"))
        sys.exit(claim(0, "PASS: graphical.target active, LightDM active, visible ORION window and session owned by orion"))
    finally:
        if proc.poll() is None:
            proc.terminate()
        try:
            proc.wait(timeout=7)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()

#!/usr/bin/env python3
"""Prove the rebuilt ISO's display manager, user session and visible desktop in QEMU."""
import importlib.util
import os
from pathlib import Path
import re
import subprocess
import sys
import time

HERE = Path(__file__).resolve().parent
iso, out = Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve()
out.mkdir(parents=True, exist_ok=True)
# .txt, so the proof artifact keeps the serial transcript as well as the extracts.
log = out / "boot-serial.txt"
sock, mon = Path("/tmp/orion-display-serial.sock"), Path("/tmp/orion-display-qmon.sock")
for path in (sock, mon):
    path.unlink(missing_ok=True)

# Which accelerator this runner can really use. kvm-ready.py opens /dev/kvm, asks the
# API version, and creates a VM and a vCPU; a node that exists but refuses a vCPU falls
# back to TCG. The chosen path is written to accel.txt and named in the verdict.
kvm = subprocess.run([sys.executable, str(HERE / "kvm-ready.py")], capture_output=True, text=True)
accel = "kvm" if kvm.returncode == 0 else "tcg"
flags = ["-accel", "kvm", "-cpu", "host"] if accel == "kvm" else ["-accel", "tcg"]
(out / "accel.txt").write_text(f"accel={accel}\n{kvm.stdout}{kvm.stderr}")

# Wall-clock budget before the desktop is called absent, and how long one guest reply
# may take. KVM reaches the desktop well inside 900 s. On 18 Dec TCG had LightDM up and
# X showing the session dialog about 100 s in (frame boot-06-0100s), so boot is not the
# slow part; a real desktop start under emulation still has no measured wall time, and
# the 64 GB TCG first boot produced no desktop in 2700 s on the old path. 2700 s leaves
# room for the slow path without hanging the step, and timings.txt records the wall
# time each milestone actually took so the next window is sized from a real number.
budget = 900 if accel == "kvm" else 2700
reply_timeout = 60 if accel == "kvm" else 180
frame_gap = 15 if accel == "kvm" else 30
print(f"accelerator: {accel}; desktop wait budget {budget}s")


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


def lit_pixels(name):
    """Sampled non-black pixels in a saved frame: 0 means the frame carries nothing."""
    from PIL import Image
    path = out / (name + ".png")
    if not path.exists():
        return 0
    with Image.open(path) as img:
        rgb = img.convert("RGB")
        width, height = rgb.size
        return sum(1 for y in range(0, height, 4) for x in range(0, width, 4)
                   if rgb.getpixel((x, y)) != (0, 0, 0))


spec = importlib.util.spec_from_file_location("measure", HERE / "serial-measure.py")
measure = importlib.util.module_from_spec(spec)
spec.loader.exec_module(measure)


def ask(tag, command, need=(), twice=True):
    """Read one guest command through the framed transport and return its output.

    serial-measure.py wraps the reply in a nonce frame and base64, so a serial byte that
    arrives duplicated or changed invalidates the frame instead of quietly editing a
    fact. That is not hypothetical here: on 18 Dec the plain transport handed back
    "user=oriion" and the check called a finished desktop incomplete. A reply is used
    only when its frame is intact, the same command is asked twice, and both copies
    agree; a reply that lacks one of `need` is asked again rather than believed.

    twice=False is for the journal, which is append-only: two reads of it legitimately
    differ, so the intact frame and the required lines are what is checked there.
    """
    previous = None
    for attempt in range(1, 5):
        status, report = measure.probe(sock, log, tag, command, reply_timeout)
        output = report.get("output", "")
        if status != 0 or not output.strip():
            print(f"guest probe {tag} attempt {attempt}: {report.get('state')} "
                  f"{report.get('reason', '')}".rstrip())
            previous = None
            continue
        if need and not all(re.search(pattern, output) for pattern in need):
            print(f"guest probe {tag} attempt {attempt}: reply lacks one of {list(need)}; asking again")
            previous = output
            continue
        if not twice or previous == output:
            return output
        previous = output
    return previous or ""


def no_escape(text):
    return re.sub(r"\x1b\[[0-?]*[ -/]*[@-~]", "", text)


with (out / "qemu.log").open("wb") as host:
    proc = subprocess.Popen(["qemu-system-x86_64", *flags, "-m", "3072", "-smp", "2", "-machine", "q35",
        "-cdrom", str(iso), "-boot", "d", "-vga", "std", "-display", "none", "-nic", "none",
        "-monitor", f"unix:{mon},server,nowait", "-chardev", f"socket,id=ser,path={sock},server=on,wait=off,logfile={log}",
        "-serial", "chardev:ser", "-no-reboot"], stdout=host, stderr=host)
    try:
        started = time.monotonic()
        first = started + 25
        ready = prompt = False
        capture_no = 0
        ready_at = prompt_at = None
        while time.monotonic() < started + budget and proc.poll() is None:
            data = log.read_bytes() if log.exists() else b""
            if not ready and b"ORION_DESKTOP_READY" in data:
                ready, ready_at = True, int(time.monotonic() - started)
            if not prompt and b"orion@orion:" in data:
                prompt, prompt_at = True, int(time.monotonic() - started)
            if ready and prompt:
                break
            if mon.exists() and time.monotonic() > first:
                capture_no += 1
                # The elapsed seconds in the name are what make a frame placeable in
                # time: the kernel text console blanks after 600 s, so late frames of a
                # text VT are black by design, not because the guest stopped.
                capture(f"boot-{capture_no:02d}-{int(time.monotonic() - started):04d}s")
                first = time.monotonic() + frame_gap
            time.sleep(2)
        name = "desktop" if ready else "last-screen"
        frame = capture(name)
        frame_pixels = lit_pixels(name) if frame else 0
        wall = int(time.monotonic() - started)
        timings = [f"accel={accel}", f"budget_s={budget}", f"wall_s={wall}",
                   f"serial_prompt_s={'' if prompt_at is None else prompt_at}",
                   f"desktop_ready_s={'' if ready_at is None else ready_at}",
                   f"final_frame={name}", f"final_frame_lit_pixels={frame_pixels}",
                   f"frames={capture_no}"]
        (out / "timings.txt").write_text("\n".join(timings) + "\n")
        if not prompt:
            sys.exit(claim(3, f"UNMEASURED ({accel}, {wall}s wall): no live serial shell; "
                              "see boot-serial.txt, qemu.log and the frames"))
        # A known answer first: if the channel itself does not carry text faithfully,
        # nothing the guest says afterwards is a fact about the desktop.
        control = ask("control", "printf '%s' orion-serial-known-answer")
        control_ok = control.strip() == "orion-serial-known-answer"
        (out / "serial-control.txt").write_text(control)
        if not control_ok:
            sys.exit(claim(3, f"UNMEASURED ({accel}, {wall}s wall): the serial transport changed a "
                              f"known answer ({control.strip()!r}), so no guest reply is trustworthy"))
        counts = ask(
            "status",
            "printf 'user=%s\\n' \"$(id -un)\"; printf 'graphical=%s\\n' \"$(systemctl is-active graphical.target)\"; "
            "printf 'manager=%s\\n' \"$(systemctl is-active lightdm.service)\"; "
            "printf 'shell_pids=%s\\n' \"$(pgrep -U orion -f '[o]rion-shell[.]py' | paste -sd ,)\"; "
            "printf 'visible_windows=%s\\n' \"$(DISPLAY=:0 xdotool search --onlyvisible --class orion-shell 2>/dev/null | paste -sd ,)\"; "
            "printf 'greeter_pids=%s\\n' \"$(pgrep -f '[l]ightdm-gtk-greeter' | paste -sd ,)\"; "
            "printf 'xorg_pids=%s\\n' \"$(pgrep -x Xorg | paste -sd ,)\"; "
            "printf 'xorg_user=%s\\n' \"$(ps -o user= -C Xorg | tr -d ' ' | paste -sd ,)\"; "
            "printf 'failed_units=%s\\n' \"$(systemctl --failed --no-legend | tr '\\n' ';')\"",
            need=(r"^user=", r"^graphical=", r"^manager="))
        # The whole boot, filtered to the lines that decide this: who started the display
        # manager, what the session did, whether X came up, and what failed.
        journal = ask(
            "journal",
            "printf '%s\\n' live | sudo -S journalctl -b --no-pager -o short-monotonic "
            "| grep -E 'lightdm|orion-session|orion-display-fallback|Xorg|xinit|logind|graphical|orion-shell' | tail -80",
            need=(r"lightdm",), twice=False)
        counts, journal = no_escape(counts), no_escape(journal)
        timings.append(f"serial_control={'ok' if control_ok else 'corrupt'}")
        (out / "timings.txt").write_text("\n".join(timings) + "\n")
        (out / "guest-status.txt").write_text(counts)
        (out / "guest-journal.txt").write_text(journal)
        if not counts or not journal:
            missing = " and ".join(n for n, v in (("status", counts), ("journal", journal)) if not v)
            sys.exit(claim(3, f"UNMEASURED ({accel}, {wall}s wall): no intact framed reply for "
                              f"{missing} in {reply_timeout}s per attempt, 4 attempts; "
                              "see boot-serial.txt"))
        values = dict(line.split("=", 1) for line in counts.splitlines() if "=" in line)
        matched = (values.get("user") == "orion" and values.get("graphical") == "active" and
                   values.get("manager") == "active" and values.get("shell_pids") and values.get("visible_windows") and
                   values.get("greeter_pids") == "")
        unit_started = bool(re.search(r"Started [^\n]*Light Display Manager", journal))
        session_line = "ORION_SESSION_START manager=lightdm user=orion" in journal
        if not (ready and frame_pixels and matched and unit_started and session_line):
            broken = values.get("manager") == "failed" or "ORION_SESSION_ERROR" in journal
            label = "FAIL: the guest reported a display/session failure" if broken else "UNMEASURED: desktop proof is incomplete"
            # The raw reply goes in the verdict beside the parsed values: a field that
            # looks wrong should be readable as a transport artefact without anyone
            # opening a second file to find out.
            raw = " | ".join(line for line in counts.splitlines() if line.strip())[:600]
            (out / "guest-status-raw.txt").write_text(counts)
            sys.exit(claim(1 if broken else 3,
                           f"{label} ({accel}, {wall}s wall, desktop ready={ready_at or 'never'}, "
                           f"final frame lit pixels={frame_pixels}, unit_started={unit_started}, "
                           f"session_line={session_line}); raw reply: {raw}"))
        sys.exit(claim(0, f"PASS ({accel}): graphical.target active, LightDM active, visible ORION window "
                          f"owned by orion, desktop at {ready_at}s wall ({wall}s total), "
                          f"final frame {frame_pixels} lit samples"))
    finally:
        if proc.poll() is None:
            proc.terminate()
        try:
            proc.wait(timeout=7)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()

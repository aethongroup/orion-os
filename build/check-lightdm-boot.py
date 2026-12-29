#!/usr/bin/env python3
"""Prove the rebuilt ISO's display manager, user session and visible desktop in QEMU."""
import os
from pathlib import Path
import re
import subprocess
import sys
import time

HERE = Path(__file__).resolve().parent
PHASE_HELPER = HERE.parent / "tools" / "ci" / "phase.sh"
STARTED = time.monotonic()


def phase(name):
    """Say what this step is doing, where a person can read it while the step runs.

    The run's log is not retrievable until the job ends, so a line printed here is
    invisible for the window that matters. tools/ci/phase.sh writes the phase to
    ORION_STAGE_FILE for the silence watchdog and pushes the heartbeat; this only says
    which phase is running. Best effort by construction: it never fails the proof.
    """
    print(f"desktop proof: {name} ({int(time.monotonic() - STARTED)}s)", flush=True)
    if PHASE_HELPER.exists():
        subprocess.run(["bash", "-c", f'source "{PHASE_HELPER}"; orion_phase_start; orion_phase "$1"',
                        "phase", name], check=False, timeout=60)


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

# Wall-clock budget before the desktop is called absent, and how long the guest gets to
# answer. KVM reaches the desktop well inside 900 s. TCG had LightDM up and the desktop
# drawn 269 s in on 18 Dec, and the 64 GB TCG first boot produced no desktop in 2700 s
# on the old path, so the slow path gets 2700 s. timings.txt records what each run
# actually took.
budget = 900 if accel == "kvm" else 2700
answer_wait = 30 if accel == "kvm" else 90
frame_gap = 15 if accel == "kvm" else 30
print(f"accelerator: {accel}; desktop wait budget {budget}s")

# The guest's serial output duplicates a character now and then: the run at d2339bf came
# back with "user=oriion", "Startingg lightdm.service", "logindd", "pidd=1300", and four
# of four frame markers carrying one repeated character. A single read therefore cannot
# be trusted, and a marker the transport may corrupt cannot be waited for. So the guest
# prints the same block three times, the harness reads the whole transcript back, and a
# fact is used only when at least two of the three copies agree on it. The criteria stay
# exact - user must be orion - but one duplicated byte can no longer decide them.
KEYS = ("known", "user", "graphical", "manager", "shell_pids", "visible_windows", "greeter_pids",
        "xorg_pids", "xorg_user", "lightdm_starts", "session_starts", "failed_units")
REQUIRED = {"known": "orion-serial-known-answer", "user": "orion", "graphical": "active", "manager": "active",
            "greeter_pids": "", "lightdm_starts": None, "session_starts": None}
NEED_ANY = ("shell_pids", "visible_windows")


def claim(code, output):
    (out / "verdict.txt").write_text(output + "\n")
    print(output)
    # THREE PLACES, BECAUSE THE FIRST TWO CANNOT BE READ WITHOUT A TOKEN. The verdict.txt lives in an artifact and
    # the log lives behind the run's API, and both answer 401 to anyone without one - measured 2026-12-28, when this
    # lane could read neither and could only say "the proof did not pass". The step summary is part of the run page
    # and needs nothing, so the sentence goes there as well, in the proof's own words.
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        try:
            with open(summary, "a", encoding="utf-8") as fh:
                fh.write("### desktop proof\n\n```\n%s\n```\n" % output)
        except OSError:
            pass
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


BODY = ("printf 'known=%s\\n' orion-serial-known-answer; "
        "printf 'user=%s\\n' \"$(id -un)\"; "
        "printf 'graphical=%s\\n' \"$(systemctl is-active graphical.target)\"; "
        "printf 'manager=%s\\n' \"$(systemctl is-active lightdm.service)\"; "
        "printf 'shell_pids=%s\\n' \"$(pgrep -U orion -f '[o]rion-shell[.]py' | paste -sd ,)\"; "
        "printf 'visible_windows=%s\\n' \"$(DISPLAY=:0 xdotool search --onlyvisible --class orion-shell 2>/dev/null | paste -sd ,)\"; "
        "printf 'greeter_pids=%s\\n' \"$(pgrep -f '[l]ightdm-gtk-greeter' | paste -sd ,)\"; "
        "printf 'xorg_pids=%s\\n' \"$(pgrep -x Xorg | paste -sd ,)\"; "
        "printf 'xorg_user=%s\\n' \"$(ps -o user= -C Xorg | tr -d ' ' | paste -sd ,)\"; "
        "printf 'lightdm_starts=%s\\n' \"$(printf '%s\\n' live | sudo -S journalctl -b -o cat -u lightdm.service 2>/dev/null | grep -c 'Started lightdm.service')\"; "
        "printf 'session_starts=%s\\n' \"$(printf '%s\\n' live | sudo -S journalctl -b -o cat -t orion-session 2>/dev/null | grep -c 'ORION_SESSION_START manager=lightdm user=orion')\"; "
        "printf 'failed_units=%s\\n' \"$(systemctl --failed --no-legend | tr '\\n' ';')\"; "
        "printf '%s\\n' '--- journal ---'; "
        "printf '%s\\n' live | sudo -S journalctl -b --no-pager -o short-monotonic "
        "| grep -E 'lightdm|orion-session|orion-display-fallback|Xorg|xinit|logind|graphical|orion-shell' | tail -40")


def tally(raw):
    """Group key=value lines and keep a value only when two copies agree on it."""
    copies = {}
    for line in raw.splitlines():
        m = re.match(r"^(" + "|".join(KEYS) + r")=(.*)$", line)
        if m:
            copies.setdefault(m.group(1), []).append(m.group(2).strip())
    values = {}
    for key, seen in copies.items():
        for value in set(seen):
            if seen.count(value) >= 2:
                values[key] = value
    return values, copies


def ask(tag):
    """Send the status block three times and read the transcript back.

    Returns (values, copies, raw). `values` holds a key only when two of the three
    copies agree on it; `raw` is the whole region that arrived, kept in the artifact so
    a reader can see a duplicated byte for what it is.
    """
    offset = log.stat().st_size if log.exists() else 0
    command = f"for i in 1 2 3; do {BODY}; printf -- '--copy--\\n'; done"
    for attempt in (1, 2):
        r = subprocess.run([sys.executable, str(HERE / "serial-run.py"), str(sock), str(log),
                            "--send", command, "--connect-timeout", "4"],
                           capture_output=True, text=True, timeout=120, check=False)
        if r.returncode:
            print(f"guest send {tag} attempt {attempt} failed: {(r.stderr or '').strip()[-200:]}")
        time.sleep(answer_wait)
        with log.open("rb") as stream:
            stream.seek(offset)
            raw = stream.read().decode("utf-8", "replace").replace("\r", "\n")
        copies = {}
        values, copies = tally(raw)
        unresolved = [k for k in KEYS if k not in values]
        if not unresolved:
            return values, copies, raw
        print(f"guest read {tag} attempt {attempt}: unresolved after three copies: {unresolved}")
    return values, copies, raw


def no_escape(text):
    return re.sub(r"\x1b\[[0-?]*[ -/]*[@-~]", "", text)


def main():
    with (out / "qemu.log").open("wb") as host:
        phase(f"starting QEMU under {accel}, budget {budget}s")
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
                    phase(f"booting: frame {capture_no} at {int(time.monotonic() - started)}s, "
                          f"desktop ready={ready}")
                    first = time.monotonic() + frame_gap
                time.sleep(2)
            phase("boot finished; taking the final frame")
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
            phase("asking the guest for its status, three copies")
            values, copies, raw = ask("status")
            raw = no_escape(raw)
            (out / "guest-status-raw.txt").write_text(raw)
            (out / "guest-status.txt").write_text("\n".join(f"{k}={v}" for k, v in sorted(values.items())) + "\n")
            (out / "guest-status-copies.txt").write_text(
                "\n".join(f"{k}={seen}" for k, seen in sorted(copies.items())) + "\n")
            timings.append(f"read_agreement={len(values)}/{len(KEYS)}")
            (out / "timings.txt").write_text("\n".join(timings) + "\n")
            phase("guest answered; deciding the verdict")
            missing = [k for k in REQUIRED if k not in values]
            if missing:
                sys.exit(claim(3, f"UNMEASURED ({accel}, {wall}s wall): the guest did not give "
                                  f"agreeing copies of {missing}; raw reply: "
                                  + " | ".join(raw.splitlines()[:12])))
            bad = [k for k, want in REQUIRED.items() if want is not None and values.get(k) != want]
            zero = [k for k in ("lightdm_starts", "session_starts") if values.get(k, "0").strip() in ("", "0")]
            no_shell = [k for k in NEED_ANY if not values.get(k)]
            matched = not bad and not zero and not no_shell
            if not (ready and frame_pixels and matched):
                broken = values.get("manager") == "failed" or "ORION_SESSION_ERROR" in raw
                label = "FAIL: the guest reported a display/session failure" if broken else "UNMEASURED: desktop proof is incomplete"
                sys.exit(claim(1 if broken else 3,
                               f"{label} ({accel}, {wall}s wall, desktop ready={ready_at or 'never'}, "
                               f"final frame lit pixels={frame_pixels}, wrong={bad}, zero={zero}, "
                               f"no shell={no_shell}); raw reply: "
                               + " | ".join(f"{k}={values.get(k)}" for k in KEYS)))
            sys.exit(claim(0, f"PASS ({accel}): graphical.target active, LightDM active, visible ORION window "
                              f"owned by orion, no greeter, lightdm_starts={values['lightdm_starts']}, "
                              f"session_starts={values['session_starts']}, desktop at {ready_at}s wall "
                              f"({wall}s total), final frame {frame_pixels} lit samples"))
        finally:
            if proc.poll() is None:
                proc.terminate()
            try:
                proc.wait(timeout=7)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()


if __name__ == "__main__":
    sys.exit(main())

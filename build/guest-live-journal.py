#!/usr/bin/env python3
"""Read the live guest journal without requiring a graphical session."""
from pathlib import Path
import os
import subprocess
import sys
import time

HERE = Path(__file__).resolve().parent
iso, out = Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve()
out.mkdir(parents=True, exist_ok=True)
log = out / "live-serial.log"
sock = Path("/tmp/orion-live-journal.sock")
if sock.exists():
    sock.unlink()
flags = ["-enable-kvm", "-cpu", "host"] if os.access("/dev/kvm", os.R_OK | os.W_OK) else ["-accel", "tcg"]
with (out / "live-qemu.log").open("wb") as host:
    proc = subprocess.Popen([
        "qemu-system-x86_64", *flags, "-m", "3072", "-smp", "2", "-machine", "q35",
        "-cdrom", str(iso), "-boot", "d", "-vga", "std", "-display", "none", "-nic", "none",
        "-chardev", f"socket,id=ser,path={sock},server=on,wait=off,logfile={log}", "-serial", "chardev:ser",
        "-no-reboot",
    ], stdout=host, stderr=host)
    try:
        until = time.monotonic() + 900
        while time.monotonic() < until and proc.poll() is None:
            if log.exists() and b"orion@orion:" in log.read_bytes():
                break
            time.sleep(2)
        else:
            if proc.poll() is not None:
                sys.exit(f"UNMEASURED: the host-emulator process exited ({proc.returncode}) before a live serial shell; see live-qemu.log")
            sys.exit("UNMEASURED: the live serial shell did not appear within 900 seconds")
        # This is the public, default credential of the synthetic live VM; do
        # not keep the echoed command or broad guest logs in the artifact.
        line = (
            "export SYSTEMD_COLORS=0 SYSTEMD_PAGER=cat; J=GUEST_GUI; printf '\\n%s_BEGIN\\n' \"$J\"; "
            "systemctl show --no-pager -p ActiveState -p SubState -p Result getty@tty1.service graphical.target display-manager.service; "
            "printf '%s\\n' live | sudo -S journalctl --no-pager -b -o short-monotonic -n 110 "
            "-u getty@tty1.service -u display-manager.service -u systemd-user-sessions.service -u plymouth-quit.service; "
            "printf '%s\\n' live | sudo -S journalctl --no-pager -b -o short-monotonic -n 90 "
            "-g 'Xorg|xinit|startx|orion-shell|Openbox|openbox|graphical.target|display-manager|tty1|[Cc]ompositor'; "
            "for f in \"$HOME/.local/share/xorg/Xorg.0.log\" /var/log/Xorg.0.log /var/log/orion-shell.log; do "
            "if test -r \"$f\"; then printf '\\nDIAGNOSTIC_FILE %s\\n' \"$f\"; tail -55 \"$f\"; fi; done; "
            "printf '\\n%s_END\\n' \"$J\"")
        complete = subprocess.run([
            sys.executable, str(HERE / "serial-run.py"), str(sock), str(log), "--send", line,
            "--wait", "GUEST_GUI_END", "--timeout", "90", "--connect-timeout", "4",
        ], capture_output=True)
        data = log.read_bytes().replace(b"\r\n", b"\n")
        if complete.returncode or b"\nGUEST_GUI_BEGIN\n" not in data or b"\nGUEST_GUI_END\n" not in data:
            sys.exit("UNMEASURED: the live serial console did not return a complete diagnostic journal excerpt")
        raw = data.split(b"\nGUEST_GUI_BEGIN\n", 1)[1].split(b"\nGUEST_GUI_END\n", 1)[0]
        (out / "live-journal.txt").write_bytes(raw)
        print("Saved the live guest's graphical startup journal excerpt")
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()

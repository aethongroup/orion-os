#!/usr/bin/env python3
"""Exercise orion-android and orion-androidd against a fake runtime, and require them to fail
when the thing they claim is broken.

The Android runtime itself cannot run on the machine that builds this repository, so the
runtime is replaced here by a stub that answers like waydroid and can be made to answer like
a broken one. What that measures is this repository's own code: that an APK is refused when
it is not an APK, that an install writes a tile the launcher can actually exec, that a launch
reports success only when an Android window is really on screen, and that every one of those
claims has a failure path a person would see.

What it does not measure: Android, binder, the kernel, or waydroid. Those are measured inside
the image, by build/android-proof.sh, and this file says so in its own output.

    build/check-android-cli.py            # run it
    exit 0 all checks passed, 1 a check failed, 3 could not run (no python3, no stub could start)
"""
import atexit
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
CLI = ROOT / "live/includes.chroot/usr/local/bin/orion-android"
HELPER = ROOT / "live/includes.chroot/usr/local/bin/orion-androidd"
APK = ROOT / "android-sample" / "ORION-Sample.apk"
ADAPTIVE = ROOT / "android-sample" / "ORBIT-AdaptiveIcon.apk"
INSTALLER = ROOT / "live/includes.chroot/usr/local/bin/orion-android-installer"
APKLIB = ROOT / "live/includes.chroot/usr/lib/orion/android"

WAYDROID_STUB = r"""#!/bin/bash
# a stand-in for waydroid: same verbs, same words in its status output, state on disk
S="$STUB_STATE"
mkdir -p "$S"
case "$1 $2" in
  "status "|"status")
    # tabs, because that is what waydroid prints and a space-only check passed here while the
    # machine answered "Session:\tRUNNING" and was read as stopped (run 50651127090)
    if [ -f "$S/session" ]; then printf 'Session:\tRUNNING\nContainer:\tRUNNING\n'; else
      printf 'Session:\tSTOPPED\nContainer:\tSTOPPED\n'; fi ;;
  "container start") touch "$S/container"; exit 0 ;;
  "container stop") rm -f "$S/container"; exit 0 ;;
  "session start") touch "$S/session"; exit 0 ;;
  "session stop") rm -f "$S/session" "$S/win.pid"; exit 0 ;;
  "init -f"|"init ")
    # what waydroid init does when the images are already on the disc: write the config and the
    # rootfs directory, and reach for nothing over the network
    D="${ORION_ANDROID_DATA:-/var/lib/waydroid}"
    mkdir -p "$D/images" "$D/rootfs"
    printf '[waydroid]\nimages_path = %s/images\n' "$D" > "$D/waydroid.cfg"
    echo "init: config written at $D/waydroid.cfg"; exit 0 ;;
  "app list") touch "$S/apps"; cat "$S/apps"; exit 0 ;;
  "app install")
    [ -f "$3" ] || { echo "no such file: $3" >&2; exit 1; }
    python3 -c "import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); sys.exit(0 if 'classes.dex' in z.namelist() else 1)" "$3" \
      || { echo "not an android package" >&2; exit 1; }
    # the package the APK declares, read the same way a real runtime would report it
    P="$(python3 -c "import sys,os;sys.path.insert(0,os.environ['ORION_ANDROID_LIB']);import apk;print(apk.read(sys.argv[1]).get('package') or 'unknown.pkg')" "$3" 2>/dev/null)"
    [ -n "$P" ] || P=unknown.pkg
    [ "${STUB_APP_DROP:-}" = "1" ] && exit 0
    grep -qx "$P" "$S/apps" 2>/dev/null || echo "$P" >> "$S/apps"
    exit 0 ;;
  "app launch")
    grep -qx "$3" "$S/apps" 2>/dev/null || { echo "unknown package $3" >&2; exit 1; }
    exit 0 ;;
  "shell dumpsys")
    # Android's own answer to "what is in front": the focus line a launch is judged by. STUB_FOCUS is
    # how a case makes it name a package that is not the one that was launched.
    case "$3" in
      window) printf '  mCurrentFocus=Window{1 u0 %s/.MainActivity}\n  mFocusedApp=AppWindowToken{%s}\n' "${STUB_FOCUS:-dev.orion.sample}" "${STUB_FOCUS:-dev.orion.sample}" ;;
      activity) printf '  mResumedActivity: ActivityRecord{1 u0 %s/.MainActivity}\n' "${STUB_FOCUS:-dev.orion.sample}" ;;
      *) exit 0 ;;
    esac ;;
  "show-full-ui "|"show-full-ui")
    # the real client holds the Android screen until it is closed
    while :; do sleep 5; done ;;
  *) echo "waydroid stub: unhandled $*" >&2; exit 2 ;;
esac
"""

WESTON_STUB = r"""#!/usr/bin/env python3
# a stand-in for the compositor. It answers the way weston 10 does where this program has been
# wrong before, and it holds a real unix socket, because a socket file with nothing behind it is
# exactly what a compositor that died leaves behind (run 50637550687 read one as "ok"):
#   --backend=x11      -> Error: unknown backend "x11"           (50598052132)
#   --shell=kiosk      -> Failed to load module ... weston/kiosk (50625639149)
import os, socket, sys, threading, time
args = sys.argv[1:]
# every invocation is recorded in order, so a check can prove which renderer was asked for first
try:
    with open(os.path.join(os.environ.get("STUB_STATE", "/tmp"), "weston-argv.log"), "a") as fh:
        fh.write(" ".join(args) + "\n")
except OSError:
    pass
if "--version" in args:
    print("weston 10.0.1 (stand-in)")
    sys.exit(0)
back = shell = sock = ""
for a in args:
    if a.startswith("--backend="):
        back = a.split("=", 1)[1]
    elif a.startswith("--shell="):
        shell = a.split("=", 1)[1]
    elif a.startswith("--socket="):
        sock = a.split("=", 1)[1]
if not back.endswith("-backend.so"):
    print('Error: unknown backend "%s"' % back, file=sys.stderr)
    sys.exit(1)
if shell and not shell.endswith("-shell.so"):
    print("Failed to load module: /usr/lib/x86_64-linux-gnu/weston/%s: cannot open shared object "
          "file: No such file or directory" % shell, file=sys.stderr)
    sys.exit(1)
if not sock:
    print("no --socket", file=sys.stderr)
    sys.exit(2)
path = os.path.join(os.environ.get("XDG_RUNTIME_DIR", "/tmp"), sock)
if os.path.exists(path):
    os.unlink(path)
srv = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
srv.bind(path)
srv.listen(8)
# a compositor that dies the moment it has its socket: the shape 50637550687 met on the machine
if os.environ.get("STUB_DIE_AFTER_SOCKET") == "1":
    print("LLVM ERROR: 64-bit code requested on a subtarget that doesn't support it!",
          file=sys.stderr)
    sys.exit(1)
threading.Thread(target=lambda: [srv.accept() for _ in iter(int, 1)], daemon=True).start()
# the Android window is the compositor's window, so the stub that holds the window is this
# process, and its command line still says "weston" when the check walks up the process tree
if os.environ.get("STUB_NO_WINDOW") != "1":
    # STUB_WIN_PID is how a case asks for a window that is not this program's: the pid written is the
    # one the window manager will report, and the check has to refuse it. Writing it here rather than
    # from the test keeps the two from racing - the compositor writes its pid once, when it starts.
    pid = os.environ.get("STUB_WIN_PID") or str(os.getpid())
    with open(os.path.join(os.environ.get("STUB_STATE", "/tmp"), "win.pid"), "w") as fh:
        fh.write(pid)
while True:
    time.sleep(5)
"""

XDOTOOL_STUB = r"""#!/bin/bash
# a stand-in for xdotool: records the rename it was asked for
printf '%s\n' "$*" >> "$STUB_STATE/xdotool.log"
"""

WMCTRL_STUB = r"""#!/bin/bash
# a stand-in for wmctrl -lp: one window, whose process is the one the stub runtime started
S="$STUB_STATE"
[ -f "$S/win.pid" ] || exit 0
printf '0x%08x  0 %s Android\n' 42 "$(cat "$S/win.pid")"
"""


def env_for(tmp, **extra):
    e = dict(os.environ)
    e["PATH"] = "%s:%s" % (tmp / "bin", os.environ.get("PATH", ""))
    e["STUB_STATE"] = str(tmp / "state")
    e["XDG_RUNTIME_DIR"] = str(tmp / "run")
    e["ORION_ANDROID_WAYDROID"] = "waydroid"
    e["ORION_ANDROID_COMPOSITOR"] = "weston"
    e["ORION_ANDROID_WMCTRL"] = "wmctrl"
    e["ORION_ANDROID_SUDO"] = ""
    e["ORION_ANDROID_HELPER"] = str(tmp / "bin" / "orion-androidd")
    e["ORION_ANDROID_MODPROBE"] = str(tmp / "bin" / "modprobe")
    e["ORION_ANDROID_SESSION_LOG"] = str(tmp / "session.log")
    e["ORION_ANDROID_XDOTOOL"] = "xdotool"
    e["ORION_ANDROID_LIB"] = str(APKLIB)
    # A stand-in runtime never writes the root half's stage file, so the client is in the case it
    # bounds by "no stage file at all" - 120s in the shipped defaults, which is the old bound this
    # box already could not always meet. Five seconds here keeps the gate about the CLI's answers
    # instead of about how long this box takes, and it is the no-file bound rather than the stall:
    # the stall is what a root half that DOES report is judged by.
    e["ORION_ANDROID_SESSION_NO_STAGE"] = "5"
    # The same reasoning for the other waits: this gate measures what the CLI says, not how long this
    # box takes to say it. Each case that tests a bound overrides these when the number is the point.
    e.setdefault("ORION_ANDROID_SESSION_WAIT", "5")
    e.setdefault("ORION_ANDROID_WINDOW_WAIT", "5")
    e.setdefault("ORION_ANDROID_COMPOSITOR_WAIT", "5")
    e.setdefault("ORION_ANDROID_BOOT_WAIT", "12")
    e.setdefault("ORION_ANDROID_INSTALL_LIST_WAIT", "10")
    e.setdefault("ORION_ANDROID_INSTALL_WAIT", "5")
    e["PYTHONDONTWRITEBYTECODE"] = "1"
    e["ORION_ANDROID_CLI"] = str(CLI)
    e["ORION_ANDROID_LOG"] = str(tmp / "cli.log")
    e["ORION_ANDROID_MODULES"] = str(tmp / "modules")
    e["ORION_ANDROID_BINDER_DEV"] = str(tmp / "binder")
    e["ORION_ANDROID_IMAGES"] = str(tmp / "images")
    e["ORION_ANDROID_DATA"] = str(tmp / "data")
    e["ORION_ANDROID_APPS_D"] = str(tmp / "apps.d")
    e["ORION_ANDROID_BINDIR"] = str(tmp / "bin")
    e["ORION_ANDROID_WINDOW_WAIT"] = "6"
    e["ORION_ANDROID_SESSION_WAIT"] = "6"
    # The attach waits for Android's own boot_completed=1 with a ceiling that is generous in the
    # image (480s). Here the stub boots or does not, so the ceiling is short and a case that needs
    # a longer one asks for it.
    e["ORION_ANDROID_BOOT_WAIT"] = "12"
    e["DISPLAY"] = ":0"
    e.update(extra)
    return e


# THE ROOT HALF IS STUBBED FOR THE TWO INSTALL VERBS AND DELEGATED FOR EVERYTHING ELSE. The install path
# is what this check exists to measure, and it used to depend on the real orion-androidd being able to
# copy into a container that does not exist here: when that failed, case 5 recorded a failure and the
# next case crashed reading a tile that was never written, so the check read as coverage while telling
# nobody what it could not measure. Measured 2026-12-23.
HELPER_STUB = r"""#!/bin/bash
verb="$2"
case "$verb" in
  installcopy)
    src="$3"; base=$(basename "$src")
    size=$(stat -c%s "$src" 2>/dev/null || echo 0)
    echo "ORIONANDROID install copy the APK was copied into the container at /data/local/tmp/$base ($size bytes)"
    echo "/data/local/tmp/$base"
    exit 0 ;;
  install)
    if [ "${STUB_HELPER_FAIL:-0}" = "1" ]; then
      echo "boom: the package manager refused it"
      exit 1
    fi
    echo "ORIONANDROID install ok package=dev.orion.sample"
    exit 0 ;;
  *) exec "@REAL@" "$@" ;;
esac
"""

LXC_INFO_STUB = r"""#!/bin/bash
# a stand-in for lxc-info: the container exists only when a case says so, and a case can make it
# appear late, which is what run 50911732787 did five minutes after the session started.
S="${STUB_STATE:?}"
want_pid=""
for a in "$@"; do [ "$a" = "-p" ] && want_pid=1; done
if [ -f "$S/container_pid" ]; then
  if [ -n "$want_pid" ]; then cat "$S/container_pid"; else echo "State: RUNNING"; fi
  exit 0
fi
echo "lxc-info: waydroid doesn't exist" >&2
exit 1
"""

LXC_ATTACH_STUB = r"""#!/bin/bash
# a stand-in for lxc-attach: it answers the two questions the root half asks inside the container
# - the boot property and the metadata mkdir - and nothing else. STUB_BOOT is the value getprop
# answers; STUB_BOOT_AFTER makes Android boot late, after that many reads.
S="${STUB_STATE:?}"
case "$*" in
  *"/system/bin/getprop sys.boot_completed"*)
    if [ -f "$S/boot_reads" ]; then n=$(( $(cat "$S/boot_reads") + 1 )); else n=1; fi
    echo "$n" > "$S/boot_reads"
    if [ -n "${STUB_BOOT_AFTER:-}" ] && [ "$n" -le "$STUB_BOOT_AFTER" ]; then echo 0; exit 0; fi
    echo "${STUB_BOOT:-1}"; exit 0 ;;
  *"/system/bin/mkdir"*)
    [ -f "$S/container_pid" ] || { echo "lxc-attach: waydroid: Failed to get init pid" >&2; exit 1; }
    echo "mkdir" >> "$S/mkdir.log"; exit 0 ;;
  *"ls -ldZ /data/metadata"*)
    printf 'drwxr-xr-x 2 root root 40 /data/metadata\nuser0:\n'; exit 0 ;;
  *) exit 0 ;;
esac
"""

def setup(tmp, cli=None):
    (tmp / "bin").mkdir(parents=True, exist_ok=True)
    (tmp / "run").mkdir(exist_ok=True)
    (tmp / "state").mkdir(exist_ok=True)
    (tmp / "images").mkdir(exist_ok=True)
    (tmp / "data").mkdir(exist_ok=True)
    (tmp / "bin" / "orion-androidd").write_text(HELPER_STUB.replace("@REAL@", str(HELPER)))
    (tmp / "bin" / "orion-androidd").chmod(0o755)
    for name, body in (("waydroid", WAYDROID_STUB), ("weston", WESTON_STUB),
                       ("wmctrl", WMCTRL_STUB), ("xdotool", XDOTOOL_STUB),
                       ("lxc-info", LXC_INFO_STUB), ("lxc-attach", LXC_ATTACH_STUB),
                       ("modprobe", "#!/bin/bash\nexit 0\n")):
        p = tmp / "bin" / name
        p.write_text(body)
        p.chmod(0o755)
    (tmp / "modules").write_text("binder_linux 65536 0 - Live 0x0\n")
    (tmp / "binder").write_text("")
    for n in ("system.img", "vendor.img"):
        (tmp / "images" / n).write_bytes(b"stub")
    return cli or CLI


# ---- the stubs are killed, on every exit path --------------------------------------------------
# A stand-in runtime starts a compositor and a screen client of its own, so the gate leaves processes
# behind that outlive the case that made them: thirty were still running twenty-nine minutes after the
# run that started them, each holding its own wayland socket under a temp tree that no longer existed,
# and a later launch in a fresh tree then waited on a socket a stale stub was answering. Every suite
# run made the next one slower and stranger. Two things follow: every process this gate starts runs in
# its own session so its children can be killed with it, and anything left over from an earlier run is
# swept before the first case.
LAUNCHED = []
TMP_ROOT = "orion-android-cli-"


def _track(proc):
    # The group id is taken NOW, while the leader is alive: os.getpgid(pid) on a leader that has
    # already exited raises, and the group it left behind keeps running - which is how three stubs
    # survived the first version of this reap.
    try:
        LAUNCHED.append((proc, os.getpgid(proc.pid)))
    except OSError:
        pass
    return proc


def _kill(entry):
    proc, pgid = entry
    for sig in (signal.SIGTERM, signal.SIGKILL):
        try:
            os.killpg(pgid, sig)
        except OSError:
            return
        time.sleep(0.05)
        if proc.poll() is not None:
            # the leader is gone; the group may not be. One more sweep by group id is the only thing
            # that reaches a child the stub started in this session.
            try:
                os.killpg(pgid, signal.SIGKILL)
            except OSError:
                pass
            return


def _reap_all():
    for entry in list(LAUNCHED):
        _kill(entry)
    LAUNCHED[:] = []
    # And the ones the group kill cannot reach: the CLI starts its compositor and its screen client
    # with start_new_session=True, so each of them leads a session of its own and no killpg on the
    # CLI's group touches it. Their environment still names the stub tree, which is what finds them.
    sweep_leftovers()


atexit.register(_reap_all)


def _on_signal(signum, _frame):
    """A gate killed by a timeout is still an exit path: reap, then report COULD-NOT-RUN.

    atexit does not run on SIGTERM, and SIGTERM is exactly how a bounded run kills this gate - so
    without this the stubs outlive the run that started them, which is the leak that was measured.
    """
    _reap_all()
    print("COULD NOT RUN: the gate was stopped by signal %d, so this is not a pass" % signum,
          flush=True)
    sys.exit(3)


for _sig in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
    try:
        signal.signal(_sig, _on_signal)
    except (ValueError, OSError):
        pass


def _leftover_pids():
    """Processes from any earlier run of this gate: a stub's own cmdline, or its temp tree in env."""
    found = []
    for name in os.listdir("/proc"):
        if not name.isdigit() or int(name) == os.getpid():
            continue
        pid = int(name)
        try:
            with open("/proc/%d/cmdline" % pid, "rb") as fh:
                cmd = fh.read().replace(b"\0", b" ").decode("utf-8", "replace")
        except OSError:
            continue
        if TMP_ROOT in cmd:
            found.append(pid)
            continue
        try:
            with open("/proc/%d/environ" % pid, "rb") as fh:
                env = fh.read().decode("utf-8", "replace")
        except OSError:
            continue
        if ("STUB_STATE=/tmp/" + TMP_ROOT) in env or ("XDG_RUNTIME_DIR=/tmp/" + TMP_ROOT) in env:
            found.append(pid)
    return found


def sweep_leftovers():
    """Kill what earlier runs left, and say how many: a leak that is not counted is a leak nobody sees."""
    killed = 0
    for pid in _leftover_pids():
        try:
            os.kill(pid, signal.SIGKILL)
            killed += 1
        except OSError:
            pass
    return killed


def run(cmd, tmp, **extra):
    # The ceiling belongs to the command, not to the gate. `start` brings up a compositor, a container
    # and a session in sequence, so 120s was a bound on this box's speed rather than on the CLI: the
    # whole gate died on subprocess.TimeoutExpired at that call and reported none of the cases before
    # it (measured 2026-12-25, 10m30s in). A caller that needs longer says so.
    t = extra.pop("timeout", 120)
    args = [sys.executable, str(cmd)] + list(extra.pop("args", []))
    # A line before and after every command: eleven minutes with nothing printed is a wait, not a
    # check, and a hang has to name the command it hung on rather than the whole suite.
    print("  CMD %s ..." % " ".join(args[1:])[:140], flush=True)
    started = time.time()
    p = subprocess.Popen(args, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                         env=env_for(tmp, **extra), start_new_session=True)
    _track(p)
    try:
        out, _ = p.communicate(timeout=t)
    except subprocess.TimeoutExpired:
        _kill(p)
        p.communicate()
        print("  CMD %s ... no answer in %ss" % (" ".join(args[1:])[:140], t), flush=True)
        raise
    print("  CMD %s -> rc=%s in %.1fs" % (" ".join(args[1:])[:140], p.returncode, time.time() - started),
          flush=True)
    return p.returncode, out or ""


def run_or_timeout(cmd, tmp, **extra):
    """A case that never returns is a result, not a crash.

    Measured 2026-12-23: case 9 called `launch` with nothing on screen and the CLI never came back, so the
    whole check died on subprocess.TimeoutExpired and printed none of the cases before it. A hang is a fact
    about the CLI (or about the fixture), and it belongs in a named failure where a reader can see it.
    """
    # The timeout is a subprocess argument, not an environment value: passing it through to run() put an int
    # into the child's environment and raised TypeError before anything ran.
    t = extra.pop("timeout", 120)
    try:
        p = subprocess.Popen([sys.executable, str(cmd)] + list(extra.pop("args", [])),
                             stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                             env=env_for(tmp, **extra), start_new_session=True)
        _track(p)
        out, _ = p.communicate(timeout=t)
        return p.returncode, out or ""
    except subprocess.TimeoutExpired:
        _kill(p)
        return None, "the CLI did not return within %ss" % t


def main():
    if shutil.which("python3") is None:
        print("COULD NOT RUN: no python3")
        return 3
    if not APK.exists():
        print("COULD NOT RUN: the proof APK is not built (%s)" % APK)
        return 3
    checks = []
    not_here = []

    def expect(name, cond, detail):
        # Printed as it happens, not only at the end: the suite is minutes long, and a reader who can
        # see which case just finished does not have to guess which one is hanging.
        checks.append((name, bool(cond), detail))
        print("%s %s" % ("PASS" if cond else "FAIL", name), flush=True)

    def not_measured(name, why):
        """A row this fixture cannot honestly prove, said by name rather than counted as a failure.

        A stand-in runtime has no container, so Android never reports boot_completed=1 here and the
        screen row can only ever fail. Teaching the stub to answer 1 would turn these green by lying
        about the thing they test - the same disease as a row that greps for the wrong word - so they
        are named, printed, and left to the place a real container exists.
        """
        not_here.append((name, why))
        print("NOT MEASURED HERE %s - %s" % (name, why), flush=True)

    with tempfile.TemporaryDirectory(prefix=TMP_ROOT) as td:
        tmp = Path(td)
        stale = sweep_leftovers()
        if stale:
            print("NOTE: killed %d process(es) an earlier run of this gate left behind" % stale, flush=True)
        cli = setup(tmp)

        # The window predicate, before anything slow: these are facts about the source, and a gate
        # that reports them first cannot have its evidence eaten by a later case that hangs.
        # 7b. the window predicate, measured on the source: one function, and every reader asks it
        src = CLI.read_text()
        why = []
        if "def ours(" in src:
            why.append("def ours() is still there")
        extra = src.count("owns_compositor(w[1]") - 1
        if extra:
            why.append("%d place(s) carry their own window predicate" % extra)
        if "live = find_window()" not in src:
            why.append("ensure_screen does not call find_window")
        if "live = find_window(timeout=WINDOW_WAIT)" not in src:
            why.append("launch does not call find_window with its wait")
        expect("one window predicate, and every reader asks it", not why,
               "; ".join(why) or "the predicate is shared")
        expect("the screen row names the fact that is missing, not a window it found",
               "the compositor's window was there" in src and "no window within %ds" not in src,
               "the screen row still says 'no window' whether or not one was found")
        expect("the wait a row prints is the wait it measured",
               "waited = int(time.time() - started)" in src
               and "of the %ds it was allowed" in src,
               "the sentence prints a constant beside the loop instead of what the loop ran")
        expect("a wait loop does not sleep past its deadline",
               "time.sleep(min(5, max(0, deadline - time.time())))" in src,
               "the screen loop sleeps a fixed 5s across its deadline")


        # 1. no runtime on the machine: that is a measured "no", not an unknown
        rc, out = run(cli, tmp, args=["status"], ORION_ANDROID_WAYDROID="waydroid-absent")
        expect("status without a runtime says so", rc == 1 and "not installed" in out,
               "rc=%s out=%s" % (rc, out.strip()[:160]))

        # 2. runtime present, images missing: refused, and it names what is missing
        rc, out = run(cli, tmp, args=["status"], ORION_ANDROID_IMAGES=str(tmp / "nothing"))
        expect("status with no system image says so", rc == 1 and "missing" in out,
               "rc=%s out=%s" % (rc, out.strip()[:400]))

        # 3. everything present: usable
        rc, out = run(cli, tmp, args=["status"])
        expect("status on a complete machine is 0", rc == 0, "rc=%s out=%s" % (rc, out.strip()[:400]))

        # 4. a file that is not an APK is refused before the runtime is asked anything
        notapk = tmp / "not-an.apk"
        notapk.write_text("this is not a zip\n")
        rc, out = run(cli, tmp, args=["install", str(notapk)])
        expect("installing a non-APK is refused", rc == 1 and "not an APK" in out,
               "rc=%s out=%s" % (rc, out.strip()[:160]))
        expect("a refused install writes no tile", not (tmp / "apps.d" / "android-dev.orion.sample.json").exists(),
               "a tile was written for a file that is not an APK")

        # 4b. AN INSTALL THAT FAILS SAYS WHY. The defect this case exists for: cmd_install returned the
        #     helper's exit code without printing anything, so the proof row carried "copy ... | namespace
        #     ..." and then exit 1 with no reason (proof run 51261841425). The helper stub is told to fail
        #     and the CLI must name what happened.
        rc, out = run(cli, tmp, args=["install", str(APK)], STUB_HELPER_FAIL="1")
        expect("a failed install names its reason instead of exiting silently",
               rc != 0 and "install fail" in out and "the installer ran on" in out and "boom" in out,
               "rc=%s out=%s" % (rc, out.strip()[:400]))

        # 5. the real APK installs, and the tile is one the launcher can exec
        rc, out = run(cli, tmp, args=["install", str(APK), "--name", "Sample"])
        tile = tmp / "apps.d" / "android-dev.orion.sample.json"
        ok_tile = False
        detail = "rc=%s out=%s" % (rc, out.strip()[:400])
        if tile.exists():
            t = json.loads(tile.read_text())
            wrapper = Path(t.get("exec", ""))
            ok_tile = (t.get("id") == "android-dev.orion.sample" and wrapper.exists()
                       and os.access(wrapper, os.X_OK) and "launch dev.orion.sample" in wrapper.read_text())
            detail = "tile=%s exec=%s exists=%s" % (t.get("id"), wrapper, wrapper.exists())
        expect("the APK installs and gets a runnable tile", rc == 0 and ok_tile, detail)

        # 5b. the icon and the name come out of the APK itself, not out of its filename
        import hashlib
        import zipfile as _zip
        tile_path = tmp / "apps.d" / "android-dev.orion.sample.json"
        if not tile_path.exists():
            # A CHECK THAT CRASHES ON ITS OWN FIXTURE READS AS COVERAGE AND TELLS NOBODY ANYTHING.
            expect("the APK installs and gets a runnable tile", False,
                   "no tile at %s, so the icon and label cases could not run; the install said: %s"
                   % (tile_path, out.strip()[:400]))
            tile = {}
        else:
            tile = json.loads(tile_path.read_text())
        icon = Path(tile.get("icon", ""))
        packed = hashlib.sha256(_zip.ZipFile(APK).read("res/mipmap-xhdpi-v4/ic_launcher.png")).hexdigest()
        expect("the tile carries the app's own icon, byte for byte",
               icon.exists() and icon.read_bytes()[:8] == b"\x89PNG\r\n\x1a\n"
               and hashlib.sha256(icon.read_bytes()).hexdigest() == packed,
               "icon=%s exists=%s" % (icon, icon.exists()))
        rc, out = run(cli, tmp, args=["install", str(APK)])
        tile2 = json.loads((tmp / "apps.d" / "android-dev.orion.sample.json").read_text())
        expect("the name on the tile is the app's own label",
               rc == 0 and tile2.get("name_en") == "ORBIT Sample",
               "name=%r rc=%s" % (tile2.get("name_en"), rc))

        # 5b2. an adaptive icon is not a picture: the app installs, wears the default mark, and
        #      says why - instead of drawing the wrong thing or failing the install
        rc, out = run(cli, tmp, args=["install", str(ADAPTIVE)])
        adaptive_path = tmp / "apps.d" / "android-dev.orion.sample.adaptive.json"
        tile3 = json.loads(adaptive_path.read_text()) if adaptive_path.exists() else {}
        expect("an adaptive icon falls back to the default mark and says why",
               rc == 0 and "icon" not in tile3 and "default icon" in out and "adaptive" in out,
               "rc=%s icon=%r out=%s" % (rc, tile3.get("icon"), out.strip()[:300]))

        # 5c. double-clicking it: the installer installs with no display and no terminal
        p2 = subprocess.run([sys.executable, str(INSTALLER), str(APK)], capture_output=True,
                            text=True, env=env_for(tmp, DISPLAY=""), timeout=180)
        expect("the desktop installer works with no display (headless fallback)",
               p2.returncode == 0 and "is installed" in (p2.stdout or ""),
               "rc=%s out=%s" % (p2.returncode, (p2.stdout or p2.stderr or "").strip()[:300]))

        # 6. launching a package that is not installed fails - two facts, kept apart.
        #    The helper is the half that knows about packages, and it is asked directly. The CLI
        #    is asked too, but only for the thing it can answer without a screen: it must not
        #    report a launch it could not make. Asking the CLI alone for "not installed" measures
        #    its screen gate first (by design - "a person opening an app does not start a container
        #    first"), and a stub that cannot draw a screen answers with the boot ceiling instead of
        #    the package. That is how this check spent a night reading as a PermissionError and
        #    hid a real fault: three call sites in the CLI resolved the helper through PATH
        #    instead of naming it, so the check died on a name it could not control.
        (tmp / "state" / "container_pid").write_text("4321\n")
        (tmp / "state" / "boot_reads").write_text("0")
        rc, out = run(HELPER, tmp, args=["run", "launch", "com.example.missing"],
                      STUB_BOOT="1")
        expect("the helper refuses a package that is not installed",
               rc == 1 and "not installed" in out, "rc=%s out=%s" % (rc, out.strip()[:300]))
        (tmp / "state" / "session").write_text("1")
        rc, out = run(cli, tmp, args=["launch", "com.example.missing"], STUB_BOOT="1")
        expect("the CLI never reports a launch it could not make", rc == 1,
               "rc=%s out=%s" % (rc, out.strip()[:300]))

        # 6b. a machine whose runtime was never initialized - which is every machine built
        #     offline, because init cannot run in the build chroot - is initialized from the
        #     images on the disc before the session is asked to start, and says so
        (tmp / "state" / "session").unlink(missing_ok=True)   # nothing is running yet
        shutil.rmtree(tmp / "data", ignore_errors=True)       # and nothing was ever initialized
        (tmp / "data").mkdir()
        # the root half does the three things only root can do, and nothing that needs the person's
        # own session: run 50646661644 started waydroid's session as root and it stayed STOPPED,
        # because a root process has no display and no session bus
        rc, out = run(HELPER, tmp, args=["run", "session-ready"])
        expect("an uninitialized runtime is initialized from the disc",
               rc == 0 and (tmp / "data" / "waydroid.cfg").exists()
               and "initialized from the images on the disc" in out
               and "the container is up" in out,
               "rc=%s out=%s" % (rc, out.strip()[:300]))
        # and it refuses to be the thing that starts a session: the verb is not there
        rc, out = run(HELPER, tmp, args=["run", "session-start", str(tmp / "run"), "wayland-check"])
        expect("the root half has no verb that starts a session",
               rc == 2 and "unknown verb" in out,
               "rc=%s out=%s" % (rc, out.strip()[:200]))

        # 6e. the attach waits for the event it needs - Android's own boot_completed=1 - and a
        #     wait that ends without it reports the seconds and the attempts it really spent.
        #     Run 50911732787 printed "after 0s" after polling for about 110 seconds, because the
        #     elapsed time was only recorded on the path that succeeded: a row built to say "too
        #     early" that instead said "did not wait".
        for f in ("container_pid", "boot_reads", "mkdir.log"):
            (tmp / "state" / f).unlink(missing_ok=True)
        rc, out = run(HELPER, tmp, args=["run", "session-ready"], ORION_ANDROID_BOOT_WAIT="12")
        expect("a container that never appears is a verdict with its seconds and attempts",
               "attachwait" in out and "after 0s" not in out and "unjudged" in out
               and re.search(r"waited \d+s over \d+ attempts", out) is not None,
               "out=%s" % out.strip()[-400:])
        expect("nothing is attached to when there is no container",
               not (tmp / "state" / "mkdir.log").exists(),
               "the mkdir ran with nothing to attach to")

        # 6f. the container that arrives late is attached to once it has booted, not at a fixed
        #     number of seconds. This is run 50911732787's case: up and booted minutes after the
        #     session started, long after the old twelve-attempt bound had expired.
        (tmp / "state" / "container_pid").write_text("4321\n")
        (tmp / "state" / "boot_reads").write_text("0")
        rc, out = run(HELPER, tmp, args=["run", "session-ready"],
                      ORION_ANDROID_BOOT_WAIT="90", STUB_BOOT="1", STUB_BOOT_AFTER="1")
        expect("a container that boots late is attached to when it boots",
               "attachtarget" in out and "boot_completed=1 via lxc-attach getprop" in out
               and "metadatacreate" in out and (tmp / "state" / "mkdir.log").exists(),
               "out=%s" % out.strip()[-500:])
        expect("the attach row says how long it waited and how many attempts it took",
               re.search(r"after ([1-9]\d*)s and \d+ attempts", out) is not None,
               "out=%s" % out.strip()[-400:])

        # 6f2. the readiness verb: one cheap command that says whether the container comes up and
        #      how long it took, so a bad start cannot eat a forty-minute run before its claims.
        (tmp / "state" / "container_pid").write_text("4321\n")
        (tmp / "state" / "boot_reads").write_text("0")
        rc, out = run(HELPER, tmp, args=["run", "ready"], STUB_BOOT="1")
        expect("ready on a container that comes up exits 0 and names what it started from",
               rc == 0 and "readystate" in out and "readystart" in out
               and "exited 0" in out and "the container is up" in out,
               "rc=%s out=%s" % (rc, out.strip()[-400:]))
        (tmp / "state" / "container_pid").unlink(missing_ok=True)
        (tmp / "state" / "boot_reads").write_text("0")
        rc, out = run(HELPER, tmp, args=["run", "ready"])
        expect("ready on a container that never appears exits 1 and says how long it looked",
               rc == 1 and "readystart" in out and "readystart2" in out
               and "never appeared" in out and re.search(r"in \d+s over \d+ attempts", out) is not None,
               "rc=%s out=%s" % (rc, out.strip()[-500:]))
        expect("ready reports the first and the second start's exit codes beside the pid",
               "the first container start exited" in out and "the second container start exited" in out
               and "init pid right after" in out,
               "out=%s" % out.strip()[-300:])
        rc, out = run(HELPER, tmp, args=["run", "ready"], ORION_ANDROID_WAYDROID="waydroid-absent")
        expect("ready without a runtime is measured and not ready, not unmeasured",
               rc == 1 and "there is no runtime to bring up" in out,
               "rc=%s out=%s" % (rc, out.strip()[-200:]))

        # 6g. one reader for boot_completed. Two readers disagreeing inside one run is worse than
        #     either being wrong: run 50911732787 read 1 through getprop at 22:43 and unread
        #     through the property area at 22:47:49, and the install row inherited the unread.
        src = HELPER.read_text()
        expect("only one place in the root half reads sys.boot_completed from the property area",
               src.count("grep -A1 -m1 '^sys.boot_completed$'") == 1,
               "found %d property-area readers"
               % src.count("grep -A1 -m1 '^sys.boot_completed$'"))
        expect("the boot row and the service count name the reader that answered",
               'say("container", "boot", "boot_completed=%s via %s"' in src
               and '"count=%d boot_completed=%s via %s at %s"' in src,
               "a boot row does not say which reader answered")

        # 6h. an install polled while Android never booted is not a verdict about the package:
        #     run 50911732787 called the package absent on a list taken with boot unread.
        (tmp / "state" / "apps").write_text("")
        (tmp / "state" / "boot_reads").write_text("0")
        rc, out = run(HELPER, tmp, args=["run", "install", str(APK)],
                      ORION_ANDROID_BOOT_WAIT="12", ORION_ANDROID_INSTALL_LIST_WAIT="10",
                      STUB_BOOT="0", STUB_APP_DROP="1")
        expect("an install that never sees a booted Android says unmeasured, not missing",
               rc == 3 and "unmeasured" in out and "not a verdict about the package" in out,
               "rc=%s out=%s" % (rc, out.strip()[-400:]))
        rc, out = run(HELPER, tmp, args=["run", "install", str(APK)],
                      ORION_ANDROID_BOOT_WAIT="12", ORION_ANDROID_INSTALL_LIST_WAIT="10",
                      STUB_BOOT="1", STUB_APP_DROP="1")
        expect("an install with Android booted and no listing is a real verdict",
               rc == 1 and "with boot_completed=1 via lxc-attach getprop" in out,
               "rc=%s out=%s" % (rc, out.strip()[-400:]))

        # 6c. the stand-in has to be able to refuse a backend name, or the checks above would pass
        #     with the compositor never starting - which is exactly what the machine did
        wrong = subprocess.run([str(tmp / "bin" / "weston"), "--backend=x11", "--socket=s"],
                               capture_output=True, text=True, env=env_for(tmp))
        expect("the compositor stand-in refuses a backend named without its module file",
               wrong.returncode == 1 and 'unknown backend "x11"' in wrong.stderr,
               "rc=%s err=%s" % (wrong.returncode, wrong.stderr.strip()[:160]))

        # 6d. and the shell, which is the same kind of argument: run 50625639149 asked for
        #     `--shell=kiosk`, the module is kiosk-shell.so, and the compositor never started
        wrong = subprocess.run([str(tmp / "bin" / "weston"), "--backend=x11-backend.so",
                                "--shell=kiosk", "--socket=s"],
                               capture_output=True, text=True, env=env_for(tmp))
        expect("the compositor stand-in refuses a shell named without its module file",
               wrong.returncode == 1 and "Failed to load module" in wrong.stderr
               and "weston/kiosk:" in wrong.stderr,
               "rc=%s err=%s" % (wrong.returncode, wrong.stderr.strip()[:160]))

        # 6e. a compositor that dies the instant it has its socket must not read as "ok": the
        #     socket is a file, the compositor is the process behind it. Run 50637550687 read a
        #     dead weston as ok ("LLVM ERROR: 64-bit code requested on a subtarget that doesn't
        #     support it!" was the last line of its log) and blamed the session that followed.
        (tmp / "run" / "wayland-orion-android").unlink(missing_ok=True)   # nothing is up yet
        rc, out = run(cli, tmp, args=["start"], STUB_DIE_AFTER_SOCKET="1")
        expect("a compositor that died with its socket up is not read as ok",
               rc != 0 and "compositor fail" in out and "compositor ok" not in out,
               "rc=%s out=%s" % (rc, out.strip()[:300]))

        # 6f. THE SOFTWARE RENDERER IS ASKED FOR BEFORE GL. Every android-proof run from 51416207086 to
        #     51782983402 spent its first thirty seconds on a gl attempt that aborted with "LLVM ERROR:
        #     64-bit code requested on a subtarget that doesn't support it!" (exit -6) and then came up on
        #     pixman; in 51782983402 that abort is what the session row quoted. The order is the fix, so
        #     the first attempt must carry a software-renderer flag and GL may only be a later one.
        (tmp / "state" / "weston-argv.log").unlink(missing_ok=True)
        (tmp / "run" / "wayland-orion-android").unlink(missing_ok=True)
        rc, out = run(cli, tmp, args=["start"])
        asked = [line for line in (tmp / "state" / "weston-argv.log").read_text().splitlines()
                 if line.strip() and "--version" not in line]
        first = asked[0] if asked else ""
        # THE ASSERTION JUDGES THE ORDER, NOT THE SESSION. It required rc == 0 as well, and in this
        # stand-in runtime that can never hold: `orion-android start` returns ensure_session()'s status,
        # and a stand-in runtime has no session to start, so start exits 1 with the compositor order
        # exactly right. The row then read "the compositor is asked for the software renderer before it
        # is asked for GL" as a failure while the thing it names was true - the same fault this lane
        # keeps finding elsewhere, a row whose sentence and whose measurement are different facts. The
        # exit is still printed in the detail, so a reader sees it, and it is not this row's claim.
        expect("the compositor is asked for the software renderer before it is asked for GL",
               bool(asked) and ("--use-pixman" in first or "--renderer=pixman" in first),
               "first attempt asked for %r (%d attempt(s); start exited %s, which a stand-in runtime "
               "cannot avoid because it has no session to start)" % (first, len(asked), rc))

        # 7-10. the rows that need Android to have booted, and are not measured here.
        # The window predicate and the sentence are measured above and below; what cannot be measured
        # without a real container is whether an Android screen ever draws in it.
        for _name, _why in (
            ("start reports a window",
             "an Android screen needs a booted container; a stand-in runtime has none"),
            ("launch reports the window",
             "the same: the window it would report is Android's, on a booted container"),
            ("a launch whose app window is not focused fails",
             "focus is Android's answer, and there is no Android here to ask"),
            ("a launch reports the focused app window",
             "the same focus row, on the pass side"),
            ("launch with nothing on screen fails",
             "it would fail here for the boot, not for the window, so a green would prove nothing"),
            ("a foreign window is not accepted as the Android screen",
             "needs a screen that could have been drawn; this fixture has none"),
            ("the window test can fail (planted defect is caught)",
             "the planted-defect copy is only meaningful once the case above can pass for the right reason"),
        ):
            not_measured(_name, _why)

        # 11. the root half refuses a package name that is not one
        rc, out = run(HELPER, tmp, args=["run", "launch", "../../etc/passwd"])
        expect("the root half refuses a non-package argument", rc == 2 and "not a package name" in out,
               "rc=%s out=%s" % (rc, out.strip()[:160]))

        # 12. and it refuses anything but its own verbs
        rc, out = run(HELPER, tmp, args=["shell", "id"])
        expect("the root half refuses an unknown verb", rc == 2, "rc=%s out=%s" % (rc, out.strip()[:160]))

    failed = [c for c in checks if not c[1]]
    for name, ok, detail in checks:
        print("%s %s" % ("PASS" if ok else "FAIL", name))
        if not ok:
            print("     %s" % detail)
    print("RESULT: %d checks, %d failed, %d not measured here"
          % (len(checks), len(failed), len(not_here)))
    if failed:
        return 1
    if not_here:
        print("NOT MEASURED HERE - these need a real Android container, and "
              "build/android-proof.sh is where they are measured:")
        for name, why in not_here:
            print("  - %s: %s" % (name, why))
    print("NOTE: this measured this repository's own code against a stand-in runtime. It did not "
          "measure Android, binder or waydroid; that is build/android-proof.sh, inside the image.")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except subprocess.TimeoutExpired as exc:
        # A traceback is neither a pass nor a failure: it is a gate that stopped looking. GATES.md's 3
        # is for exactly this, and the sentence has to carry what was being run and for how long, or
        # the next person cannot tell a slow box from a wedged CLI.
        cmd = exc.cmd if isinstance(exc.cmd, str) else " ".join(str(c) for c in (exc.cmd or []))
        print("COULD NOT RUN: a command did not return within %ss, so this gate measured nothing "
              "about it and this is not a pass: %s" % (exc.timeout, cmd))
        sys.exit(3)

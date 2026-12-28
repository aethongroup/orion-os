#!/usr/bin/env python3
"""The system readers behind the Settings panel, checked without a boot.

The panel's volume row wrote a number in the page's storage and called it volume. The host now
reads the mixer, the backlight, the disks and the interfaces, and each reader names the tool that
answered. None of that can be checked by looking at a screenshot, so this checks the parsers
against the exact text the tools print, and checks that a machine with none of the tools says so
instead of inventing a value.
"""
import importlib.util
import os
import sys

HOST = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                    "live/includes.chroot/usr/lib/orion/orion_host.py")

FAILED = []


def check(name, got, want):
    ok = got == want
    print(("ok   " if ok else "FAIL ") + name + ": " + repr(got) + ("" if ok else " != " + repr(want)))
    if not ok:
        FAILED.append(name)


def main():
    spec = importlib.util.spec_from_file_location("orion_host_under_test", HOST)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)

    # amixer: the line a real card prints
    check("amixer 65 unmuted",
          mod.parse_amixer_percent("Front Left: Playback 42 [65%] [-16.00dB] [on]"), (65, False))
    check("amixer 0 muted",
          mod.parse_amixer_percent("Mono: Playback 0 [0%] [-65.25dB] [off]"), (0, True))
    check("amixer with no percent says None",
          mod.parse_amixer_percent("amixer: Unable to find simple control 'Master',0"), (None, None))

    # pactl: the first NN% in the volume line
    check("pactl 50",
          mod.parse_pactl_volume("Volume: front-left: 32768 /  50% / -18.06 dB,   front-right: 32768 /  50% / -18.06 dB"), 50)
    check("pactl with no volume says None", mod.parse_pactl_volume("Failure: No such entity"), None)

    # wpctl: a fraction, rounded, and the mute marker
    check("wpctl 0.42", mod.parse_wpctl_volume("Volume: 0.42"), (42, False))
    check("wpctl 0.42 muted", mod.parse_wpctl_volume("Volume: 0.42 [MUTED]"), (42, True))
    check("wpctl with no volume says None", mod.parse_wpctl_volume(""), (None, None))

    # brightness: the arithmetic, and the two ways it must refuse
    check("brightness 512/1024", mod.parse_brightness("512", "1024"), 50)
    check("brightness 0/0 refuses", mod.parse_brightness("0", "0"), None)
    check("brightness with no value refuses", mod.parse_brightness("", "1024"), None)

    # lsblk: the shape a person recognises
    rows = mod.parse_lsblk('{"blockdevices":[{"name":"sda","size":"20G","type":"disk",'
                           '"fstype":null,"mountpoint":null}]}')
    check("lsblk one disk", rows, [{"name": "sda", "size": "20G", "type": "disk",
                                    "fstype": "", "mountpoint": ""}])
    check("lsblk garbage is empty", mod.parse_lsblk("not json"), [])

    # the write path's one rule: an integer in range, or a refusal - never a clamp
    check("level 50", mod.parse_level(50), 50)
    check("level '50'", mod.parse_level("50"), 50)
    check("level 50.0", mod.parse_level(50.0), 50)
    check("level 50.5 refused", mod.parse_level(50.5), None)
    check("level -1 refused", mod.parse_level(-1), None)
    check("level 101 refused", mod.parse_level(101), None)
    check("level True refused", mod.parse_level(True), None)
    check("level 'abc' refused", mod.parse_level("abc"), None)
    check("level None refused", mod.parse_level(None), None)

    # the writers, on a machine with no mixer and no backlight: they must name what is missing
    tool, why = mod.set_sound_level(50)
    check("sound write names a tool or a reason", bool(tool) != bool(why), True)
    dev, why = mod.set_brightness_level(50)
    check("brightness write names a device or a reason", bool(dev) != bool(why), True)

    # the firmware, driven by fixtures rather than by the machine this runs on
    check("firmware mode with EFI", mod.firmware_mode(True), "uefi")
    check("firmware mode without EFI", mod.firmware_mode(False), "legacy")
    check("secure boot on", mod.parse_secure_boot(b"\x06\x00\x00\x00\x01"), True)
    check("secure boot off", mod.parse_secure_boot(b"\x06\x00\x00\x00\x00"), False)
    check("secure boot short is unknown", mod.parse_secure_boot(b"\x06\x00"), None)
    check("secure boot garbage is unknown", mod.parse_secure_boot("not bytes at all"), None)
    fw = mod.firmware_state()
    check("firmware mode is uefi or legacy", fw.get("mode") in ("uefi", "legacy"), True)
    if fw.get("mode") == "legacy":
        check("legacy has no Secure Boot answer", fw.get("secure_boot"), None)
    check("firmware readable is a boolean", isinstance(fw.get("readable"), bool), True)

    # the firewall: the two lines ufw prints, the empty table iptables prints, and a refusal that must
    # not be read as "off" - the Security page has three verdicts and this keeps the third reachable
    check("ufw active", mod.parse_ufw_status("Status: active\nLogging: on (low)"), True)
    check("ufw inactive", mod.parse_ufw_status("Status: inactive\nLogging: on (low)"), False)
    check("ufw refusal says None",
          mod.parse_ufw_status("ERROR: You need to be root to run this script"), None)
    check("ufw empty says None", mod.parse_ufw_status(""), None)
    check("iptables with only default policies has no rules",
          mod.parse_iptables_rules("-P INPUT ACCEPT\n-P FORWARD ACCEPT\n-P OUTPUT ACCEPT"), 0)
    check("iptables counts the rules it lists",
          mod.parse_iptables_rules("-P INPUT ACCEPT\n-A INPUT -p tcp --dport 22 -j ACCEPT\n"
                                   "-A INPUT -j DROP"), 2)
    fwl = mod.firewall_state()
    check("firewall state is one of three", fwl.get("state") in ("active", "inactive", "unknown"), True)
    check("firewall names its source", isinstance(fwl.get("source"), str), True)
    if fwl.get("state") == "unknown":
        check("an unreadable firewall says why", bool(fwl.get("error")), True)
    sec = mod.security_state()
    check("security answers a firewall row", isinstance(sec.get("firewall"), str), True)
    check("security answers a secure boot row", isinstance(sec.get("secure_boot"), str), True)
    check("security says ok", sec.get("ok"), True)
    check("security carries the firewall detail it decided from",
          isinstance(sec.get("firewall_state"), dict), True)
    if sec.get("firewall_state", {}).get("state") in ("active", "inactive"):
        check("a readable firewall names its tool in the row",
              sec["firewall_state"]["source"] in sec["firewall"], True)
    else:
        check("an unreadable firewall row says so in words",
              sec["firewall"].startswith("cannot be read here:"), True)
    fwinfo = sec.get("firmware") or {}
    if fwinfo.get("mode") == "legacy":
        check("a legacy boot has no Secure Boot, and the row says that",
              sec["secure_boot"].startswith("not applicable"), True)
    else:
        check("a UEFI machine answers on or off or says why",
              sec["secure_boot"].startswith(("on (UEFI)", "off (UEFI)", "cannot be read here:")), True)

    # the root oneshot's reading, when it is there, is what the two rows show - and the answer says so,
    # because "read at boot" and "asked now" are different facts about the same row
    import json as _json
    import tempfile as _tempfile
    with _tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as fh:
        _json.dump({"written_at": "2026-12-28T00:00:00+0000",
                    "firewall_state": {"orion_host": 1, "state": "active", "source": "ufw",
                                       "detail": "", "error": ""},
                    "firmware": {"orion_host": 1, "mode": "uefi", "secure_boot": True,
                                 "readable": True, "error": ""}}, fh)
        boot_path = fh.name
    was = mod.SECURITY_FILE
    mod.SECURITY_FILE = boot_path
    try:
        sec2 = mod.security_state()
    finally:
        mod.SECURITY_FILE = was
        os.unlink(boot_path)
    check("the boot reading is used when it is there", sec2.get("firewall"), "active (ufw)")
    check("the Secure Boot row comes from the same reading", sec2.get("secure_boot"), "on (UEFI)")
    check("the answer says it was read at boot", sec2.get("taken"),
          "read at boot by orion-security.service")
    mod.SECURITY_FILE = "/nonexistent/security.json"
    try:
        sec3 = mod.security_state()
    finally:
        mod.SECURITY_FILE = was
    check("with no boot reading the host asks the machine itself", sec3.get("taken"), "asked now")

    # the readers themselves, on a machine that has none of the tools: they must say so
    snd = mod.sound_state()
    check("sound names its source", isinstance(snd.get("source"), str), True)
    if snd.get("volume") is None:
        check("sound with no mixer says why", bool(snd.get("error")), True)
    br = mod.brightness_state()
    check("brightness present is a boolean", isinstance(br.get("present"), bool), True)
    dk = mod.disks_state()
    check("disks names its source", isinstance(dk.get("source"), str), True)
    nw = mod.network_state()
    check("network names its source", isinstance(nw.get("source"), str), True)
    check("network lists interfaces as a list", isinstance(nw.get("interfaces"), list), True)

    if FAILED:
        print("\n%d check(s) failed: %s" % (len(FAILED), ", ".join(FAILED)))
        return 1
    print("\nevery reader answers with the tool's own text, and says so when nothing answered")
    return 0


if __name__ == "__main__":
    sys.exit(main())

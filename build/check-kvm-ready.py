#!/usr/bin/env python3
import importlib.util
from pathlib import Path
import subprocess
import sys
from unittest.mock import patch, call

path = Path(__file__).with_name("kvm-ready.py")
spec = importlib.util.spec_from_file_location("kvm_ready", path)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

# A real node can be openable and writable and still not be usable as KVM.
result = subprocess.run([sys.executable, str(path), "--device", "/dev/null"], capture_output=True, text=True)
assert result.returncode == 1 and "use TCG" in result.stderr, result

# Test the success and failure paths even on runners that have no KVM access.
with patch.object(mod.os, "open", return_value=90), patch.object(mod.os, "close") as close, \
        patch.object(mod.fcntl, "ioctl", side_effect=[12, 91, 92]) as ioctl:
    mod.ready("/dev/kvm")
    assert ioctl.call_args_list == [call(90, mod.KVM_GET_API_VERSION, 0), call(90, mod.KVM_CREATE_VM, 0),
                                   call(91, mod.KVM_CREATE_VCPU, 0)]
    assert close.call_args_list == [call(92), call(91), call(90)]
with patch.object(mod.os, "open", return_value=90), patch.object(mod.os, "close") as close, \
        patch.object(mod.fcntl, "ioctl", side_effect=[12, 91, PermissionError("vCPU rejected")]):
    try:
        mod.ready("/dev/kvm")
        raise AssertionError("vCPU rejection was accepted as KVM capability")
    except PermissionError:
        assert close.call_args_list == [call(91), call(90)]
print("PASS: writable non-KVM node rejected; VM and vCPU creation required; descriptors closed")

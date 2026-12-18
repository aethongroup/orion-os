#!/usr/bin/env python3
"""Check KVM can create a VM and vCPU under this runner's actual permissions."""
import argparse
import fcntl
import os
import sys

KVM_GET_API_VERSION = 0xAE00
KVM_CREATE_VM = 0xAE01
KVM_CREATE_VCPU = 0xAE41
KVM_API_VERSION = 12


def ready(device):
    kvm_fd = os.open(device, os.O_RDWR | os.O_CLOEXEC)
    try:
        api = fcntl.ioctl(kvm_fd, KVM_GET_API_VERSION, 0)
        if api != KVM_API_VERSION:
            raise OSError(f"unexpected KVM API version {api}")
        vm_fd = fcntl.ioctl(kvm_fd, KVM_CREATE_VM, 0)
        try:
            cpu_fd = fcntl.ioctl(vm_fd, KVM_CREATE_VCPU, 0)
            os.close(cpu_fd)
        finally:
            os.close(vm_fd)
    finally:
        os.close(kvm_fd)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--device", default="/dev/kvm")
    arg = p.parse_args()
    try:
        ready(arg.device)
    except OSError as exc:
        print(f"KVM could not create a test vCPU ({exc}); use TCG", file=sys.stderr)
        return 1
    print("KVM created a test VM and vCPU")
    return 0


if __name__ == "__main__":
    sys.exit(main())

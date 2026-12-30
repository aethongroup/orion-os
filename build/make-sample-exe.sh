#!/bin/bash
# Build the tiny Windows program the proofs open.
#
# build/install-test.sh opens /usr/share/orion/samples/notepad.exe through the shell's server and
# asks whether it lands in Wine. That path has never existed: the samples directory carries the two
# APKs and the .deb this repository builds, and nothing here has ever built a Windows program. Run
# 52731703515 (2026-12-30) reported the row honestly - "the sample is none what Files may reach - no
# sample at all" - which is the right sentence and also a fixture that was never there. A row that
# can only ever say "no sample" cannot prove the Windows path on a disc with no network.
#
# The program is built here, from this file, at build time: no binary in git, and every byte of it
# is visible below. It calls MessageBoxA once and then ExitProcess, so "Wine ran it" is a window on
# the screen that a photograph can carry, and not an exit code nobody can see.
#
# WHAT IT IS NOT. It is not a Notepad, and it is not named like one. It is ORION's own hello, named
# orion-hello.exe beside orion-hello.deb, because a file called notepad.exe that is not Notepad is
# the kind of plausible-looking thing this project keeps having to apologise for. It is inert: with
# no Wine on the machine nothing runs it, and the row says which of the two it measured.
#
# usage: bash build/make-sample-exe.sh <output-directory>
set -euo pipefail
OUT="${1:?usage: make-sample-exe.sh <output-directory>}"
command -v python3 >/dev/null || { echo "make-sample-exe.sh: python3 is not here, so the sample cannot be built"; exit 1; }
mkdir -p "$OUT"

python3 - "$OUT/orion-hello.exe" <<'PY'
import struct, sys

# A minimal, real PE32 GUI executable. Layout, in order:
#   0x000  DOS header, e_lfanew -> 0x40
#   0x040  PE signature, COFF header, PE32 optional header (0xE0 bytes), two section headers
#   0x200  .text   RVA 0x1000: push uType/hWnd/lpText/lpCaption, call MessageBoxA, ExitProcess
#   0x400  .idata  RVA 0x2000: import descriptors, thunk arrays, hint/name entries, DLL names, strings
IMAGE_BASE = 0x400000
TEXT_RVA, TEXT_RAW, TEXT_SIZE = 0x1000, 0x200, 0x200
ID_RVA,   ID_RAW,   ID_SIZE   = 0x2000, 0x400, 0x200

idb = bytearray(b"\x00" * ID_SIZE)
def put(rva, data):
    idb[rva - ID_RVA:rva - ID_RVA + len(data)] = data

HN_MSG, HN_EXIT = 0x2060, 0x2070      # hint/name entries, hint 0
DLL_U, DLL_K = 0x2080, 0x208B         # "user32.dll", "kernel32.dll"
CAP, TXT = 0x20A0, 0x20A8             # the caption and the line a person reads
ILT_U, ILT_K = 0x2040, 0x2048         # original first thunk (the names the loader resolves)
IAT_U, IAT_K = 0x2050, 0x2058         # first thunk (where the loader writes the addresses)

put(0x2000, struct.pack("<IIIII", ILT_U, 0, 0, DLL_U, IAT_U))
put(0x2014, struct.pack("<IIIII", ILT_K, 0, 0, DLL_K, IAT_K))
put(0x2028, b"\x00" * 20)                                  # end of the import directory table
put(ILT_U, struct.pack("<II", HN_MSG, 0))
put(ILT_K, struct.pack("<II", HN_EXIT, 0))
put(IAT_U, struct.pack("<II", HN_MSG, 0))
put(IAT_K, struct.pack("<II", HN_EXIT, 0))
put(HN_MSG, struct.pack("<H", 0) + b"MessageBoxA\x00")
put(HN_EXIT, struct.pack("<H", 0) + b"ExitProcess\x00")
put(DLL_U, b"user32.dll\x00")
put(DLL_K, b"kernel32.dll\x00")
put(CAP, b"ORION\x00")
put(TXT, b"This is a Windows program, running on ORION.\x00")

code = bytes([0x6A, 0x00])                                 # push 0     ; uType = MB_OK
code += bytes([0x68]) + struct.pack("<I", IMAGE_BASE + CAP)  # push caption
code += bytes([0x68]) + struct.pack("<I", IMAGE_BASE + TXT)  # push text
code += bytes([0x6A, 0x00])                                # push 0     ; hWnd
code += bytes([0xFF, 0x15]) + struct.pack("<I", IMAGE_BASE + IAT_U)  # call [MessageBoxA]
code += bytes([0x6A, 0x00])                                # push 0     ; uExitCode
code += bytes([0xFF, 0x15]) + struct.pack("<I", IMAGE_BASE + IAT_K)  # call [ExitProcess]
code += bytes([0xC3])                                      # ret, never reached
text_sec = bytearray(b"\x00" * TEXT_SIZE)
text_sec[:len(code)] = code

dos = bytearray(b"\x00" * 0x40)
dos[0:2] = b"MZ"
struct.pack_into("<I", dos, 0x3C, 0x40)                    # e_lfanew

# Machine 0x14C (i386), 2 sections, optional header 0xE0,
# 0x0103 = EXECUTABLE_IMAGE | 32BIT_MACHINE | RELOCS_STRIPPED. The last flag is the honest one:
# this image has no .reloc section and must be loaded at its preferred base, so it says so instead
# of leaving a loader to discover it.
coff = struct.pack("<HHIIIHH", 0x14C, 2, 0, 0, 0, 0xE0, 0x0103)

opt = struct.pack("<HBBIIIIII", 0x10B, 0, 0, TEXT_SIZE, ID_SIZE, 0, TEXT_RVA, TEXT_RVA, ID_RVA)
opt += struct.pack("<I", IMAGE_BASE)
opt += struct.pack("<II", 0x1000, 0x200)                   # section / file alignment
opt += struct.pack("<HHHHHH", 4, 0, 0, 0, 4, 0)            # OS / image / subsystem versions
opt += struct.pack("<I", 0)                                # Win32VersionValue
opt += struct.pack("<II", 0x3000, 0x200)                   # SizeOfImage / SizeOfHeaders
opt += struct.pack("<I", 0)                                # CheckSum (the loader does not need it)
opt += struct.pack("<HH", 2, 0)                            # Subsystem = WINDOWS_GUI
opt += struct.pack("<IIIIII", 0x100000, 0x1000, 0x100000, 0x1000, 0, 16)
dirs = bytearray(16 * 8)
struct.pack_into("<II", dirs, 1 * 8, ID_RVA, 40)           # directory 1: the import table
opt += bytes(dirs)
assert len(opt) == 0xE0, len(opt)

def sec(name, vsize, rva, rawsize, rawptr, chars):
    return struct.pack("<8sIIIIIIHHI", name.encode().ljust(8, b"\x00"), vsize, rva, rawsize,
                       rawptr, 0, 0, 0, 0, chars)

secs = sec(".text", TEXT_SIZE, TEXT_RVA, TEXT_SIZE, TEXT_RAW, 0x60000020)   # code, execute, read
secs += sec(".idata", ID_SIZE, ID_RVA, ID_SIZE, ID_RAW, 0xC0000040)         # data, read, write

out = bytearray(b"\x00" * 0x200)
out[0:0x40] = dos
out[0x40:0x44] = b"PE\x00\x00"
out[0x44:0x44 + len(coff)] = coff
out[0x58:0x58 + len(opt)] = opt
out[0x138:0x138 + len(secs)] = secs
out[TEXT_RAW:TEXT_RAW + TEXT_SIZE] = text_sec
out[ID_RAW:ID_RAW + ID_SIZE] = idb
open(sys.argv[1], "wb").write(bytes(out))
print("wrote %s (%d bytes)" % (sys.argv[1], len(out)))
PY

# A binary nobody checked is the same defect as a row nobody checked. The two things a person needs
# to see are that it is a Windows GUI image and that the entry point is the code above, so both are
# read back here and the build stops if either is not what this file says it built.
if command -v file >/dev/null; then
  file "$OUT/orion-hello.exe" | grep -q 'PE32 executable (GUI) Intel 80386' \
    || { echo "make-sample-exe.sh: the file built is not a PE32 GUI executable: $(file "$OUT/orion-hello.exe")"; exit 1; }
fi
if command -v objdump >/dev/null; then
  objdump -d "$OUT/orion-hello.exe" 2>/dev/null | grep -q 'call.*0x402050' \
    || { echo "make-sample-exe.sh: the entry point does not call through the MessageBoxA thunk"; exit 1; }
fi

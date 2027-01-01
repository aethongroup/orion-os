#!/usr/bin/env bash
# A FAILED EXPERIMENT MUST NOT COST THE IMAGE ITS DRIVER.
#
# Why this file exists. Run 53023782832: the hook added binderfs.c to the binder module so Waydroid
# could make its own per-container nodes, the module stopped compiling against the image's kernel,
# the hook's soft_fail exited 0 - and the disc went out with NO binder module at all, where the
# previous disc had carried a working one. The row said only "no module file at the path its
# VERSION names", because the hook never reached the code that writes VERSION. A build experiment
# cost the image a capability that was working, and the run could not say why.
#
# The hook now attempts the richer module first and falls back to the plain one on any failure,
# recording what was lost in the compiler's own words. This fixture drives that region of the real
# hook - extracted, not copied - against a scratch source tree and a `make` that fails on demand,
# and it requires the failing side to fail: no fallback, no pass.
#
#   bash build/tests/binderfs-fallback.sh
set -u

HERE="$(cd "$(dirname "$0")" && pwd)"
HOOK="$HERE/../live/hooks/live/0400-orion-android.hook.chroot"
REGION="$(mktemp)"
trap 'rm -rf "$REGION" "$TMPROOT"' EXIT
TMPROOT="$(mktemp -d)"

sed -n '/^# >>> binderfs-fallback$/,/^# <<< binderfs-fallback$/p' "$HOOK" > "$REGION"
if [ ! -s "$REGION" ]; then
  echo "FAIL: the hook has no '# >>> binderfs-fallback' region, so there is no fallback to test"
  exit 1
fi

# The extractor on its own: sourcing the whole region would run the build, so the function is
# taken out of it and sourced by itself. It is still the hook's own code, not a copy of it.
EXTRACTOR="$TMPROOT/make-error-words.sh"
awk '/^make_error_words\(\) \{$/{f=1} f{print} f&&/^\}$/{exit}' "$REGION" > "$EXTRACTOR"
if [ ! -s "$EXTRACTOR" ]; then
  echo "FAIL: the hook has no make_error_words function, so a failed build has no words to quote"
  exit 1
fi

FAILS=0
ok()   { echo "PASS $*"; }
bad()  { echo "FAIL $*"; FAILS=$((FAILS + 1)); }
want() { # want <file> <pattern> <what>
  if grep -qF -- "$2" "$1" 2>/dev/null; then ok "$3"; else bad "$3 (no '$2' in $(basename "$1"))"; fi
}
wantnt() { # wantnt <file> <pattern> <what>
  if grep -qF -- "$2" "$1" 2>/dev/null; then bad "$3 ('$2' is there and must not be)"; else ok "$3"; fi
}

# ---- the extractor: a log with no gcc line must not answer with "Leaving directory" ----
extract_case() { # extract_case <name> <log body> ; prints what make_error_words answered
  local d="$TMPROOT/x-$1"; mkdir -p "$d"
  printf '%s' "$2" > "$d/make.log"
  ( MKLOG="$d/make.log"; . "$EXTRACTOR"; make_error_words "$d/make.log" )
}

out="$(extract_case gcc "make[1]: Entering directory '/usr/src/linux-headers-6.1.0-50-amd64'
  CC [M]  /usr/src/orion-binder/binderfs.o
/usr/src/orion-binder/binderfs.c:412:31: error: 'struct super_block' has no member named 's_user_ns'
make[2]: *** [scripts/Makefile.build:297: /usr/src/orion-binder/binderfs.o] Error 1
make[1]: Leaving directory '/usr/src/linux-headers-6.1.0-50-amd64'
")"
case "$out" in
  *"no member named 's_user_ns'"*) ok "the extractor returns the compiler's error line" ;;
  *) bad "the extractor did not return the compiler's error line (got: $out)" ;;
esac

out="$(extract_case link "make[1]: Entering directory '/usr/src/linux-headers-6.1.0-50-amd64'
  LD [M]  /usr/src/orion-binder/binder_linux.ko
ld: binder_linux.o: in function \`binderfs_init': binderfs.c:(.text+0x12): undefined reference to \`kern_mount'
make: *** [Makefile:12: modules] Error 1
make[1]: Leaving directory '/usr/src/linux-headers-6.1.0-50-amd64'
")"
case "$out" in
  *"undefined reference"*) ok "the extractor returns a linker line, not the last line" ;;
  *) bad "the extractor missed the linker line (got: $out)" ;;
esac

# The shape run 53106075618 actually produced: modpost fails, says so in capitals, and make's own
# "Error 1" follows it. The record must carry the symbol, not the make rule.
out="$(extract_case modpost "make[1]: Entering directory '/usr/src/linux-headers-6.1.0-50-amd64'
  MODPOST /usr/src/orion-binder/Module.symvers
ERROR: modpost: \"kern_unmount\" [/usr/src/orion-binder/binder_linux.ko] undefined!
make[1]: *** [/usr/src/linux-headers-6.1.0-50-common/scripts/Makefile.modpost:127: /usr/src/orion-binder/Module.symvers] Error 1
make[1]: Leaving directory '/usr/src/linux-headers-6.1.0-50-amd64'
")"
case "$out" in
  *"ERROR: modpost"*"undefined!"*) ok "the extractor returns modpost's own line, so the symbol is named" ;;
  *) bad "the extractor returned '$out' instead of modpost's line - make's Error 1 is not the cause" ;;
esac

out="$(extract_case quiet "make[1]: Entering directory '/usr/src/linux-headers-6.1.0-50-amd64'
make[1]: Leaving directory '/usr/src/linux-headers-6.1.0-50-amd64'
")"
case "$out" in
  "the extractor caught nothing"*"last 20 lines"*) ok "with nothing to match, the record says so and carries the log tail" ;;
  *) bad "with nothing to match, the extractor answered '$out' instead of saying it caught nothing" ;;
esac

# ---- the destructive path, where it costs nothing ----
# FAIL_MODE: none | broken (the binderfs build fails) | both (even the plain module fails)
run_case() {
  local mode="$1" d="$TMPROOT/case-$1"
  mkdir -p "$d/src" "$d/work"
  for f in binder.c binder_alloc.c binder_alloc.h binder_internal.h binder_trace.h; do
    printf '/* %s */\n' "$f" > "$d/src/$f"
  done
  # binderfs.c with the three lines this kernel does not export, in the shape the hook's edit expects.
  cat > "$d/src/binderfs.c" <<'EOC'
static int binderfs_binder_device_create(struct inode *inode, void __user *argp)
{
	bool use_reserve = (info->ipc_ns == &init_ipc_ns);
	return use_reserve;
}
static int binderfs_fill_super(struct super_block *sb, struct fs_context *fc)
{
	info->ipc_ns = get_ipc_ns(current->nsproxy->ipc_ns);
	return 0;
}
static void binderfs_put_super(struct super_block *sb)
{
	if (info && info->ipc_ns)
		put_ipc_ns(info->ipc_ns);
}
EOC
  : > "$d/build-log.txt"
  (
    set -u
    FAIL_MODE="$mode" CASE_DIR="$d"
    SRCDIR="$d/src"; WORK="$d/work"; KREL=6.1.0-50-amd64
    LOG="$d/build-log.txt"; STATE="$d/STATE"; ANDROID="$d"
    say() { :; }
    soft_fail() { printf 'SOFTFAIL: %s\n' "$*" > "$d/softfail"; exit 0; }
    # The compiler, as far as this fixture needs one: it fails when the Makefile it is given builds
    # binderfs.o and the case says the binderfs build is broken, and it produces the module otherwise.
    make() {
      local mk="$WORK/Makefile"
      if [ ! -f "$mk" ]; then printf 'make: *** No targets.  Stop.\n' > "$MKLOG"; return 2; fi
      if grep -q 'binderfs\.o' "$mk" && [ "$FAIL_MODE" = brokenlong ]; then
        {
          printf "make[1]: Entering directory '/usr/src/linux-headers-6.1.0-50-amd64'\n  MODPOST /usr/src/orion-binder/Module.symvers\n"
          printf 'ERROR: modpost: "binderfs_'
          head -c 900 /dev/zero | tr '\0' 'x'
          printf '_the_last_symbol_is_here" [/usr/src/orion-binder/binder_linux.ko] undefined!\n'
          printf "make[1]: *** [/usr/src/linux-headers-6.1.0-50-common/scripts/Makefile.modpost:127: /usr/src/orion-binder/Module.symvers] Error 1\n"
        } > "$MKLOG"
        return 2
      fi
      if grep -q 'binderfs\.o' "$mk" && [ "$FAIL_MODE" != none ]; then
        printf "make[1]: Entering directory '/usr/src/linux-headers-6.1.0-50-amd64'\n  CC [M]  /usr/src/orion-binder/binderfs.o\n/usr/src/orion-binder/binderfs.c:412:31: error: 'struct super_block' has no member named 's_user_ns'\nmake[2]: *** [scripts/Makefile.build:297: /usr/src/orion-binder/binderfs.o] Error 1\nmake[1]: Leaving directory '/usr/src/linux-headers-6.1.0-50-amd64'\n" > "$MKLOG"
        return 2
      fi
      if [ "$FAIL_MODE" = both ]; then
        printf "  LD [M]  /usr/src/orion-binder/binder_linux.ko\nld: binder_linux.o: undefined reference to \`binderfs_init'\nmake: *** [Makefile:12: modules] Error 1\n" > "$MKLOG"
        return 2
      fi
      : > "$MKLOG"; : > "$WORK/binder_linux.ko"; return 0
    }
    . "$REGION"
    {
      binderfs_version_lines
      printf 'binderfs_source=%s\n' "$BINDERFS_SOURCE"
      printf -- '--state--\n'
      binderfs_state_line
      printf -- '--module--\n'
      [ -f "$WORK/binder_linux.ko" ] && echo present || echo missing
      printf -- '--error-file--\n'
      cat "$ANDROID/BINDERFS-ERROR.txt" 2>/dev/null || echo "(none)"
    } > "$d/record"
  )
}

run_case none
want "$TMPROOT/case-none/record" "binderfs=built" "a module that builds with binderfs records binderfs=built"
wantnt "$TMPROOT/case-none/record" "binderfs_why=error" "and records no reason"
want "$TMPROOT/case-none/record" "present" "and the module is installed"
want "$TMPROOT/case-none/record" "binderfs_source=patched" "and the source edit is recorded, not hidden"
if grep -q -e 'get_ipc_ns(' -e 'put_ipc_ns(' -e '&init_ipc_ns' "$TMPROOT/case-none/src/binderfs.c"; then
  bad "binderfs.c still references a symbol this kernel does not export, so the module cannot link"
else
  ok "the three in-tree-only symbols are gone from binderfs.c"
fi

run_case broken
echo "---- the row a broken binderfs build writes ----"
cat "$TMPROOT/case-broken/record"
echo "-----------------------------------------------"
want "$TMPROOT/case-broken/record" "binderfs=not built" "a failed binderfs build records binderfs=not built"
want "$TMPROOT/case-broken/record" "no member named 's_user_ns'" "and carries the compiler's own words, not a summary"
want "$TMPROOT/case-broken/record" "binderfs unavailable:" "and STATE carries the same words beside its state line"
want "$TMPROOT/case-broken/record" "present" "AND THE MODULE IS STILL INSTALLED - the driver survives the failed experiment"
wantnt "$TMPROOT/case-broken/record" "binderfs.o" "the fallback's Makefile does not build binderfs.o"
if [ -f "$TMPROOT/case-broken/softfail" ]; then
  bad "the fallback called soft_fail and left the image without a driver anyway"
else
  ok "the fallback did not give up the module"
fi
want "$TMPROOT/case-broken/work/Makefile" "binder_linux-y := binder.o binder_alloc.o" "the fallback's Makefile keeps the driver's objects"
if [ -f "$TMPROOT/case-broken/src/binderfs.c" ]; then
  ok "the fallback leaves binderfs.c in the source tree, so the filesystem can be put back"
else
  bad "the fallback deleted binderfs.c"
fi

# A long line is the case that matters: the symbol is at the end of it.
run_case brokenlong
echo "---- the row when the compiler's line is long ----"
awk '/--error-file--/{f=1;next} f' "$TMPROOT/case-brokenlong/record" | cut -c1-60
echo "   ...error file length: $(awk '/--error-file--/{f=1;next} f' "$TMPROOT/case-brokenlong/record" | wc -c) bytes"
echo "------------------------------------------------"
if awk '/--error-file--/{f=1;next} f' "$TMPROOT/case-brokenlong/record" | grep -q "the_last_symbol_is_here"; then
  ok "a long compiler line reaches the row whole - the symbol at its end survives"
else
  bad "a long compiler line was cut before its end, so the symbol is lost"
fi

run_case both
echo "---- the row where even the plain module fails ----"
cat "$TMPROOT/case-both/softfail" 2>/dev/null || echo "(soft_fail was not called)"
echo "---------------------------------------------------"
want "$TMPROOT/case-both/softfail" "with binderfs or without it" "with no module either way, the hook says which build failed"
want "$TMPROOT/case-both/softfail" "undefined reference" "and quotes the second build's own words"
want "$TMPROOT/case-both/softfail" "no member named 's_user_ns'" "beside the first build's"

echo
if [ "$FAILS" -ne 0 ]; then
  echo "FAILED: $FAILS check(s). The binder module's fallback does not hold."
  exit 1
fi
echo "PASS: a failed binderfs build leaves the image its driver, records the compiler's own words in VERSION and STATE, and a module that cannot be built at all says which build failed and why"

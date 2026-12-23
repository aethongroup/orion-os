#!/bin/bash
# Build the proof APK: a permission-free Android app that says on screen and in logcat that
# it is running. Self-built, from the source beside this script - not downloaded, not a
# sample lifted from somewhere else.
#
# Needs an Android SDK (build-tools with aapt2/d8/apksigner/zipalign, and one platform's
# android.jar) and a JDK. Nothing is downloaded here.
#
#   JAVA_HOME=/path/to/jdk  ANDROID_SDK=/path/to/sdk  build/android-sample/build.sh [out.apk]
#
# Exit codes follow build/GATES.md: 0 built and measured, 1 failed, 3 could not build
# (no JDK, no build-tools, no android.jar - nothing is known about the APK from that run).
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="${1:-$HERE/ORION-Sample.apk}"
# --adaptive builds the second fixture: the same app with an adaptive (XML) icon, so the
# fallback path is measured against a real one rather than described.
MANIFEST="$HERE/AndroidManifest.xml"
RESDIR="$HERE/res"
if [ "${1:-}" = "--adaptive" ]; then
  OUT="$HERE/ORBIT-AdaptiveIcon.apk"; MANIFEST="$HERE/AndroidManifest.adaptive.xml"
  RESDIR="$HERE/res-adaptive"
fi

fail3() { echo "COULD NOT BUILD: $*" >&2; echo "This is not a pass: no APK was produced." >&2; exit 3; }
die()   { echo "FAILED: $*" >&2; exit 1; }

JAVA_HOME="${JAVA_HOME:-}"
if [ -z "$JAVA_HOME" ] || [ ! -x "$JAVA_HOME/bin/javac" ]; then
  fail3 "no JDK: set JAVA_HOME to a JDK with bin/javac"
fi
SDK="${ANDROID_SDK:-}"
if [ -z "$SDK" ] || [ ! -d "$SDK" ]; then
  fail3 "no Android SDK: set ANDROID_SDK to a directory holding build-tools and platforms"
fi

BT="$(ls -d "$SDK"/build-tools/*/ 2>/dev/null | sort -V | tail -1)"
[ -n "$BT" ] || fail3 "no build-tools under $SDK/build-tools"
PLATFORM_JAR="$(ls "$SDK"/platforms/*/android.jar 2>/dev/null | sort -V | tail -1)"
[ -n "$PLATFORM_JAR" ] || fail3 "no platforms/*/android.jar under $SDK"
for t in aapt2 d8 apksigner zipalign; do
  [ -x "$BT/$t" ] || fail3 "build-tools at $BT has no $t"
done
echo "jdk:      $JAVA_HOME"
echo "tools:    $BT"
echo "platform: $PLATFORM_JAR"

W="$(mktemp -d)"
trap 'rm -rf "$W"' EXIT
mkdir -p "$W/classes" "$W/dex" "$W/apk"

echo "== compile =="
"$JAVA_HOME/bin/javac" -nowarn -Xlint:-options --release 8 \
  -classpath "$PLATFORM_JAR" -d "$W/classes" \
  $(find "$HERE/src" -name '*.java') || die "javac"

echo "== dex =="
"$BT/d8" --release --min-api 21 --lib "$PLATFORM_JAR" \
  --output "$W/dex" $(find "$W/classes" -name '*.class') || die "d8"
[ -s "$W/dex/classes.dex" ] || die "d8 produced no classes.dex"

echo "== resources =="
RES_ARGS=()
# the icon is generated here, not checked in as a blob: make-icon.py writes the three densities
if [ "$RESDIR" = "$HERE/res" ]; then
  python3 "$HERE/make-icon.py" "$HERE/res" || die "make-icon.py"
fi
"$BT/aapt2" compile --dir "$RESDIR" -o "$W/res.zip" || die "aapt2 compile"
RES_ARGS=("$W/res.zip")

# A proof needs a package that cannot already be installed: an install of a package that is
# already there proves nothing about installing, and a run cannot tell it from a fresh one. So a
# build may name itself - ORION_SAMPLE_SUFFIX=r5099 makes dev.orion.sample.r5099 - and the
# activity is named in full in the manifest so the launcher entry survives the rename.
if [ -n "${ORION_SAMPLE_SUFFIX:-}" ]; then
  RENAMED="$W/AndroidManifest.xml"
  sed "s/package=\"dev.orion.sample\"/package=\"dev.orion.sample.${ORION_SAMPLE_SUFFIX}\"/" \
    "$MANIFEST" > "$RENAMED" || die "renaming the package"
  grep -q "package=\"dev.orion.sample.${ORION_SAMPLE_SUFFIX}\"" "$RENAMED" \
    || die "the package rename did not take: the manifest still names dev.orion.sample"
  MANIFEST="$RENAMED"
  echo "package: dev.orion.sample.${ORION_SAMPLE_SUFFIX}"
fi

echo "== link the manifest into a base APK =="
"$BT/aapt2" link -o "$W/apk/base.apk" -I "$PLATFORM_JAR" \
  --manifest "$MANIFEST" \
  --min-sdk-version 21 --target-sdk-version 33 "${RES_ARGS[@]}" || die "aapt2 link"

cp "$W/apk/base.apk" "$W/apk/unsigned.apk"
(cd "$W/dex" && zip -q -X "$W/apk/unsigned.apk" classes.dex) || die "adding classes.dex"

echo "== align and sign =="
"$BT/zipalign" -f 4 "$W/apk/unsigned.apk" "$W/apk/aligned.apk" || die "zipalign"
# The signing key is generated here and thrown away with the work directory. A keystore in the
# tree is a private key in a public repository: the ISO lane's no-keystores gate refuses a build
# that carries one, and it is right to. The APK is still signed and still verified in this same
# run, so "signed" remains something this script proves rather than claims - it is just not
# signed by a key anybody can keep.
KS="$W/sample.keystore"
"$JAVA_HOME/bin/keytool" -genkeypair -keystore "$KS" -storepass orionsample -keypass orionsample \
  -alias orion -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=ORBIT sample, O=DATUM" \
  >/dev/null 2>&1 || die "keytool"
"$BT/apksigner" sign --ks "$KS" --ks-pass pass:orionsample --key-pass pass:orionsample \
  --out "$OUT" "$W/apk/aligned.apk" || die "apksigner"
"$BT/apksigner" verify "$OUT" || die "the APK it just signed does not verify"

if ls "$HERE"/*.keystore "$HERE"/*.jks >/dev/null 2>&1; then
  die "a keystore was written into $HERE; the signing key is throwaway and belongs in the work directory"
fi

echo "== measure what was built =="
BADGING="$("$BT/aapt2" dump badging "$OUT" 2>/dev/null)"
PKG="$(printf '%s\n' "$BADGING" | sed -n "s/^package: name='\([^']*\)'.*/\1/p")"
ACT="$(printf '%s\n' "$BADGING" | sed -n "s/^launchable-activity: name='\([^']*\)'.*/\1/p")"
PERMS="$(printf '%s\n' "$BADGING" | grep -c '^uses-permission' || true)"
SIZE="$(stat -c%s "$OUT")"
SHA="$(sha256sum "$OUT" | cut -d' ' -f1)"
DEXSUM="$("$BT/dexdump" -f "$W/dex/classes.dex" 2>/dev/null | sed -n 's/^[[:space:]]*checksum[[:space:]]*: \([0-9a-fx]*\).*/\1/p' | head -1)"
[ -n "$PKG" ] || die "the built APK has no package name"
[ -n "$ACT" ] || die "the built APK has no launchable activity"
[ "$PERMS" = "0" ] || die "the built APK asks for $PERMS permission(s); this app must ask for none"
echo "APKSAMPLE package=$PKG activity=$ACT permissions=$PERMS bytes=$SIZE sha256=$SHA dex_checksum=${DEXSUM:-unread}"
echo "wrote $OUT"

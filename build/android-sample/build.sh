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

echo "== link the manifest into a base APK =="
"$BT/aapt2" link -o "$W/apk/base.apk" -I "$PLATFORM_JAR" \
  --manifest "$HERE/AndroidManifest.xml" \
  --min-sdk-version 21 --target-sdk-version 33 || die "aapt2 link"

cp "$W/apk/base.apk" "$W/apk/unsigned.apk"
(cd "$W/dex" && zip -q -X "$W/apk/unsigned.apk" classes.dex) || die "adding classes.dex"

echo "== align and sign =="
"$BT/zipalign" -f 4 "$W/apk/unsigned.apk" "$W/apk/aligned.apk" || die "zipalign"
# THE KEY IS THROWAWAY AND SO IS THE APK. This used to keep orion-sample.keystore in the tree, so every
# rebuild signed with the same one - a real reason for a product, and the wrong reason for a key committed to
# a public repository. The sample is built, installed and photographed inside one run; nothing updates over
# it afterwards. So the key is generated here, into the temporary directory that is removed with this script,
# and the signature changes with every build. tools/ci/no-keystores.sh refuses to let a key back into the tree.
KS="$W/orion-sample.keystore"
"$JAVA_HOME/bin/keytool" -genkeypair -keystore "$KS" -storepass orionsample -keypass orionsample \
  -alias orion -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=ORION sample, O=DATUM" \
  >/dev/null 2>&1 || die "keytool"
"$BT/apksigner" sign --ks "$KS" --ks-pass pass:orionsample --key-pass pass:orionsample \
  --out "$OUT" "$W/apk/aligned.apk" || die "apksigner"
"$BT/apksigner" verify "$OUT" || die "the APK it just signed does not verify"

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

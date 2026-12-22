#!/bin/bash
# Build the tiny package the proofs double-click.
#
# build/boot-test.sh opens /usr/share/orion/samples/orion-hello.deb with gdebi and then asks dpkg
# whether orion-hello is registered, and build/install-test.sh opens the same path from the shell's
# file list. The file was never in the tree: the samples directory carries the two APKs and nothing
# else, and nothing in this repository has ever built a .deb. So the row that exists to prove
# "double-clicking a .deb opens a graphical installer and installs it" has been measuring gdebi
# against a path that does not exist - run 50933423318 recorded gdebi-gtk ending in "Trace/breakpoint
# trap" and the claim as unproven, which reads like a gdebi defect and is a missing fixture.
#
# The package is built here, from text, at build time: no binary in git, and the name, version and
# payload are all visible in this file. It installs one command that prints one line, so "it
# installed" can be checked by running it as well as by dpkg -s.
#
# usage: bash build/make-sample-deb.sh <output-directory>
set -euo pipefail
OUT="${1:?usage: make-sample-deb.sh <output-directory>}"
NAME=orion-hello
VERSION=1.0
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

mkdir -p "$WORK/DEBIAN" "$WORK/usr/bin" "$WORK/usr/share/doc/$NAME"
cat > "$WORK/DEBIAN/control" <<EOF
Package: $NAME
Version: $VERSION
Section: utils
Priority: optional
Architecture: all
Maintainer: DATUM <hello@aethon.group>
Installed-Size: 12
Description: a sample package for ORBIT's proof
 The smallest package that can be double-clicked, installed and run, so that
 "a .deb opens a graphical installer and installs" is measured against a real
 package rather than against a path that may not exist.
EOF
cat > "$WORK/usr/bin/$NAME" <<'EOF'
#!/bin/sh
echo "orion-hello: this package is installed and this command runs"
EOF
chmod 0755 "$WORK/usr/bin/$NAME"
cat > "$WORK/usr/share/doc/$NAME/copyright" <<'EOF'
This package exists to be installed by a proof. It does nothing else.
EOF

mkdir -p "$OUT"
dpkg-deb --root-owner-group --build "$WORK" "$OUT/$NAME.deb" >/dev/null
echo "sample package: $OUT/$NAME.deb ($(stat -c%s "$OUT/$NAME.deb") bytes, $(dpkg-deb -f "$OUT/$NAME.deb" Package) $(dpkg-deb -f "$OUT/$NAME.deb" Version))"

#!/usr/bin/env zsh
set -eu

root=${0:A:h}
dist="$root/dist"
xpi="$dist/promote-bib.xpi"

mkdir -p "$dist"
rm -f "$xpi"

cd "$root"
zip -r "$xpi" manifest.json bootstrap.js content README.md >/dev/null
echo "$xpi"

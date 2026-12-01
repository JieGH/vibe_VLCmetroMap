#!/usr/bin/env bash
# Build the Capacitor APK (the web app packaged by Capacitor, from android/), sign it with the sideload key, and
# attach it to a GitHub release (for Obtainium / direct download).
# Usage: scripts/release-apk.sh [tag]   (default: the latest GitHub release); NO_UPLOAD=1 builds and signs only
# The sideload key lives outside the repo (~/.android/xarxa-sideload.*). Without it the script stops.
# It must stay different from the Play upload key and must never change, or installed copies cannot update.
set -euo pipefail
cd "$(dirname "$0")/.."

export JAVA_HOME=${JAVA_HOME:-/opt/homebrew/opt/openjdk@21}
export ANDROID_HOME=${ANDROID_HOME:-/opt/homebrew/share/android-commandlinetools}
export PATH=$JAVA_HOME/bin:$PATH

KS=~/.android/xarxa-sideload.jks
PASS_FILE=~/.android/xarxa-sideload.pass
if [ ! -f "$KS" ] || [ ! -f "$PASS_FILE" ]; then
  echo "Missing $KS or $PASS_FILE. Restore them from the backup: a new key would stop installed copies from updating." >&2
  exit 1
fi

# The web build, copied into the Capacitor project, so the APK carries the current app.
npm run build
npx cap sync android

VERSION=$(sed -n 's/^versionName=//p' android/version.properties)
TAG=${1:-$(gh release view --json tagName -q .tagName)}

# Unsigned (-Psideload): the Play upload key is not needed, the sideload key signs below.
(cd android && ./gradlew assembleRelease -Psideload)
SRC=android/app/build/outputs/apk/release/app-release-unsigned.apk
mkdir -p android/build
OUT="android/build/Xarxa-v$VERSION-capacitor.apk"
STABLE="android/build/Xarxa-capacitor.apk" # the name the README and the website link to, via releases/latest/download/
APKSIGNER=$(ls "$ANDROID_HOME"/build-tools/*/apksigner | sort -V | tail -1)
# apksigner reads one line per file, so pass the shared password via env, not file: twice
SIDELOAD_PASS=$(cat "$PASS_FILE") "$APKSIGNER" sign --ks "$KS" --ks-key-alias xarxa-sideload \
  --ks-pass env:SIDELOAD_PASS --key-pass env:SIDELOAD_PASS --out "$OUT" "$SRC"
"$APKSIGNER" verify --print-certs "$OUT" | head -3

cp "$OUT" "$STABLE"
if [ -n "${NO_UPLOAD:-}" ]; then echo "Built $OUT (NO_UPLOAD set, nothing uploaded)"; exit 0; fi
gh release upload "$TAG" "$OUT" "$STABLE" --clobber
echo "Attached $(basename "$OUT") and $(basename "$STABLE") to $TAG"

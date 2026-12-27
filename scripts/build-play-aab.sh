#!/usr/bin/env bash
# Build the signed bundle for Google Play: android/build/Xarxa-v<version>-play.aab. Nothing is uploaded.
# It differs from the GitHub APK in two ways: the package id Play knows, and no update check against GitHub.
# Signs with the Play upload key named in android/keystore.properties. UNSIGNED=1 builds without it (a check only).
set -euo pipefail
cd "$(dirname "$0")/.."
export JAVA_HOME=${JAVA_HOME:-/opt/homebrew/opt/openjdk@21}
export ANDROID_HOME=${ANDROID_HOME:-/opt/homebrew/share/android-commandlinetools}

VITE_PLAY=1 npm run build
(cd android && ./gradlew bundleRelease -Pplay ${UNSIGNED:+-Psideload})
VERSION=$(sed -n 's/^versionName=//p' android/version.properties)
OUT="android/build/Xarxa-v$VERSION-play${UNSIGNED:+-unsigned}.aab"
mkdir -p android/build
cp android/app/build/outputs/bundle/release/app-release.aab "$OUT"
[ -n "${UNSIGNED:-}" ] || "$JAVA_HOME/bin/jarsigner" -verify "$OUT" | grep -q 'jar verified'
echo "Built $OUT"

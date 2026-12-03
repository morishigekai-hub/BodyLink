#!/bin/sh
# Compiles the app's Android code against small stand-ins for the Android, MediaPipe and webcam-library classes it
# uses (tests/android-stubs, written from their real signatures): typos, wrong types and missing imports show up here
# in seconds, before the real build. (The real build on GitHub is the final word.)
set -e
cd "$(dirname "$0")/../.."
rm -rf build/stubcheck && mkdir -p build/stubcheck
javac --release 17 -Xlint:all -Xlint:-serial -Werror -d build/stubcheck $(find tests/android-stubs -name "*.java") \
  android/app/src/main/java/com/bodylink/app/*.java android/app/src/main/java/com/bodylink/app/core/*.java
echo "android code: compiles against the stand-ins"

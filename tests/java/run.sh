#!/bin/sh
# Compiles the app's pure-Java parts (as Java 8, the most Android 8 phones take) and runs their checks.
set -e
cd "$(dirname "$0")/../.."
rm -rf build/java && mkdir -p build/java
javac --release 8 -Xlint:-options -d build/java android/app/src/main/java/com/bodylink/app/core/*.java
javac -cp build/java -d build/java tests/java/*.java
java -cp build/java CoreTest .

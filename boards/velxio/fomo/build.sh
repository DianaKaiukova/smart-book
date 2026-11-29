#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
if ! command -v arduino-cli >/dev/null; then
  echo 'Install Arduino CLI first: brew install arduino-cli' >&2; exit 1
fi
if [[ $# -lt 1 ]]; then echo 'Usage: bash build.sh /path/to/EdgeImpulse-library.zip [reference|optimized]' >&2; exit 1; fi
model_zip="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
mode="${2:-reference}"
case "$mode" in
  reference) flags='-DEI_CLASSIFIER_TFLITE_ENABLE_ESP_NN=0';;
  optimized) flags='';;
  *) echo 'Mode must be reference or optimized' >&2; exit 1;;
esac
mkdir -p libraries build
unzip -oq "$model_zip" -d libraries
lib="$PWD/libraries/Person_detection_FOMO_inferencing"
test -f "$lib/src/Person_detection_FOMO_inferencing.h"
index=https://espressif.github.io/arduino-esp32/package_esp32_index.json
if ! arduino-cli core list | grep -Eq '^esp32:esp32[[:space:]]+3\.3\.10([[:space:]]|$)'; then
  arduino-cli core update-index --additional-urls "$index"
  arduino-cli core install esp32:esp32@3.3.10 --additional-urls "$index"
fi
arduino-cli compile \
  --fqbn 'esp32:esp32:XIAO_ESP32S3:PSRAM=opi,CDCOnBoot=default' \
  --library "$lib" \
  --build-property "compiler.cpp.extra_flags=$flags" \
  --build-property "compiler.c.extra_flags=$flags" \
  --build-path "$PWD/build/$mode" \
  --export-binaries SmartBookFOMO
find "$PWD/build/$mode" "$PWD/SmartBookFOMO/build" -name '*.merged.bin' -print 2>/dev/null || true

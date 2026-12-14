#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

run_idf() {
  if command -v idf.py >/dev/null 2>&1; then
    bash -c "$1"
  elif command -v docker >/dev/null 2>&1; then
    docker run --rm \
      -v "$PWD:/project" \
      -v velxio-idf-cache:/root/.cache \
      -w /project \
      espressif/idf:v5.5.4 \
      bash -c "$1"
  else
    echo "Install ESP-IDF 5.5.4 or start Docker Desktop first." >&2
    exit 1
  fi
}

# Fetch managed components before patching esp-dl, then rebuild with PIE SIMD disabled for Velxio.
run_idf '
  set -euo pipefail
  if [[ ! -d managed_components/espressif__esp-dl ]]; then
    idf.py set-target esp32s3 || true
  fi
  espdl="managed_components/espressif__esp-dl"
  if ! grep -q "ESPDL_DISABLE_PIE" "$espdl/Kconfig"; then
    patch -p1 -d "$espdl" < esp-dl-no-pie.patch
  fi
  if [[ ! -f sdkconfig ]] || ! grep -q "^CONFIG_ESPDL_DISABLE_PIE=y$" sdkconfig; then
    rm -f sdkconfig
    idf.py set-target esp32s3
  fi
  idf.py build
  (cd build && esptool.py --chip esp32s3 merge_bin -o smartbook_velxio.merged.bin --fill-flash-size 8MB @flash_args)
'

echo "Merged firmware: $PWD/build/smartbook_velxio.merged.bin"

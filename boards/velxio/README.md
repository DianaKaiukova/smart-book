# Velxio XIAO ESP32S3 Sense

Use the XIAO ESP32S3 Sense ESP-IDF environment (ESP-IDF 5.5.4, 8 MB flash, octal PSRAM).
Velxio's `XIAO ESP32S3 Sense` browser emulator (`Esp32S3JsBridge`) does not implement ESP32-S3 PIE/TIE728 SIMD (`ee.*`) instructions (which it surfaces in the UI as a `"cache error (IDF incompatibility)"` banner). `sdkconfig.defaults` therefore enables `CONFIG_ESPDL_DISABLE_PIE=y` and `esp-dl-no-pie.patch` routes `esp-dl` through pure-C fallback kernels while unpacking S3 Conv filters (standard and depthwise) and S3-packed MatMul tensors at runtime.

## Build & flash in Velxio

Build the merged 8 MB firmware image using local ESP-IDF 5.5.4 or Docker (`espressif/idf:v5.5.4`):

```bash
bash boards/velxio/build.sh
```

Then in Velxio (`XIAO ESP32S3 Sense`):
1. Use **File → Upload firmware** (or **Flash**) and select `boards/velxio/build/smartbook_velxio.merged.bin`.
2. Enable **Camera** and **Mic** (with Mic off the simulator can produce a test tone), open **Serial** (`115200 baud`), and click **Run**.
3. Wait ~50 s for the first pure-C YOLO11n inference frame (`Inference: ... ms`) and `SMARTBOOK_VELXIO` observation line.

Audio and images stay inside the simulator. Each `SMARTBOOK_VELXIO` serial line contains one observation for `N.0.56`.

## Relay to SmartBook

Start SmartBook with `OCCUPANCY_SOURCE=board` and a private `OCCUPANCY_INGEST_KEY`. Run `python3 boards/velxio/forward.py` with that key in its environment. Paste a fresh complete simulator line and press Enter to verify HTTP 202. If your runner exposes serial stdout, pipe its live output into the same command. An automatic serial stream from the hosted browser editor is unverified.

Exercise an empty scene with a bottle, then a person with a backpack, then the backpack after departure. Use a checked-in booking ending before departure to test the existing reminder. Increase mic input level and check the dBFS on room detail. Detection accuracy, emulator latency and hosted build support need to be measured in Velxio before using the scenario as a live demo.

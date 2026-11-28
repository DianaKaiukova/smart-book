# Velxio XIAO ESP32S3 Sense

Use the XIAO ESP32S3 Sense ESP-IDF environment. Import this project with its
main directory, sdkconfig.defaults and partitions.csv. Target esp32s3 with
ESP-IDF 5.5.4. The build needs the Espressif component registry and model files.
Enable the Velxio Camera and Mic inputs. With Mic off the simulator can
produce a test tone. Keep the detector model in flash, with octal PSRAM enabled.

The firmware computes person count, supported item classes and a short-window
DC-removed RMS level in dBFS. Digital silence is floored at -120 dBFS. Absolute
room SPL would require calibration against a reference sound level meter.
Audio and images stay inside the simulator. Each SMARTBOOK_VELXIO serial line
contains one observation for N.0.56.

Start the camera branch of SmartBook with OCCUPANCY_SOURCE=board and a private
ingest key. Run python3 boards/velxio/forward.py with that key in its environment.
Paste a fresh complete simulator line and press Enter to verify HTTP 202. If
your runner exposes serial stdout, pipe its live output into the same command.
An automatic serial stream from the hosted browser editor is unverified.

Exercise an empty scene with a bottle, then a person with a backpack, then the
backpack after departure. Use a checked-in booking ending before departure to
test the existing reminder. Increase mic input level and check the dBFS on
room detail. Detection accuracy, emulator latency and hosted build support
need to be measured in Velxio before using the scenario as a live demo.

# Direct E84 connection test

Use a running SmartBook instance that includes the /api/board route, a seeded
room, a private OCCUPANCY_INGEST_KEY and an HTTPS hostname reachable from the
board's Wi-Fi. A remote board cannot connect to your Mac's localhost. For live
occupancy use a single long-running SmartBook process (room signals currently
live in process memory). The probe can also run while the simulator is active.

1. Import Infineon's [E84 Wi-Fi HTTPS Client](https://github.com/Infineon/mtb-example-psoc-edge-wifi-https-client/tree/b0076c6b5ac9186f1cb68f3b0da7c8224c14d1cf)
   for KIT_PSE84_EVAL_EPC2 in ModusToolbox. This is a connectivity firmware image.
2. From the example project root apply `git apply /path/to/https-probe.patch`.
   Copy smartbook_client.h into proj_cm33_ns/source. Copy smartbook_config.example.h
   there as smartbook_config.h and enter the hostname (no scheme or path), ingest key
   and room ID. Keep the configured file private.
3. In secure_http_client.h configure the lab-provided network SSID, password and
   security type. In secure_keys.h set keySERVER_ROOTCA_PEM to the trusted root CA
   for your HTTPS hostname. Leave TLS verification enabled.
4. Build and program the project using the example's ModusToolbox instructions.
   On boot it sends one authenticated probe over Wi-Fi. In the board console
   look for HTTP 200 and JSON containing connected=true and the room ID.
   Reset to repeat. A probe never checks anyone in.
5. HTTP 401 means key mismatch, 422 an unknown room, and 503 a missing server
   key. A transport error before an HTTP status calls for checking Wi-Fi,
   hostname resolution, port 443 and the TLS CA.

## Live observations

Set OCCUPANCY_SOURCE=board on the app and restart it. The observation endpoint
uses server receive time. From a networking task with a connected TLS client,
call smartbook_people(client, people) for fresh inference results, repeating
while frames arrive (e.g. every 5 seconds). Reconnect after transport errors.
Keep inference and blocking network I/O on separate tasks. Infineon's HTTPS
example runs networking on CM33; the vision example runs inference on CM55.
Combining those projects requires passing the fresh result between cores.
The probe firmware itself does not run the vision model.

An item-capable firmware can send this body to POST /api/board with the same
key and Content-Type application/json. Use only freshly observed labels.
Omit items for a person-only model.

    {"kind":"observation","roomId":"N.0.56","peopleCount":0,"items":["laptop"]}

A successful observation returns HTTP 202. Check the room detail while the
signal is fresh. The existing authenticated booking and reminder logic uses it.

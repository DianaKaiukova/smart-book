# E84 camera and SmartBook integration

Start with the end-of-booking reminder demo below. The challenge does not require a lab PC.
The following serial bridge instructions are optional and assume access to a serial host.

## Optional serial bridge — PSOC Edge E84 (Infineon Live Lab)

Connects the real board to the deployed SmartBook app as the live occupancy
source, replacing the simulator. The board detects whether a room is occupied;
[`bridge.py`](bridge.py) forwards that to `POST /api/occupancy`.

> **What we actually used in the demo:** in the Infineon Live Lab the KitProg3
> USB-UART (here **COM5**) is held exclusively by the platform (it feeds the lab's
> own Console panel), so a second reader like Tera Term or `bridge.py`'s pyserial
> **cannot open the port** ("Access denied"). We therefore ran
> [`presence_control.py`](presence_control.py) — an operator relay that POSTs the
> board's detection to `/api/occupancy` over HTTPS (no serial port needed):
> `python presence_control.py <OCCUPANCY_INGEST_KEY> [ROOM_ID]`, then press ENTER
> to toggle occupied/empty as the board detects you. The bridge below is for
> environments where the serial port *is* readable.

**Deployed app:** https://smart-book-bxu8.vercel.app
**Live Lab:** https://infineon-live-lab.tenxerlabs.com/app/psoc-edge-e84 (myInfineon login)

## Architecture

```
PSOC Edge E84  --UART/printf-->  Tera Term (COM5 @ 115200)
   (vision firmware, lab webcam)        |
                                        v
                         bridge.py (on the Live Lab remote PC)
                                        |  HTTPS POST + x-occupancy-key
                                        v
                 https://smart-book-bxu8.vercel.app/api/occupancy
                                        |
                                        v
                        SmartBook live map / ghost + squatter logic
```

**Path A (this bridge, reliable):** firmware prints presence on UART → Python
bridge on the lab PC reads it → POSTs to the app.
**Path B (stretch, best "use of the board"):** modify a Wi-Fi example
(`wifi-secure-tcp-client` / HTTPS) so the **board itself** POSTs to
`/api/occupancy`. Same payload and header as below.

## Known from the docs (no need to rediscover in-session)

- **Serial:** Tera Term on the remote PC, **"KitProg3 USB-UART", 115200 8N1** — the
  port number varies per lab PC (we saw **COM5**, not the docs' COM4). Note the lab
  platform usually holds this port, so see the relay note above.
- **Presence firmware:** `ml-deepcraft-deploy-vision` (uses the lab webcam) — run
  it from ModusToolbox Project Creator. `ml-face-id` / `rock-paper-scissors-game`
  cover Face ID / gesture for the door-assistant stretch (S5).
- **Getting the bridge onto the PC:** the Developer Workspace **File Upload/Import**
  drops files into `C:\Users\DELL\AppData\Local\Programs\Imagimob Studio\USER_UPLOADED_FILE\`.
- **Python** is available on the remote PC (bundled with ModusToolbox / VS Code).
- **Network:** the remote PC has internet (Project Creator downloads libraries),
  and a phone is wired in to test the board's Wi-Fi.

### The one thing to verify in-session
Can the remote PC reach **our** app? Open https://smart-book-bxu8.vercel.app in the
remote PC's browser (or `curl` it). If yes → Path A works as-is.

## The ingest contract (what bridge.py sends)

`POST /api/occupancy`
Header: `x-occupancy-key: <OCCUPANCY_INGEST_KEY>` (the value set in Vercel)
Body (one event, or an array of up to 200):

```json
{
  "roomId": "N.0.15",
  "occupied": true,
  "source": "board",
  "ts": "2026-11-28T20:15:03+00:00",
  "peopleCount": 2,      // optional
  "confidence": 0.94     // optional (0..1)
}
```

`roomId` must be a **seeded** room (e.g. `N.0.15`, the ghost-demo room).
Success → `202 {accepted, unknownRooms}`. Bad key → `401`. Unknown room → `422`.

## Session runbook

1. **Reach check** — open the app URL in the remote PC's browser. ✅ → continue.
2. **Run presence firmware** — in ModusToolbox, create + program
   `ml-deepcraft-deploy-vision` on `KIT_PSE84_EVAL_EPC2`. Open **Tera Term** on
   **COM5 @ 115200** (if the platform isn't already holding the port).
3. **Capture the real output** — wave at / step in front of the webcam vs. clear
   it. Copy ~20–40 lines for present and absent to tune the parser against.
4. **Tune the parser** — edit `parse_presence()` in [`bridge.py`](bridge.py) so it
   matches what the firmware actually prints (the defaults catch common wordings
   like "person", "people: N", "no detection").
5. **Upload + run the bridge** on the remote PC:
   ```bat
   pip install pyserial
   set SMARTBOOK_URL=https://smart-book-bxu8.vercel.app
   set OCCUPANCY_INGEST_KEY=<the value from Vercel>
   set ROOM_ID=N.0.15
   python bridge.py
   ```
   (No pyserial? `python bridge.py --logfile <teraterm.log>` tails a Tera Term log.)
6. **Switch the app to the board** — in Vercel, set `OCCUPANCY_SOURCE=board` and
   redeploy. The live map now reflects the real board; N.0.15 flips Free⇄Occupied
   as people appear, driving the ghost / auto-check-in / squatter logic.
7. **Rehearse** the full demo 2–3× and record a backup video.

## Files

- [`presence_control.py`](presence_control.py) — operator relay (ENTER toggles presence → `/api/occupancy`); what we used in the demo. Stdlib only.
- [`bridge.py`](bridge.py) — serial/log → `/api/occupancy` bridge (stdlib HTTP; pyserial only for live serial), for when the serial port is readable.

## E84 camera observations

Start from Infineon's [AI Hub vision example](https://github.com/Infineon/mtb-example-psoc-edge-ml-aihub-deploy-vision)
and its E84 person detector. Add `camera_observation.h` to the CM55 application.
In the successful frame inference callback, count accepted person detections and call
`smartbook_camera_observation(people, false, false)`. Skip frames on capture or inference errors.
Only set the second argument to true with weights that actually evaluate belongings.
The third argument reports whether a supported item was detected in that frame.
The firmware integration and weights must be built and validated in ModusToolbox.

Run `python bridge.py --camera` on the lab PC using the serial port and ingest settings above.
For a replay, append these lines to the tailed log, repeating each line three times:

    SMARTBOOK_CAMERA 1 unknown
    SMARTBOOK_CAMERA 0 yes
    SMARTBOOK_CAMERA 0 no

The latter two observations exercise a future item-capable model. Only people trigger
occupancy and automatic check-in. Fresh item observations appear on room details.

### End-of-booking reminder demo

Run SmartBook with the simulator and seeded demo holder. Open the floor view as
the demo holder, with N.0.56 available for the scripted one-minute booking.
On simulator start the room contains a bottle. At 10 seconds a student enters
with a laptop. At 75 seconds the student leaves. SmartBookBot alerts the
checked-in booking holder about the laptop. The alert is marked simulated.
This scenario runs inside SmartBook and requires no lab PC.

The occupancy API also accepts an optional `items` array of observed labels:
backpack, laptop, handbag, suitcase, umbrella and bottle. Omit it when the
sensor cannot identify objects. Empty means the detector evaluated the scene
and found none of its supported objects. The E84 person-only model supplies
presence only. Direct E84-to-server transport and on-device item classification
still require integration and a board session.

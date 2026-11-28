# Operator relay: the board detects presence (webcam vision demo); you toggle here.
# Press ENTER to flip occupied/empty for the room. Ctrl+C to quit.
# Run:  python presence_control.py <OCCUPANCY_INGEST_KEY> [ROOM_ID]
import json, datetime, urllib.request, os, sys

URL = os.environ.get("SMARTBOOK_URL", "https://smart-book-bxu8.vercel.app")
KEY = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("OCCUPANCY_INGEST_KEY", "")
ROOM = sys.argv[2] if len(sys.argv) > 2 else os.environ.get("ROOM_ID", "N.0.15")


def post(occ):
    body = json.dumps({
        "roomId": ROOM, "occupied": occ, "source": "board",
        "ts": datetime.datetime.now(datetime.timezone.utc).isoformat(),
    }).encode()
    req = urllib.request.Request(
        URL + "/api/occupancy", data=body, method="POST",
        headers={"Content-Type": "application/json", "x-occupancy-key": KEY},
    )
    try:
        print(("OCCUPIED" if occ else "empty"), "->", urllib.request.urlopen(req, timeout=10).status)
    except Exception as e:
        print("error:", e)


if not KEY:
    sys.exit("Pass the ingest key: python presence_control.py <KEY>")
print(ROOM + ": press ENTER to toggle occupied/empty  (Ctrl+C to quit)")
occ = False
post(occ)
while True:
    try:
        input()
    except (EOFError, KeyboardInterrupt):
        break
    occ = not occ
    post(occ)

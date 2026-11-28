"""Forward fresh SMARTBOOK_VELXIO lines from stdin to a local SmartBook instance."""
import json
import os
import sys
import urllib.error
import urllib.request

url = os.environ.get("SMARTBOOK_URL", "http://localhost:3000").rstrip("/") + "/api/board"
key = os.environ.get("OCCUPANCY_INGEST_KEY")
if not key:
    sys.exit("Set OCCUPANCY_INGEST_KEY to the key configured in SmartBook.")
for line in sys.stdin:
    prefix, marker, payload = line.partition("SMARTBOOK_VELXIO ")
    if not marker:
        continue
    try:
        observation = json.loads(payload)
        if observation.get("kind") != "observation":
            continue
        request = urllib.request.Request(url, data=json.dumps(observation).encode(),
            headers={"Content-Type": "application/json", "x-occupancy-key": key})
        with urllib.request.urlopen(request, timeout=4) as response:
            print(f"SmartBook HTTP {response.status}", flush=True)
    except (ValueError, AttributeError, OSError) as error:
        print(f"Observation failed: {error}", file=sys.stderr)

#!/usr/bin/env python3
"""
SmartBook demo driver — replay the scripted occupancy scenario to a running
SmartBook over its /api/occupancy ingest.

This makes the deployed floor view come alive with no board and no background
simulator: it POSTs OccupancyEvents exactly like the real PSOC Edge bridge does,
so a judge opening the live URL sees live sensing plus the booked-but-empty
reclaim loop (ghost release, auto check-in, squatter).

Why this exists: on Vercel the in-app simulator (a setInterval loop) cannot keep
running between requests, so OCCUPANCY_SOURCE=sim goes stale. Driving the real
ingest endpoint from here sidesteps that, using the same path the board uses.

Usage:
    export OCCUPANCY_INGEST_KEY=...          # the same value set in Vercel
    python3 boards/sim/drive.py              # posts to the live site every few seconds
    python3 boards/sim/drive.py --url http://localhost:3011 --key testkey
    python3 boards/sim/drive.py --dry-run    # print what would be sent, post nothing

Run boards/sim/seed-demo-bookings.cjs once beforehand so the ghost and
auto-check-in rooms have bookings. Ctrl+C to stop; the floor goes "offline"
about 60 s after the last post (SIGNAL_STALE_AFTER_SECONDS).
"""

from __future__ import annotations

import argparse
import json
import os
import random
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone

DEFAULT_URL = os.environ.get("SMARTBOOK_URL", "https://smart-book-bxu8.vercel.app")

# Every seeded room, so the whole floor shows a live sensor rather than "No sensor".
ROOMS = [
    "N.0.07", "N.0.14a", "N.0.15", "N.0.16", "N.0.18", "N.0.27", "N.0.41a", "N.0.42",
    "N.0.43", "N.0.44", "N.0.45", "N.0.54", "N.0.55a", "N.0.56", "N.0.67",
    "N.1.02a", "N.1.04", "N.1.12", "N.1.25", "N.1.31a", "N.1.42", "N.1.43", "N.1.44",
    "N.1.45", "N.1.51a", "N.1.71",
    "N.2.00", "N.2.01", "N.2.08", "N.2.22a", "N.2.35", "N.2.38", "N.2.57", "N.2.57a",
]

# Mirrors lib/occupancy/sim-source.ts so the deployed demo matches the local one.
NOISE_BASELINE_DB = {
    "N.0.07": 48, "N.0.14a": 38, "N.0.42": 55, "N.0.43": 66, "N.0.45": 58, "N.0.54": 33,
    "N.0.56": 40, "N.1.04": 52, "N.1.12": 45, "N.1.43": 62, "N.1.45": 31, "N.1.71": 47,
    "N.2.08": 36, "N.2.35": 60, "N.2.38": 39,
}
DEFAULT_BASELINE_DB = 42
OCCUPIED_NOISE_BOOST_DB = 9


def presence(room: str, t: float) -> bool:
    """The scripted scenario, as a function of seconds into the cycle."""
    if room == "N.0.56":
        return 10 <= t < 75          # student present, then leaves a laptop behind
    if room == "N.0.27":
        return True                  # booked and in use
    if room == "N.0.15":
        return False                 # booked, holder never shows -> ghost booking
    if room == "N.0.18":
        return t >= 25               # booked, holder walks in at +25s -> auto check-in
    if room == "N.0.44":
        return t >= 10               # unbooked, someone walks in at +10s -> squatter
    return False                     # every other room: sensing, empty


def people_count(room: str) -> int:
    return 1 + (ord(room[-1]) % 3)


def belongings_for_N0056(t: float) -> list[str]:
    if t < 10:
        return ["bottle"]
    if t < 75:
        return ["bottle", "laptop"]
    return ["laptop"]                # person gone, laptop left behind


def build_events(t: float, noise_state: dict[str, float]) -> list[dict]:
    now = datetime.now(timezone.utc).isoformat()
    events = []
    for room in ROOMS:
        occupied = presence(room, t)
        baseline = NOISE_BASELINE_DB.get(room, DEFAULT_BASELINE_DB) + (OCCUPIED_NOISE_BOOST_DB if occupied else 0)
        current = noise_state.get(room, baseline)
        nxt = current + (baseline - current) * 0.3 + (random.random() - 0.5) * 4
        nxt = round(min(max(nxt, 25), 95), 1)
        noise_state[room] = nxt

        event = {
            "roomId": room,
            "occupied": occupied,
            "source": "board",
            "ts": now,
            "peopleCount": people_count(room) if occupied else 0,
            "noiseDb": nxt,
            "confidence": 0.95,
        }
        if room == "N.0.56":
            event["items"] = belongings_for_N0056(t)
            event["belongingsVisible"] = True
        events.append(event)
    return events


def post(url: str, key: str, events: list[dict]) -> str:
    body = json.dumps(events).encode("utf-8")
    headers = {"Content-Type": "application/json"}
    if key:
        headers["x-occupancy-key"] = key
    request = urllib.request.Request(url.rstrip("/") + "/api/occupancy", data=body, method="POST", headers=headers)
    try:
        with urllib.request.urlopen(request, timeout=15) as response:
            return f"{response.status} {response.read().decode('utf-8', 'replace')}"
    except urllib.error.HTTPError as error:
        return f"HTTP {error.code}: {error.read().decode('utf-8', 'replace')}"
    except urllib.error.URLError as error:
        return f"network error: {error.reason}"


def main() -> None:
    parser = argparse.ArgumentParser(description="Replay the SmartBook occupancy scenario to /api/occupancy")
    parser.add_argument("--url", default=DEFAULT_URL, help="SmartBook base URL")
    parser.add_argument("--key", default=os.environ.get("OCCUPANCY_INGEST_KEY", ""), help="OCCUPANCY_INGEST_KEY")
    parser.add_argument("--tick", type=float, default=3.0, help="Seconds between posts (default 3)")
    parser.add_argument("--cycle", type=float, default=150.0, help="Scenario loop length in seconds (default 150)")
    parser.add_argument("--dry-run", action="store_true", help="Print the batch instead of posting")
    args = parser.parse_args()

    if not args.dry_run and not args.key and "localhost" not in args.url and "127.0.0.1" not in args.url:
        print("WARNING: no --key / OCCUPANCY_INGEST_KEY set; a live site will reject posts with 401.", file=sys.stderr)

    print(f"Driving {args.url}/api/occupancy  ({len(ROOMS)} rooms, cycle {args.cycle:.0f}s, every {args.tick:.0f}s)")
    print("Ctrl+C to stop.\n")
    noise_state: dict[str, float] = {}
    started = time.monotonic()
    try:
        while True:
            t = (time.monotonic() - started) % args.cycle
            events = build_events(t, noise_state)
            occupied = sum(1 for e in events if e["occupied"])
            if args.dry_run:
                print(f"[t={t:5.0f}s] {occupied}/{len(events)} occupied  (dry-run, not sent)")
                print(json.dumps(events[:6], indent=2))
            else:
                result = post(args.url, args.key, events)
                print(f"[t={t:5.0f}s] {occupied}/{len(events)} occupied -> {result}")
            time.sleep(args.tick)
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()

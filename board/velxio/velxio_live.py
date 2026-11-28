#!/usr/bin/env python3
"""Relay fresh Velxio serial observations to a local SmartBook server."""
import argparse
import json
import os
import sys
import time
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError

MARKER = 'SMARTBOOK_VELXIO '
URL = 'https://velxio.dev/xiao-esp32s3-sense-simulator/'


def complete_lines(text):
    return text.replace('\r\n', '\n').split('\n')[:-1]


def new_lines(old, current):
    # Normal append, or a rolling window with an overlapping suffix.
    if len(current) >= len(old) and current[:len(old)] == old:
        return current[len(old):]
    for n in range(min(len(old), len(current)), 0, -1):
        if old[-n:] == current[:n]:
            return current[n:]
    # Cleared/replaced monitor: establish a new baseline, don't replay history.
    return []


def newest_observation(lines, room):
    for line in reversed(lines):
        if MARKER not in line:
            continue
        try:
            packet = json.loads(line.split(MARKER, 1)[1].strip())
            count = packet['peopleCount']
            if packet.get('kind') != 'observation' or type(count) is not int or not 0 <= count <= 500:
                continue
            # Person-only model: do not send items=[] or pretend to measure sound.
            return {'kind': 'observation', 'roomId': room, 'peopleCount': count}
        except (ValueError, KeyError, TypeError, AttributeError):
            continue
    return None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--room', required=True, help='SmartBook room ID, e.g. N.0.56')
    parser.add_argument('--url', default=URL, help='Velxio editor URL')
    parser.add_argument('--profile', default=str(Path.home() / '.smartbook-velxio-browser'))
    args = parser.parse_args()
    key = os.environ.get('OCCUPANCY_INGEST_KEY')
    if not key:
        sys.exit('Set OCCUPANCY_INGEST_KEY to the key used by your SmartBook server.')
    endpoint = os.environ.get('SMARTBOOK_URL', 'http://localhost:3000').rstrip('/') + '/api/board'
    from playwright.sync_api import sync_playwright, Error
    with sync_playwright() as pw:
        # Isolated persistent Chrome profile; does not access your everyday browsing data.
        context = pw.chromium.launch_persistent_context(args.profile, channel='chrome', headless=False)
        try:
            page = next((p for p in context.pages if 'velxio.dev' in p.url), None)
            if page is None:
                page = context.pages[0] if context.pages else context.new_page()
                page.goto(args.url, wait_until='domcontentloaded')
            print(f'Watching for fresh observations → {args.room} at {endpoint}', flush=True)
            print('In this Chrome window, load your working firmware, enable webcam and open the serial monitor. Keep the tab visible. Ctrl+C stops forwarding.', flush=True)
            old = None
            while not page.is_closed():
                try:
                    # ESP32 serial monitor is a <pre> in Velxio's public source.
                    candidates = page.locator('pre:visible').all_text_contents()
                    text = next((s for s in candidates if MARKER in s), None)
                except Error:
                    old = None
                    time.sleep(0.5)
                    continue
                if text is None:
                    old = None
                else:
                    lines = complete_lines(text)
                    if old is None:
                        print('Serial monitor detected. Waiting for a new reading...', flush=True)
                    else:
                        packet = newest_observation(new_lines(old, lines), args.room)
                        if packet is not None:
                            req = Request(endpoint, data=json.dumps(packet).encode(), headers={'Content-Type': 'application/json', 'x-occupancy-key': key}, method='POST')
                            try:
                                with urlopen(req, timeout=4) as response:
                                    print(f'{args.room}: {packet["peopleCount"]} people | HTTP {response.status}', flush=True)
                            except HTTPError as exc:
                                print(f'HTTP {exc.code}: {exc.read().decode(errors="replace")}', file=sys.stderr, flush=True)
                            except (URLError, OSError) as exc:
                                print(f'Forwarding failed: {exc}', file=sys.stderr, flush=True)
                    old = lines
                time.sleep(0.3)
        except KeyboardInterrupt:
            print('\nStopped forwarding.')
        finally:
            context.close()


if __name__ == '__main__':
    main()

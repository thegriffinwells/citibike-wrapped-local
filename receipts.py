"""Attach map lines from the rider's own local receipts. No mailbox or network access."""
import argparse
from collections import defaultdict
from datetime import datetime
from email import policy
from email.parser import BytesParser
from html import unescape
import json
import math
import os
from pathlib import Path
import re
from urllib.parse import unquote
from zoneinfo import ZoneInfo

NY = ZoneInfo("America/New_York")

MONTHS = {m: i + 1 for i, m in enumerate(
    ['january', 'february', 'march', 'april', 'may', 'june', 'july',
     'august', 'september', 'october', 'november', 'december'])}


def norm_date(s):
    if not s:
        return None
    s = s.strip()
    m = re.match(r'^(\d{4})-(\d{2})-(\d{2})', s)
    if m:
        return f'{m.group(1)}-{m.group(2)}-{m.group(3)}'
    m = re.match(r'([A-Za-z]+)\s+(\d+),?\s+(\d{4})', s)
    if m and m.group(1).lower() in MONTHS:
        return f'{m.group(3)}-{MONTHS[m.group(1).lower()]:02d}-{int(m.group(2)):02d}'
    return None


def norm_minute(s):
    if not s:
        return -1
    m = re.match(r'(\d{1,2}):(\d{2})\s*([ap]m)?', s.strip().lower().replace('.', ''))
    if not m:
        return -1
    h, mn, ap = int(m.group(1)), int(m.group(2)), m.group(3)
    if mn >= 60 or (ap and not 1 <= h <= 12) or h >= 24:
        return -1
    if ap == 'pm' and h != 12:
        h += 12
    if ap == 'am' and h == 12:
        h = 0
    return h * 60 + mn


def decode(s):
    """Google encoded polyline (precision 5) -> [(lat, lng)]. None if malformed."""
    out, i, lat, lng = [], 0, 0, 0
    try:
        while i < len(s):
            for axis in range(2):
                shift = result = 0
                while True:
                    b = ord(s[i]) - 63
                    i += 1
                    if not 0 <= b <= 63 or shift >= 30:
                        return None
                    result |= (b & 31) << shift
                    shift += 5
                    if b < 32:
                        break
                d = ~(result >> 1) if result & 1 else result >> 1
                if axis == 0:
                    lat += d
                else:
                    lng += d
            out.append((lat / 1e5, lng / 1e5))
    except IndexError:
        return None
    return out


def _extract_trip_info(html: str) -> dict:
    """Extract start/end stations and times from the trip section."""
    info = {}

    # The trip section has station names and times in a specific layout
    # Start station comes after the start marker image, end after the end marker

    # Look for station names - they appear as text content in specific td elements
    # near the Start/End labels

    # Pattern for start: "Start" label followed by time, with station name in adjacent td
    # We need to find the "Your Trip" or "[Name]'s Trip" section

    trip_section = html
    trip_match = re.search(r"(?:Your Trip|'s Trip)(.*?)(?:Question about charges|Receipt #)", html, re.DOTALL)
    if trip_match:
        trip_section = trip_match.group(1)

    # Extract stations - they're in td elements with specific styling
    # Station names appear between marker images and time cells
    # (the text colour changed from #0C0B31 to #1d0c17 in mid-2026 — match any hex)
    station_pattern = r'font-size: 17px;[^"]*color: #[0-9A-Fa-f]{6};[^"]*line-height: 20px;[^"]*font-weight: 400;["\s]*>\s*\n?\s*(.+?)\s*\n?\s*</td>'
    stations = re.findall(station_pattern, trip_section)

    if len(stations) >= 2:
        info["start_station"] = unescape(stations[0]).strip()
        info["end_station"] = unescape(stations[1]).strip()
    elif len(stations) == 1:
        info["start_station"] = unescape(stations[0]).strip()

    # Extract times
    time_pattern = r'<span style="font-weight: 400;">(Start|End)</span><br>\s*\n?\s*(\d{1,2}:\d{2} [ap]m)'
    times = re.findall(time_pattern, trip_section)
    for label, time_val in times:
        if label == "Start":
            info["start_time"] = time_val.strip()
        elif label == "End":
            info["end_time"] = time_val.strip()

    return info


def _extract_bike_number(html: str) -> str:
    """Extract bike number from the receipt."""
    # Bike number appears in a specific pill-shaped element
    # Pattern: 7-digit number like 243-5337 or 737-6569
    pattern = r'pill_background\.png[^>]*>[\s\S]*?(\d{3}-\d{4})'
    match = re.search(pattern, html)
    return match.group(1) if match else ""


def parse_receipt(html):
    if re.search(r'daily receipt|weekly receipt|recap of your day|your bill for yesterday', html, re.I):
        return
    date = re.search(r'([A-Za-z]+ \d{1,2}, \d{4})\s+AT\s+(\d{1,2}:\d{2} [AP]M)', html, re.I)
    line = re.search(r'staticmap[^"<>]*?[?&]polyline=([^&"<>]+)', unescape(html))
    if date and line:
        return dict(_extract_trip_info(html), ride_date=date[1], ride_time=date[2],
                    bike_number=_extract_bike_number(html), polyline=unquote(line[1]))


def read_receipts(path):
    files = path.rglob('*') if path.is_dir() else [path]
    for file in files:
        ext = file.suffix.lower()
        if not file.is_file() or file.is_symlink():
            continue
        if ext == '.json' and not path.is_dir():
            yield from json.loads(file.read_text())
            continue
        if ext == '.eml':
            msg = BytesParser(policy=policy.default).parsebytes(file.read_bytes())
            body = msg.get_body(preferencelist=('html',))
            if body is None:
                continue
            html = body.get_content()
        elif ext in ('.html', '.htm'):
            html = file.read_text(errors='replace')
        else:
            continue
        if record := parse_receipt(html):
            yield record


def clean(value):
    return re.sub(r'[^a-z0-9]', '', str(value or '').lower())


def valid(line):
    points = decode(line)
    return (points and len(set(points)) > 1
            and all(40.45 <= lat <= 40.95 and -74.35 <= lon <= -73.65 for lat, lon in points)
            and all(math.dist(a, b) <= 0.02 for a, b in zip(points, points[1:])))


def attach(rides, records):
    by_time = defaultdict(list)
    for i, ride in enumerate(rides):
        when = datetime.fromtimestamp(ride['start_ms'] / 1000, NY)
        by_time[when.toordinal()*1440 + when.hour*60 + when.minute].append(i)
    candidates = defaultdict(set)
    for record in records:
        line = record.get('polyline')
        if record.get('type') == 'daily_digest' or not line or not valid(line):
            continue
        day = norm_date(record.get('ride_date'))
        minute = norm_minute(record.get('start_time') or record.get('ride_time'))
        if not day or minute < 0:
            continue
        key = datetime.fromisoformat(day).toordinal()*1440 + minute
        matches = []
        for offset in (0, -1, 1):
            for i in by_time.get(key+offset, []):
                ride = rides[i]
                bike = clean(record.get('bike_number'))
                other = clean(ride.get('bike_number'))
                if bike and other and bike != other:
                    continue
                pair = [clean(record.get(k)) for k in ('start_station','end_station')]
                if (bike and bike == other) or (all(pair) and pair == [clean(ride.get(k)) for k in ('start_station','end_station')]):
                    matches.append(i)
        if len(matches) == 1:
            candidates[matches[0]].add(line)
    count = 0
    for i, lines in candidates.items():
        if len(lines) == 1 and not rides[i].get('polyline'):
            rides[i].update(polyline=next(iter(lines)), route_source='receipt')
            count += 1
    return count


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('ledger', type=Path)
    cli.add_argument('receipts', type=Path)
    args = cli.parse_args()
    rides = json.loads(args.ledger.read_text())
    count = attach(rides, read_receipts(args.receipts))
    dest = str(args.ledger) + '.receipts.json'
    with open(dest, 'x', opener=lambda name, flags: os.open(name, flags, 0o600)) as f:
        json.dump(rides, f)
    print(f'Added {count} receipt lines to {len(rides)} rides. Open the .receipts.json file.')

"""Make site/data/stops.csv (the master list of stops) from tools/stops_list.csv and site/data/stops.json.

    python3 3_make_stops_csv.py

stop_id  = the lowercase name used as a column heading in the route CSVs (and as the key in stops.json)
name     = the short name shown in the app
full_name= the longer, official-style name (shown nowhere yet, kept for later)
lat,lng  = the pin position (from stops.json, so it always matches the map)
Edit SHORT below to change a short name. Everything else comes from the other files.
"""
import csv
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATA = HERE.parent / "site" / "data"

SHORT = {   # names that read better than the long label
    "mangalore": "Mangalore", "karkala": "Karkala", "jyothi": "Jyothi", "nitk": "NITK",
    "nitte": "Nitte", "haleangady": "Haleangady", "st aloysius": "St Aloysius", "pvs circle": "PVS Circle",
}

pins = json.loads((DATA / "stops.json").read_text(encoding="utf-8"))
with open(HERE / "stops_list.csv", newline="", encoding="utf-8-sig") as f:
    rows = list(csv.DictReader(f))

with open(DATA / "stops.csv", "w", newline="", encoding="utf-8") as f:
    w = csv.writer(f)
    w.writerow(["stop_id", "name", "full_name", "lat", "lng"])
    for r in rows:
        key = r["key"].strip().lower()
        lat, lng = pins.get(key, [r.get("lat"), r.get("lng")])[:2] if isinstance(pins.get(key), list) else (r.get("lat"), r.get("lng"))
        w.writerow([key, SHORT.get(key, r["label"].strip()), r["label"].strip(), lat, lng])
print(f"wrote {len(rows)} stops to {DATA / 'stops.csv'}")

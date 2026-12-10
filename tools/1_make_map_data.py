"""Build the map files from stops_list.csv.

    python3 build_stops.py

Run it on your computer (needs internet). It does three things:
  1. Finds latitude/longitude for every stop that has none yet (OpenStreetMap Nominatim) and saves them
     back into stops_list.csv, so you can correct any wrong ones by hand and re-run.
  2. Writes stops.json (the pins on the map, in route order).
  3. Writes road_paths.json (the real road between each pair of neighbouring stops, from OSRM).

Check stops_review.csv afterwards: it shows what each stop was matched to, with a map link to verify.
Re-running skips road pairs that already exist; use --force after you move a stop.

Options:
    --list stops_list.csv   --stops-out stops.json   --paths-out road_paths.json
    --no-geocode            only use lat/lng already in the list
    --no-roads              skip road_paths.json
    --force                 re-fetch every road pair
    --redo kuloor,padubidri re-fetch only the pieces next to these stops (after fixing their lat/lng)
    --tidy-only             no internet: clean spikes in road_paths.json and print the check table
"""
import argparse
from pathlib import Path

HERE = Path(__file__).resolve().parent          # the tools/ folder
DATA = HERE.parent / "site" / "data"            # the folder the website reads
import csv
import json
import math
import os
import re
import shutil
import time
import urllib.parse
import urllib.request

UA = {"User-Agent": "tulunada-bus-tracker/0.2 (community bus timetable)"}
# Mangaluru - Karkala area; geocoding results outside this box are ignored.
BBOX = {"lat_min": 12.78, "lat_max": 13.32, "lng_min": 74.68, "lng_max": 75.08}
# Better search text for stops whose plain name is ambiguous. Edit freely.
HINTS = {
    "mangalore": "Service Bus Stand, State Bank, Mangaluru",
    "hampankatta": "Hampankatta, Mangaluru",
    "st aloysius": "St Aloysius College, Mangaluru",
    "jyothi": "Jyothi Circle, Mangaluru",
    "pvs circle": "PVS Circle, Mangaluru",
    "lalbagh": "Lalbagh, Mangaluru",
    "ladyhill": "Lady Hill Circle, Mangaluru",
    "kottara chowki": "Kottara Chowki, Mangaluru",
    "kuloor": "Kuloor, Mangaluru",
    "panambur": "Panambur, Mangaluru",
    "baikampady": "Baikampady, Mangaluru",
    "nitk": "NITK Surathkal",
    "nitte": "Nitte, Karkala",
    "karkala": "Karkala Bus Stand",
    "anekere stop": "Anekere, Karkala",
}


def geocode(query):
    params = urllib.parse.urlencode({
        "q": query, "format": "jsonv2", "limit": 1, "countrycodes": "in", "bounded": 1,
        "viewbox": f"{BBOX['lng_min']},{BBOX['lat_max']},{BBOX['lng_max']},{BBOX['lat_min']}",
    })
    req = urllib.request.Request("https://nominatim.openstreetmap.org/search?" + params, headers=UA)
    with urllib.request.urlopen(req, timeout=30) as r:
        res = json.load(r)
    if not res:
        return None
    lat, lng = float(res[0]["lat"]), float(res[0]["lon"])
    if not (BBOX["lat_min"] <= lat <= BBOX["lat_max"] and BBOX["lng_min"] <= lng <= BBOX["lng_max"]):
        return None
    return round(lat, 5), round(lng, 5), res[0].get("display_name", "")


def find_stop(row):
    plain = re.sub(r"\(.*?\)", "", row["label"]).strip()
    tries = [HINTS.get(row["key"]), f"{plain}, Karnataka", row["label"]]
    for q in [t for t in tries if t]:
        hit = geocode(q)
        time.sleep(1.1)                      # Nominatim allows 1 request per second
        if hit:
            return hit
    return None


def fetch_road(a, b):
    url = (f"https://router.project-osrm.org/route/v1/driving/{a[1]},{a[0]};{b[1]},{b[0]}"
           "?overview=full&geometries=geojson")
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
        data = json.load(r)
    if data.get("code") != "Ok" or not data.get("routes"):
        raise RuntimeError(data.get("code"))
    return [[round(lat, 5), round(lng, 5)] for lng, lat in data["routes"][0]["geometry"]["coordinates"]]


def dist_m(a, b):
    """Metres between two [lat, lng] points."""
    r = math.pi / 180
    dl, dg = (b[0] - a[0]) * r, (b[1] - a[1]) * r
    h = math.sin(dl / 2) ** 2 + math.cos(a[0] * r) * math.cos(b[0] * r) * math.sin(dg / 2) ** 2
    return 2 * 6371000 * math.asin(math.sqrt(h))


def tidy(path, radius=25, min_out=80):
    """Cut out-and-back spikes: where the line leaves a point, wanders 80 m+ and returns within 25 m.
    These appear when a stop pin sits on a side road or the wrong carriageway."""
    out, i = [], 0
    while i < len(path):
        out.append(path[i])
        jump = None
        for j in range(len(path) - 1, i + 1, -1):
            if dist_m(path[i], path[j]) <= radius and max(dist_m(path[i], path[k]) for k in range(i + 1, j)) >= min_out:
                jump = j
                break
        i = jump if jump else i + 1
    return out


def length_km(path):
    return sum(dist_m(path[i], path[i + 1]) for i in range(len(path) - 1)) / 1000


def sanity_table(rows, stops, paths):
    """Shows road length and the speed your offsets imply. A stop in the wrong place shows up as a bus
    doing 150 km/h, or a line that doubles back."""
    off = {r["key"]: int(r["offset_min"]) for r in rows}
    keys = [r["key"] for r in rows if r["key"] in stops]
    print("\nCHECK  (road km, implied speed from your offsets)")
    bad = 0
    for a, b in zip(keys, keys[1:]):
        p = paths.get(f"{a}|{b}")
        if not p:
            continue
        road, mins = length_km(p), max(1, off[b] - off[a])
        straight = dist_m(stops[a], stops[b]) / 1000
        speed = road / mins * 60
        note = ""
        if speed > 90:
            note = "  <-- too fast: check both stops' locations and the offset"
        elif road > 2.2 * max(straight, 0.3) and road - straight > 1.5:
            note = "  <-- line doubles back: check a stop's location"
        bad += bool(note)
        print(f"  {a + ' > ' + b:34}{road:6.1f} km  {speed:4.0f} km/h{note}")
    print(f"{bad} segment(s) to look at." if bad else "Nothing suspicious.")


def write_csv(path, fieldnames, rows, **kw):
    """Write a CSV. If the file is locked (e.g. open in Excel), write <name>_new.csv instead."""
    try:
        f = open(path, "w", newline="", encoding="utf-8")
    except PermissionError:
        alt = os.path.splitext(path)[0] + "_new.csv"
        print(f"WARNING: {path} is locked (close it in Excel?). Writing {alt} instead.")
        path = alt
        f = open(path, "w", newline="", encoding="utf-8")
    with f:
        w = csv.DictWriter(f, fieldnames, **kw)
        w.writeheader()
        w.writerows(rows)
    return path


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--list", default=str(HERE / "stops_list.csv"))
    ap.add_argument("--stops-out", default=str(DATA / "stops.json"))
    ap.add_argument("--paths-out", default=str(DATA / "road_paths.json"))
    ap.add_argument("--review", default=str(HERE / "stops_review.csv"))
    ap.add_argument("--no-geocode", action="store_true")
    ap.add_argument("--no-roads", action="store_true")
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--redo", default="", help="re-fetch road pieces touching these keys, e.g. kuloor,padubidri")
    ap.add_argument("--tidy-only", action="store_true", help="no internet: just clean spikes in the existing road_paths.json and run the check")
    args = ap.parse_args()

    with open(args.list, newline="", encoding="utf-8-sig") as f:
        rows = list(csv.DictReader(f))
    fields = ["key", "label", "offset_min", "conditional", "notes", "lat", "lng"]

    if args.tidy_only:
        stops = {r["key"]: [float(r["lat"]), float(r["lng"])] for r in rows if r.get("lat") and r.get("lng")}
        paths = json.load(open(args.paths_out, encoding="utf-8"))
        paths = {k: tidy(v) for k, v in paths.items()}
        with open(args.paths_out, "w", encoding="utf-8") as f:
            json.dump(paths, f, separators=(",", ":"))
        print(f"tidied {args.paths_out}")
        sanity_table(rows, stops, paths)
        return

    # 1. coordinates
    review = []
    for row in rows:
        have = row.get("lat", "").strip() and row.get("lng", "").strip()
        match = "from your list" if have else ""
        if not have and not args.no_geocode:
            print(f"finding {row['label']} ...", end=" ", flush=True)
            hit = find_stop(row)
            if hit:
                row["lat"], row["lng"], match = str(hit[0]), str(hit[1]), hit[2]
                print("ok")
            else:
                match = "NOT FOUND - fill lat,lng by hand"
                print("not found")
        link = ""
        if row.get("lat") and row.get("lng"):
            link = f"https://www.openstreetmap.org/?mlat={row['lat']}&mlon={row['lng']}#map=17/{row['lat']}/{row['lng']}"
        review.append({"key": row["key"], "label": row["label"], "lat": row.get("lat", ""),
                       "lng": row.get("lng", ""), "matched_to": match, "check_on_map": link})

    try:
        shutil.copyfile(args.list, args.list + ".bak")
    except OSError:
        pass
    write_csv(args.list, fields, rows, extrasaction="ignore")
    write_csv(args.review, ["key", "label", "lat", "lng", "matched_to", "check_on_map"], review)

    # 2. stops.json (route order = list order)
    stops = {r["key"]: [float(r["lat"]), float(r["lng"])] for r in rows if r.get("lat") and r.get("lng")}
    with open(args.stops_out, "w", encoding="utf-8") as f:
        json.dump(stops, f, indent=1)
    print(f"wrote {args.stops_out} ({len(stops)} of {len(rows)} stops have coordinates)")

    # 3. road_paths.json
    if args.no_roads:
        return
    paths = {}
    if os.path.exists(args.paths_out) and not args.force:
        paths = json.load(open(args.paths_out, encoding="utf-8"))
    keys = list(stops)
    redo = {x.strip() for x in args.redo.split(",") if x.strip()}
    for a, b in zip(keys, keys[1:]):
        k = f"{a}|{b}"
        if k in paths and not (a in redo or b in redo):
            continue
        print(f"road {a} -> {b} ...", end=" ", flush=True)
        try:
            paths[k] = tidy(fetch_road(stops[a], stops[b]))
            print(f"{len(paths[k])} points")
        except Exception as e:                # keep going; that pair stays a straight line
            print("failed:", e)
        time.sleep(1.2)
    with open(args.paths_out, "w", encoding="utf-8") as f:
        json.dump(paths, f, separators=(",", ":"))
    print(f"wrote {args.paths_out} ({len(paths)} road pieces)")
    sanity_table(rows, stops, paths)
    skipped = [r["label"] for r in rows if r["key"] not in stops]
    if skipped:
        print("No coordinates for:", ", ".join(skipped), "- add lat,lng in", args.list, "and run again.")


if __name__ == "__main__":
    main()

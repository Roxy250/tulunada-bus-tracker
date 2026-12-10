"""Make road_paths.json: the real road geometry between consecutive bus stops.

Run this ONCE on your computer (it needs internet), then put road_paths.json next to index.html.
Re-run it whenever you add or move a stop in stops.json.

    python3 make_road_paths.py                      # uses stops.json, writes road_paths.json
    python3 make_road_paths.py --stops stops.json --out road_paths.json

Stops are joined in the order they appear in stops.json (mangalore -> haleangady -> nitte -> karkala).
To join other pairs, add --pairs "mangalore-udupi,udupi-manipal".

Uses the free OSRM demo server (OpenStreetMap data). It is fine for a handful of requests like this,
not for heavy use.
"""
import argparse
import json
import time
import urllib.request

OSRM = "https://router.project-osrm.org/route/v1/driving/{lng1},{lat1};{lng2},{lat2}?overview=full&geometries=geojson"


def fetch_path(a, b):
    url = OSRM.format(lat1=a[0], lng1=a[1], lat2=b[0], lng2=b[1])
    req = urllib.request.Request(url, headers={"User-Agent": "tulunada-bus-tracker/0.2"})
    with urllib.request.urlopen(req, timeout=30) as r:
        data = json.load(r)
    if data.get("code") != "Ok" or not data.get("routes"):
        raise RuntimeError(f"OSRM returned {data.get('code')}")
    return [[round(lat, 5), round(lng, 5)] for lng, lat in data["routes"][0]["geometry"]["coordinates"]]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--stops", default="stops.json")
    ap.add_argument("--out", default="road_paths.json")
    ap.add_argument("--pairs", default="", help='comma list like "a-b,b-c" (default: consecutive stops in the file)')
    args = ap.parse_args()

    stops = json.load(open(args.stops, encoding="utf-8"))
    keys = list(stops)
    pairs = [tuple(p.split("-", 1)) for p in args.pairs.split(",") if p] or list(zip(keys, keys[1:]))

    out = {}
    for a, b in pairs:
        if a not in stops or b not in stops:
            print(f"skip {a}-{b}: not in {args.stops}")
            continue
        print(f"{a} -> {b} ...", end=" ", flush=True)
        out[f"{a}|{b}"] = fetch_path(stops[a], stops[b])
        print(f"{len(out[f'{a}|{b}'])} points")
        time.sleep(1.2)                     # be polite to the free server

    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"))
    print(f"wrote {args.out}")


if __name__ == "__main__":
    main()

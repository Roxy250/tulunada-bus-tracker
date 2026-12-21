"""Convert the community Bus Tracker CSV into schedule.json (the format admin.py writes).

Usage: python3 csv_to_schedule.py input.csv output.json
"""
import csv
import json
import sys

NAME_FIX = {"manglore": "Mangalore", "mangalore": "Mangalore", "kateel": "Kateel",
            "udupi": "Udupi", "karkala": "Karkala", "manipal": "Manipal"}
BUS_FIX = {"padmambika": "Padmambikaa", "lakshmi ganesh": "Laxmi Ganesh", "krista kiran": "Christa Kiran",
           "anand": "Anand", "annaporneswari": "Annapoorneshwari", "master": "Master"}
META = {"bus_name", "source", "destination", "departure_time", "arrival_time"}


def place(s):
    s = s.strip()
    return NAME_FIX.get(s.lower(), s.title())


def bus_name(s):
    s = s.strip()
    return BUS_FIX.get(s.lower(), s[:1].upper() + s[1:])


def mins(t):
    h, m = t.split(":")
    return int(h) * 60 + int(m)


def main(src, dst):
    issues = []
    routes = {}
    seen = set()
    with open(src, newline="", encoding="utf-8-sig") as f:
        reader = csv.reader(f)
        headers = [h.strip().lower() for h in next(reader)]
        for lineno, cells in enumerate(reader, start=2):
            if not any(c.strip() for c in cells):
                continue
            row = {h: (cells[i].strip() if i < len(cells) else "") for i, h in enumerate(headers) if h}
            name = row.get("bus_name", "")
            src_p, dst_p = row.get("source", ""), row.get("destination", "")
            if not name:
                issues.append(f"line {lineno}: no bus name, skipped")
                continue
            if not src_p or not dst_p:
                # Only the long Vishal row has dep+arrival; infer Mangalore -> Karkala
                if row.get("departure_time") and row.get("arrival_time") and name.lower() == "vishal":
                    src_p, dst_p = "Mangalore", "Karkala"
                    issues.append(f"line {lineno}: {name} {row['departure_time']} had no source/destination; assumed Mangalore - Karkala")
                    if row.get("nitte") == row.get("departure_time"):
                        row["nitte"] = ""
                        issues.append(f"line {lineno}: Nitte time equalled departure (typo?), dropped")
                else:
                    issues.append(f"line {lineno}: {name} has no source/destination, skipped")
                    continue
            src_p, dst_p = place(src_p), place(dst_p)
            stops = []
            if row.get("departure_time"):
                stops.append((src_p, row["departure_time"]))
            for h, v in row.items():
                if h not in META and v and ":" in v:
                    stops.append((place(h), v))
            if row.get("arrival_time"):
                stops.append((dst_p, row["arrival_time"]))
            if not stops:
                continue
            stops.sort(key=lambda s: mins(s[1]))
            key = (src_p, dst_p, name.lower(), tuple(stops))
            if key in seen:
                issues.append(f"line {lineno}: duplicate of an earlier row ({name} {stops[0][1]}), skipped")
                continue
            seen.add(key)
            route = f"{src_p} - {dst_p}"
            routes.setdefault(route, []).append(
                {"name": bus_name(name), "stops": [{"stop": s, "time": t} for s, t in stops]})
    out = []
    for r, buses in routes.items():
        buses.sort(key=lambda b: mins(b["stops"][0]["time"]))
        out.append({"route": r, "buses": buses})
    with open(dst, "w", encoding="utf-8") as f:
        json.dump(out, f, indent=2, ensure_ascii=False)
    print(f"{sum(len(r['buses']) for r in out)} buses on {len(out)} routes -> {dst}")
    for i in issues:
        print("  note:", i)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])

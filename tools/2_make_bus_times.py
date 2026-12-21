"""Fill every stop's time in routes/mng-karkala.csv from the stop offsets in stops_list.csv.

    python3 2_make_bus_times.py                         # routes/mng-karkala.csv + stops_list.csv -> routes/mng-karkala.csv
    python3 2_make_bus_times.py --csv ../site/data/routes/mng-karkala.csv --out new.csv

How times are worked out (departure_time is the time the bus leaves the first stop, e.g. State Bank):
  Mangalore -> Karkala : stop time = departure + offset_min
  Karkala -> Mangalore : stop time = departure + (total - offset_min)     [--reverse mirror, default]
                         or leave the return trips alone                   [--reverse keep]
  arrival_time         : departure + total   (total = the last stop's offset)
Stops marked conditional in stops_list.csv are left blank: fill them per trip by hand.
The original file is saved as <name>.bak first. Rows that are not Mangalore<->Karkala are copied unchanged.
"""
import argparse
from pathlib import Path

HERE = Path(__file__).resolve().parent          # the tools/ folder
DATA = HERE.parent / "site" / "data"
import csv
import os
import shutil

META = ["bus_name", "source", "destination", "departure_time", "arrival_time", "extended_route"]


def to_min(t):
    h, m = t.split(":")
    return int(h) * 60 + int(m)


def to_str(n):
    n %= 1440
    return f"{n // 60:02d}:{n % 60:02d}"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--csv", default=str(DATA / "routes" / "mng-karkala.csv"))
    ap.add_argument("--stops", default=str(HERE / "stops_list.csv"))
    ap.add_argument("--out", default="")
    ap.add_argument("--reverse", choices=["mirror", "keep"], default="mirror")
    args = ap.parse_args()
    out = args.out or args.csv

    with open(args.stops, newline="", encoding="utf-8-sig") as f:
        stops = list(csv.DictReader(f))
    first, last = stops[0]["key"], stops[-1]["key"]          # mangalore, karkala
    total = int(stops[-1]["offset_min"])
    middle = [s for s in stops[1:-1]]
    stop_cols = [s["key"] for s in middle]
    offset = {s["key"]: int(s["offset_min"]) for s in middle}
    conditional = {s["key"] for s in middle if s.get("conditional")}

    with open(args.csv, newline="", encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)
        old_headers = [h.strip().lower() for h in reader.fieldnames]
        rows = [{(k or "").strip().lower(): (v or "").strip() for k, v in r.items()} for r in reader]

    # Old stop columns we are about to drop must be empty, otherwise keep them.
    known = set(META) | set(stop_cols)
    extra = [h for h in old_headers if h and h not in known]
    keep_extra = [h for h in extra if any(r.get(h) for r in rows)]
    for h in keep_extra:
        print(f"note: column '{h}' has data, keeping it as is")
    dropped = [h for h in extra if h not in keep_extra]
    if dropped:
        print("dropping empty columns:", ", ".join(dropped))

    headers = META[:5] + stop_cols + keep_extra + ["extended_route"]
    result, changed, copied = [], 0, 0
    for r in rows:
        if not r.get("bus_name"):
            continue
        src, dst = r.get("source", "").lower(), r.get("destination", "").lower()
        dep = r.get("departure_time", "")
        new = {h: r.get(h, "") for h in headers}
        forward, backward = (src, dst) == (first, last), (src, dst) == (last, first)
        if dep and (forward or (backward and args.reverse == "mirror")):
            t = to_min(dep)
            for k in stop_cols:
                if k in conditional:
                    new[k] = ""
                else:
                    new[k] = to_str(t + (offset[k] if forward else total - offset[k]))
            new["arrival_time"] = to_str(t + total)
            if t + total >= 1440:
                print(f"note: {r['bus_name']} {dep} arrives after midnight ({new['arrival_time']})")
            changed += 1
        else:
            copied += 1
            print(f"note: {r['bus_name']} {dep} {r.get('source')}->{r.get('destination')} copied unchanged")
        result.append(new)

    if os.path.exists(args.csv) and out == args.csv:
        shutil.copyfile(args.csv, args.csv + ".bak")
    with open(out, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, headers)
        w.writeheader()
        w.writerows(result)
    print(f"{changed} trips filled, {copied} copied unchanged -> {out}")
    print("Conditional stops left blank:", ", ".join(sorted(conditional)) or "none")


if __name__ == "__main__":
    main()

# Tulunada Bus Tracker

A community-collected bus timetable and route map for the Mangaluru–Karkala area.

**Open the app:** Once GitHub Pages is enabled, visit the repository's Pages URL. The root page redirects to the latest app in [`site/`](site/).

## Project structure

```text
.
├── index.html              # Redirects visitors to site/
├── site/                   # Website published by GitHub Pages
│   ├── index.html
│   ├── *.js / *.css
│   └── data/
│       ├── bus_schedule.csv
│       ├── stops.json
│       └── road_paths.json
├── tools/                  # Data-generation and stop-checking utilities
│   ├── stops_list.csv      # Master stop list and time offsets
│   ├── 1_make_map_data.py
│   ├── 2_make_bus_times.py
│   └── check_stops.html
└── archive/old/            # Previous project versions retained for reference
```

## Run locally

From the repository folder, start a local web server:

```cmd
python -m http.server 8000
```

Then open:

- App: http://localhost:8000/site/
- Stop checker: http://localhost:8000/tools/check_stops.html

Do not open the HTML files directly from File Explorer; the app loads CSV and JSON data using `fetch()`.

## Update bus timings

1. Edit `site/data/bus_schedule.csv`.
2. Update `tools/stops_list.csv` if stop offsets or stops have changed.
3. Run:

```cmd
python tools/2_make_bus_times.py
```

The script creates a `.bak` backup of the CSV before updating it.

## Regenerate map data

Run:

```cmd
python tools/1_make_map_data.py
```

This uses online geocoding/routing services when needed and writes `site/data/stops.json` and `site/data/road_paths.json`. Review generated stop locations before publishing.

## Important notes

- Bus dots shown on the map are timetable-based estimates, not live GPS positions.
- Timetables are community-collected and may change; verify timings before travelling.
- Leaflet is loaded from a CDN, and the map may require an internet connection.
- The `archive/old/` folder contains historical versions and is not used by the current website.

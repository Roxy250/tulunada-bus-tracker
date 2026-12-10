<div align="center">

# 🚌 Tulunada Bus Tracker

**Know when the next bus leaves, where it stops, and when it reaches you.**
Timings for private buses between **Mangalore and Karkala** (Udupi, Manipal and more on the way).

[![Live site](https://img.shields.io/badge/LIVE-open%20the%20site-0055B8?style=for-the-badge&logo=googlechrome&logoColor=white)](https://roxy250.github.io/tulunada-bus-tracker/site)
![No build step](https://img.shields.io/badge/build-none-2ea44f?style=for-the-badge)
![Vanilla JS](https://img.shields.io/badge/vanilla-HTML%20%2F%20CSS%20%2F%20JS-f7df1e?style=for-the-badge&logoColor=black)
![Data](https://img.shields.io/badge/data-hand--collected%20CSV-orange?style=for-the-badge)

### 🔴 Live now → **<https://roxy250.github.io/tulunada-bus-tracker/site>**

<img src="docs/screenshots/desktop-light.png" alt="Tulunada Bus Tracker on desktop" width="92%">

</div>

---

## Why this exists

Private buses on the Mangalore–Karkala road have no official app, and the timings live in people's heads and on paper slips. Tulunada Bus Tracker puts them in one place: pick the stop you are standing at, optionally pick where you are going, and see the next buses with a countdown, the time each one **reaches your destination**, and the full list of stops it serves.

It is a small, free, static website. There is no server, no database, no sign-up and no ads.

## Contents

- [Features](#-features)
- [Screenshots](#-screenshots)
- [How to use it](#-how-to-use-it)
- [Important: what the times mean](#-important-what-the-times-mean)
- [Run it on your computer](#-run-it-on-your-computer)
- [Project structure](#-project-structure)
- [The data](#-the-data)
- [Adding or fixing things](#-adding-or-fixing-things)
- [How it works](#-how-it-works)
- [Themes](#-themes)
- [Roadmap](#-roadmap)
- [Credits](#-credits)

## ✨ Features

**Finding your bus**
- **Next bus first.** A big hero card for the next bus, slimmer cards for the ones after it, and a small faded card for the bus that just left.
- **"Reaches Karkala at 11:47".** Pick a destination and every card shows when that bus gets there.
- **Last bus warning.** The final bus of the day gets an amber tag. After it leaves, a banner shows when the first bus is tomorrow.
- **Tap any bus** to see its whole route with every stop and time.
- **Recent routes.** Routes you used before show up as one-tap chips.

**Map**
- Every stop on the route, drawn on the real road (not a straight line).
- The map centres on the stop you are waiting at.
- Small dots show **estimated** bus positions, worked out from the timetable.
- Stops the selected route doesn't serve are dimmed.

**Phone**
- A Transit-style map with a **draggable bottom sheet**: half open, full screen, or pulled down from the list.
- **Uses your location** to pick the nearest stop automatically (within 15 km). Nothing is sent anywhere.
- Tappable **From / To** buttons open a searchable stop picker with *Near you*, *Recent* and *All stops in route order*.
- A round button on the map cycles themes; another one locates you.

**Desktop dashboard**
- List on the left, big map on the right.
- Live clock, a quiet weather card, and five stat tiles: next bus, buses left today, trip time, road distance, buses on the road.
- Click any pin to make it your starting stop or your destination.

**Everywhere**
- **Four themes:** Light, Dark, System and Liquid Glass.
- Fast: no framework, no bundler, a handful of small files.
- Works on any phone browser, and the layout adapts from phone to tablet to wide desktop.

## 📸 Screenshots

<table>
    <tr>
  <td width="62%" align="center" valign="top">
    <b>Desktop dashboard</b><br>
    <sub>Route view with estimated buses, stats and weather</sub><br><br>

    <table width="100%">
      <tr>
        <td width="50%" align="center">
          <img src="docs/screenshots/desktop-route.png" alt="Desktop route view" width="100%">
        </td>
        <td width="50%" align="center">
          <img src="docs/screenshots/desktop-glass.png" alt="Desktop dashboard in Liquid Glass theme" width="100%">
        </td>
      </tr>
    </table>
  </td>

  <td width="38%" align="center" valign="top">
    <b>Phone, Liquid Glass theme</b><br>
    <sub>Map on top, draggable bus sheet below</sub><br><br>

    <img src="docs/screenshots/phone-glass.jpeg" alt="Phone view in the glass theme" width="260">
  </td>
</tr>
</table>

> The screenshots are of the app running with OpenStreetMap tiles. See [Contributing screenshots](#contributing-screenshots) if you want to refresh them.

## 📱 How to use it

1. Open **<https://roxy250.github.io/tulunada-bus-tracker/site>**.
2. Allow location when asked (phone) so the nearest stop is picked for you, or choose your stop under **I'm waiting at**.
3. Choose where you're going under **Going to**, or leave it on **Anywhere** to see every bus leaving your stop.
4. Read the countdown on the big card. Tap the bus to see all its stops.

Tip: on a phone, use *Add to Home Screen* in your browser menu to open it like an app.

## ⚠️ Important: what the times mean

- **Times are scheduled, not live.** They were collected by hand from conductors, drivers and regular riders, and buses run early or late. Always leave a few minutes of buffer.
- **The bus dots on the map are estimates.** They're calculated by assuming each bus follows its timetable. There is **no GPS tracker** on the buses, so a dot shows where the bus *should be*, not where it is.
- **Some stop times are calculated.** Stop times are generated from the minutes-from-start offsets in `tools/stops_list.csv`. Return trips mirror the outbound offsets and may differ by a few minutes in reality.
- **Conditional stops** (Panambur, Mukka, Hejamady) are blank unless a bus is known to stop there.

Found a wrong time? Please [open an issue](../../issues) or send a fix. Community corrections are what keep this useful.

## 💻 Run it on your computer

You need Python (any version 3) or any static file server. The map and the CSV won't load by double-clicking `index.html`, because browsers block that for `file://` pages, and OpenStreetMap refuses tile requests from them.

```bash
git clone https://github.com/roxy250/tulunada-bus-tracker.git
cd tulunada-bus-tracker
python -m http.server 8000
```

Then open <http://localhost:8000/site/>.

To publish your own copy, push the repo to GitHub and turn on **Settings → Pages → Deploy from a branch → `main` / root**. The site will be at `https://<you>.github.io/<repo>/site`.

## 🗂 Project structure

```
tulunada-bus-tracker/
├── site/                     ← everything the website needs (this is what goes live)
│   ├── index.html            the page; holds both the desktop and the phone screens
│   ├── app.js                reads the CSV, works out the next buses
│   ├── shared.js / .css      bus cards and the route view, used by phone and desktop
│   ├── map.js / .css         the Leaflet map: pins, road lines, estimated bus dots
│   ├── dashboard.js / .css   desktop dashboard: list, map, clock, weather, stats
│   ├── mobile.js / .css      phone design: map and draggable bottom sheet
│   ├── weather.js            weather from Open-Meteo
│   ├── theme.js / .css       light / dark / system / glass
│   ├── bus_icon.svg
│   └── data/
│       ├── bus_schedule.csv  ← the bus times (the file you edit)
│       ├── stops.json        map pins, made by tools/1_make_map_data.py
│       └── road_paths.json   road geometry between stops, made by the same script
├── tools/                    ← helpers for the person maintaining the data
│   ├── stops_list.csv        master list of stops: name, minutes from Mangalore, lat/lng
│   ├── 1_make_map_data.py    stops_list.csv → stops.json + road_paths.json
│   ├── 2_make_bus_times.py   fills each bus's stop times from the offsets
│   └── check_stops.html      visual checker: drag a wrong pin, download fixed files
├── docs/screenshots/         images used in this README
└── README.md
```

## 📊 The data

Everything comes from one hand-edited CSV, `site/data/bus_schedule.csv`:

| Column | Meaning |
|---|---|
| `bus_name` | Name shown on the card, e.g. `Vishal` |
| `source`, `destination` | Where the bus starts and finishes |
| `departure_time`, `arrival_time` | 24-hour `HH:MM` |
| *one column per stop* | The time the bus is at that stop. **Blank means it doesn't stop there.** |
| `extended_route` | Optional note, e.g. a bus that carries on beyond Karkala |

Currently: **68 buses a day**, **26 stops** along about **65 km** of road.

**Why CSV?** It is easy to edit in any spreadsheet, easy to review in a pull request, and needs no backend. When more routes are added (Manipal, Udupi), the plan is one CSV per route.

## 🔧 Adding or fixing things

**Add a bus**
1. Add a row to `site/data/bus_schedule.csv` with `bus_name`, `source`, `destination` and `departure_time`.
2. Run `python tools/2_make_bus_times.py` to fill in every stop's time.

**Add a stop or change an offset**
1. Edit `tools/stops_list.csv`. Keep the rows in route order.
2. Run `python tools/1_make_map_data.py` to rebuild pins and road lines. It needs internet. Use `--redo name1,name2` to redo only some stops.
3. Run `python tools/2_make_bus_times.py` again.

**A pin is in the wrong place**
1. Serve the project and open <http://localhost:8000/tools/check_stops.html>.
2. Drag the pin, click *Recompute roads*, then *Download files*.
3. Put the downloaded files into `tools/` and `site/data/`.

## ⚙️ How it works

- **Plain HTML, CSS and JavaScript.** No framework and no build step. Edit a file, refresh the page.
- **The CSV is parsed in the browser.** `app.js` turns each row into a bus with timed stops, then finds the previous bus, the next bus and the five after it, using the clock on the device.
- **One map layer for both screens.** `map.js` loads `stops.json` and `road_paths.json`, draws the stops in route order, and joins road pieces into one line.
- **Estimated positions.** For each bus, `busPosition` finds which two stops it is between at this minute, and `busLatLng` places a dot on the road between them.
- **Weather** comes from [Open-Meteo](https://open-meteo.com) (free, no API key) and is cached for 20 minutes.
- **Road lines** were generated once with [OSRM](https://project-osrm.org) and saved to `road_paths.json`, so the live site doesn't depend on it.
- **Layout** switches at 480 px: phone design at 480 px and below, dashboard above.

## 🎨 Themes

| Theme | What it is |
|---|---|
| ☀️ **Light** | Clean white cards on the standard map |
| 🌙 **Dark** | Dark cards with a dark map |
| 🖥 **System** | Follows your device's setting |
| 💧 **Liquid Glass** | Frosted, blurred panels floating over the map |

Your choice is remembered in the browser. On desktop the switch is at the top of the side panel. On the phone use the round button on the map, or the switch inside the stop picker.

> Liquid Glass is a pure CSS look (`backdrop-filter`). It is not the WebGL [liquidglass](https://github.com/ybouane/liquidglass) library.

## 🛣 Roadmap

- [ ] Manipal ⇄ Mangalore, Udupi and Kateel routes
- [ ] One CSV per route
- [ ] Add to Home Screen / offline support (PWA)
- [ ] Filter by bus name
- [ ] A header that shrinks as you scroll
- [ ] Verify the Mulki → Hejamady distance against its time offset
- [ ] Check return-trip times and conditional stops with riders
- [ ] A simple form for people to submit corrections

## 🤝 Contributing

Corrections to timings are the most valuable contribution. Open an issue with the bus name, the stop and the right time, or edit the CSV and send a pull request.

### Contributing screenshots

Capture the live site at about 1366×768 (desktop) and 390×844 (phone), save as PNG in `docs/screenshots/`, and keep the existing file names: `desktop-light.png`, `desktop-route.png`, `phone-glass.png`.

## 🙏 Credits

- Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors
- Maps by [Leaflet](https://leafletjs.com)
- Weather by [Open-Meteo](https://open-meteo.com)
- Road routing by [OSRM](https://project-osrm.org)
- Every driver, conductor and rider who shared a timing

---

<div align="center">
Made for the Tulunadu bus riders · <b>Timings are community-collected and may change.</b>
</div>

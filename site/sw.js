"use strict";
/* Keeps the app working with no signal: the page, scripts, bus times and map data are saved on the phone.
   Rule: always try the network first (so new timings show up), and fall back to the saved copy when offline.
   Map tiles are not saved, so the map background can be blank offline; stops, roads and times still work.
   To force everyone to refresh after a big change, change CACHE. */
const CACHE = "tulunada-v1";
const SHELL = [
  "./", "index.html", "manifest.webmanifest", "bus_icon.svg", "icon-192.png", "icon-512.png",
  "theme.js", "theme.css", "map.css", "shared.css", "dashboard.css", "mobile.css",
  "app.js", "journey.js", "shared.js", "map.js", "weather.js", "dashboard.js", "mobile.js",
  "data/routes.csv", "data/stops.csv", "data/stops.json", "data/road_paths.json",
  "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css",
  "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js",
];

self.addEventListener("install", (e) => {
  // Save each file on its own, so one missing file doesn't stop the rest.
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await Promise.all(SHELL.map((u) => c.add(u).catch(() => {})));
    // Also save every route file listed in routes.csv (the "file" column).
    try {
      const rows = (await (await fetch("data/routes.csv", { cache: "no-cache" })).text()).trim().split(/\r?\n/).map((l) => l.split(","));
      const col = rows[0].map((h) => h.trim().toLowerCase()).indexOf("file");
      await Promise.all(rows.slice(1).map((r) => r[col] && c.add("data/" + r[col].trim()).catch(() => {})));
    } catch (err) { /* offline install: nothing to save */ }
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const mine = url.origin === self.location.origin;
  const leaflet = url.hostname === "cdnjs.cloudflare.com";
  if (!mine && !leaflet) return;                         // tiles, weather, routing: leave to the network

  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const key = mine ? url.origin + url.pathname : req.url;   // ignore ?t=... cache-busting
    try {
      const res = await fetch(req);
      if (res.ok) cache.put(key, res.clone());
      return res;
    } catch (err) {
      const hit = await cache.match(key);
      if (hit) return hit;
      if (req.mode === "navigate") { const home = await cache.match(url.origin + url.pathname.replace(/[^/]*$/, "index.html")); if (home) return home; }
      throw err;
    }
  })());
});

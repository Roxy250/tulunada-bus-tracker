"use strict";

/* Map used by both the phone UI and the desktop dashboard (Leaflet + OpenStreetMap).
   Stop positions come from data/stops.json, road lines from data/road_paths.json.
   If a pair of neighbouring stops has no road line yet, the browser asks the free OSRM demo server once
   and remembers the answer. Set ROAD_LIVE = false to never call OSRM from the browser. */
window.BusMap = (function () {
  const TILES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
  const ROAD_LIVE = true;
  const OSRM = "https://router.project-osrm.org/route/v1/driving/";
  const LIVE_CACHE = "tulunada_road_paths_v2";   // v2: older cached roads (made for old pin positions) are dropped
  const NEAR_KM = 15;                 // "Locate me" only snaps to a stop within this distance

  const S = { coords: {}, paths: {}, live: {}, asked: new Set(), started: false, ready: false, subs: new Set() };
  const notify = () => S.subs.forEach((f) => f());

  /* ---------- Data (loaded once, shared by every map) ---------- */
  function startLoading() {
    if (S.started) return;
    S.started = true;
    try { S.live = JSON.parse(localStorage.getItem(LIVE_CACHE) || "{}"); Object.assign(S.paths, S.live); } catch (_) { S.live = {}; }
    // Wait for BOTH files before drawing, otherwise every road would look "missing" and be fetched from OSRM.
    // "no-cache" = always check with the server, so edited stops.json / road_paths.json show up straight away.
    const get = (url) => fetch(url, { cache: "no-cache" }).then((r) => r.json()).catch(() => null);
    Promise.all([get("data/stops.json"), get("data/road_paths.json")]).then(([stops, roads]) => {
      if (stops) S.coords = stops;
      if (roads) Object.assign(S.paths, roads);
      S.ready = true;
      console.info("[map] " + Object.keys(S.coords).length + " stops, " + Object.keys(roads || {}).length + " road pieces loaded");
      notify();
    });
  }

  function fetchRoad(a, b) {
    const k = a + "|" + b;
    if (!ROAD_LIVE || !S.ready || S.asked.has(k) || !S.coords[a] || !S.coords[b]) return;
    S.asked.add(k);
    const A = S.coords[a], B = S.coords[b];
    fetch(`${OSRM}${A[1]},${A[0]};${B[1]},${B[0]}?overview=full&geometries=geojson`)
      .then((r) => r.json())
      .then((j) => {
        const c = j.routes && j.routes[0] && j.routes[0].geometry.coordinates;
        if (!c || c.length < 2) return;
        S.paths[k] = S.live[k] = c.map((p) => [+p[1].toFixed(5), +p[0].toFixed(5)]);
        try { localStorage.setItem(LIVE_CACHE, JSON.stringify(S.live)); } catch (_) { /* storage blocked */ }
        notify();
      })
      .catch(() => {});                 // offline / blocked: keep the straight line
  }

  // Road between two NEIGHBOURING stops (straight line until a road line is known).
  // A saved road is only trusted if it really starts and ends at the two stops (within 300 m).
  // Otherwise it was made for an older pin position, so it is ignored and fetched again.
  function fits(p, a, b) {
    return p && p.length > 1 && km(p[0], S.coords[a]) < 0.3 && km(p[p.length - 1], S.coords[b]) < 0.3;
  }
  function hop(a, b) {
    if (fits(S.paths[a + "|" + b], a, b)) return S.paths[a + "|" + b];
    if (fits(S.paths[b + "|" + a], b, a)) return S.paths[b + "|" + a].slice().reverse();
    const o = Object.keys(S.coords);
    if (o.indexOf(a) < o.indexOf(b)) fetchRoad(a, b); else fetchRoad(b, a);   // always ask in route order
    return [S.coords[a], S.coords[b]];
  }

  // Road between any two stops on the line in stops.json: joins the hops in between,
  // so a bus that skips stops still follows the road through them.
  function segment(a, b) {
    const order = Object.keys(S.coords), ia = order.indexOf(a), ib = order.indexOf(b);
    if (ia < 0 || ib < 0 || ia === ib) return [S.coords[a], S.coords[b]];
    const step = ia < ib ? 1 : -1;
    let pts = [];
    for (let i = ia; i !== ib; i += step) pts = pts.concat(hop(order[i], order[i + step]));
    return pts;
  }

  /* ---------- Geometry helpers ---------- */
  function km(a, b) {
    const R = 6371, rad = Math.PI / 180;
    const dLat = (b[0] - a[0]) * rad, dLng = (b[1] - a[1]) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  function lengthKm(pts) { let t = 0; for (let i = 1; i < pts.length; i++) t += km(pts[i - 1], pts[i]); return t; }
  function pointAt(pts, frac) {          // point `frac` (0..1) of the way along a line
    if (!pts.length) return null;
    const total = lengthKm(pts);
    if (!total) return pts[0];
    let want = Math.min(1, Math.max(0, frac)) * total;
    for (let i = 1; i < pts.length; i++) {
      const d = km(pts[i - 1], pts[i]);
      if (want <= d || i === pts.length - 1) {
        const f = d ? Math.min(1, want / d) : 0;
        return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f];
      }
      want -= d;
    }
    return pts[pts.length - 1];
  }
  function nearest(pos, keys) {
    let best = null;
    keys.forEach((k) => {
      if (!S.coords[k]) return;
      const d = km(pos, S.coords[k]);
      if (!best || d < best.km) best = { key: k, km: d };
    });
    return best;
  }
  const pathKm = (a, b) => (S.coords[a] && S.coords[b] ? lengthKm(segment(a, b)) : 0);

  // Where a running bus should be now (estimated from the timetable), following the road.
  function busLatLng(bus, p) {
    const A = bus.stops[p.a].key, B = bus.stops[p.b].key;
    if (!S.coords[A] || !S.coords[B]) return null;
    return pointAt(segment(A, B), p.frac);
  }

  // Run f once the stop + road data is loaded (immediately if it already is).
  function whenReady(f) {
    if (S.ready) { f(); return; }
    const g = () => { if (S.ready) { S.subs.delete(g); f(); } };
    S.subs.add(g);
  }

  function locate() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) { reject(new Error("unsupported")); return; }
      navigator.geolocation.getCurrentPosition(
        (p) => resolve([p.coords.latitude, p.coords.longitude]),
        (e) => reject(e),
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
    });
  }

  /* ---------- A map instance ---------- */
  /* opts: { labelZoom, zoomControl, attribution: "topright"|"bottomright", pad: {tl:[x,y], br:[x,y]} or a function returning it, onPinClick(key) }
     update() takes focusZoom: centre on the waiting stop at that zoom; leave it out to fit the whole route. */
  function create(container, opts) {
    opts = opts || {};
    startLoading();
    container.classList.add("bm");
    const ctl = { available: false, routeKm: 0 };
    if (typeof L === "undefined") {
      container.innerHTML = '<div class="bm-off">Map unavailable (offline). Bus times still work.</div>';
      ctl.update = ctl.setUser = ctl.view = ctl.invalidate = ctl.fitAll = ctl.showJourney = ctl.clearJourney = () => {};
      return ctl;
    }
    ctl.available = true;
    const map = L.map(container, { zoomControl: !!opts.zoomControl, attributionControl: false, tap: true }).setView([13.06, 74.9], 10);
    L.tileLayer(TILES, { maxZoom: 19, attribution: "&copy; OpenStreetMap contributors" }).addTo(map);
    L.control.attribution({ position: opts.attribution || "topright", prefix: false }).addTo(map);
    const labels = () => container.classList.toggle("labels", map.getZoom() >= (opts.labelZoom || 12));
    map.on("zoomend", labels);
    labels();
    setTimeout(() => map.invalidateSize(), 0);

    let pins = [], busMarks = [], routeLine = null, userMarker = null, lastFit = "", last = null;
    const getPad = () => (typeof opts.pad === "function" ? opts.pad() : opts.pad) || { tl: [60, 60], br: [60, 60] };

    ctl.update = function (a) {
      last = a;
      const coords = S.coords;
      if (!S.ready || !Object.keys(coords).length) return;
      pins.forEach((p) => p.remove());
      pins = [];
      Object.keys(coords).forEach((key) => {
        const served = a.places.has(key);
        const label = served ? a.places.get(key) : titleCase(key);
        const cls = key === a.fromKey ? "from" : key === a.toKey ? "to" : served ? "" : "dim";
        const icon = L.divIcon({ className: "", iconSize: [0, 0], html: `<div class="bm-pin ${cls}"><span></span><em>${esc(label)}</em></div>` });
        const mk = L.marker(coords[key], { icon, keyboard: false, zIndexOffset: cls === "from" || cls === "to" ? 500 : 0 }).addTo(map);
        if (opts.onPinClick) mk.on("click", () => opts.onPinClick(key, label, served));
        pins.push(mk);
      });

      if (routeLine) { routeLine.remove(); routeLine = null; }
      const known = a.trip ? a.trip.stops.filter((s) => coords[s.key]) : [];
      let pts = [];
      for (let i = 0; i < known.length - 1; i++) pts = pts.concat(segment(known[i].key, known[i + 1].key));
      if (known.length === 1) pts = [coords[known[0].key]];
      ctl.routeKm = pts.length > 1 ? lengthKm(pts) : 0;
      if (pts.length > 1) routeLine = L.polyline(pts, { color: a.color || "#2563eb", weight: 6, opacity: 0.9 }).addTo(map);

      busMarks.forEach((b) => b.remove());
      busMarks = [];
      (a.buses || []).forEach((b) => {
        const icon = L.divIcon({ className: "", iconSize: [0, 0],
          html: `<div class="bm-bus" style="--c:${b.color}" title="${esc(b.label)}"><i></i></div>` });
        busMarks.push(L.marker(b.pos, { icon, keyboard: false, zIndexOffset: 800 }).addTo(map));
      });

      if (a.fitKey !== lastFit) {
        lastFit = a.fitKey;
        const pad = getPad();
        if (a.focusZoom && coords[a.fromKey]) {
          // Default view: centre on the stop the person is waiting at (and on them, if they are close by).
          // centerUser: put the person in the middle (their nearest stop is shown beside them).
          const c = a.centerUser && a.userPos ? [a.userPos] : [coords[a.fromKey]];
          if (!a.centerUser && a.userPos && km(a.userPos, coords[a.fromKey]) < 2.5) c.push(a.userPos);
          map.fitBounds(L.latLngBounds(c), { paddingTopLeft: pad.tl, paddingBottomRight: pad.br, maxZoom: a.focusZoom });
        } else if (pts.length) {
          map.fitBounds(L.latLngBounds(pts), { paddingTopLeft: pad.tl, paddingBottomRight: pad.br, maxZoom: 12 });
        }
      }
      if (a.userPos) ctl.setUser(a.userPos);
    };

    ctl.setUser = function (pos) {
      if (userMarker) userMarker.remove();
      userMarker = L.circleMarker(pos, { radius: 8, color: "#fff", weight: 3, fillColor: "#2563eb", fillOpacity: 1 }).addTo(map);
    };
    ctl.view = (pos, zoom) => map.setView(pos, zoom);
    // Zoom out so every stop is visible (used by "Choose on map").
    ctl.fitAll = () => {
      const pts = Object.values(S.coords);
      if (!pts.length) return;
      const pad = getPad();
      map.fitBounds(L.latLngBounds(pts), { paddingTopLeft: [pad.tl[0], 80], paddingBottomRight: [pad.br[0], 40], maxZoom: 12 });
    };
    ctl.invalidate = () => map.invalidateSize();

    // Draw one journey: each bus ride on its road, walks as dashed lines, change stops ringed.
    let jyLayers = [];
    ctl.clearJourney = () => { jyLayers.forEach((l) => l.remove()); jyLayers = []; };
    ctl.showJourney = (j) => {
      ctl.clearJourney();
      if (!j || !S.ready) return;
      const all = [];
      j.legs.forEach((l, i) => {
        const pts = segment(l.from.key, l.to.key);
        all.push(...pts);
        jyLayers.push(L.polyline(pts, { color: opts.colorOf ? opts.colorOf(l.bus.name) : "#2563eb", weight: 7, opacity: 0.95 }).addTo(map));
        const ring = (key, txt) => {
          const c = S.coords[key]; if (!c) return;
          jyLayers.push(L.marker(c, { keyboard: false, zIndexOffset: 900, icon: L.divIcon({ className: "", iconSize: [0, 0], html: `<div class="bm-xfer"><span></span>${txt ? `<em>${esc(txt)}</em>` : ""}</div>` }) }).addTo(map));
        };
        if (i > 0) ring(l.from.key, "Board");
        if (i < j.legs.length - 1) ring(l.to.key, "Get down");
        if (l.walk && S.coords[l.walk.fromKey] && S.coords[l.walk.toKey]) {
          const w = [S.coords[l.walk.fromKey], S.coords[l.walk.toKey]];
          all.push(...w);
          jyLayers.push(L.polyline(w, { color: "#475569", weight: 4, dashArray: "2 8", lineCap: "round" }).addTo(map));
          jyLayers.push(L.marker([(w[0][0] + w[1][0]) / 2, (w[0][1] + w[1][1]) / 2], { keyboard: false, icon: L.divIcon({ className: "", iconSize: [0, 0], html: `<div class="bm-walk">${l.walk.m} m walk</div>` }) }).addTo(map));
        }
      });
      if (all.length) {
        const pad = getPad();
        map.fitBounds(L.latLngBounds(all), { paddingTopLeft: pad.tl, paddingBottomRight: pad.br, maxZoom: 15 });
      }
    };

    // When stops/road data arrives (or a live road line is fetched) redraw with the new data.
    S.subs.add(() => { if (last) { lastFit = ""; ctl.update(last); } });
    return ctl;
  }

  return { create, locate, nearest, km, lengthKm, pointAt, segment, pathKm, busLatLng,
           coords: () => S.coords, whenReady, onData: (f) => S.subs.add(f), NEAR_KM };
})();

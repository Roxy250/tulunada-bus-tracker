"use strict";

/* Desktop / tablet dashboard (min-width: 481px): bus list on the left, big map on the right with a clock,
   subtle weather, stat tiles, every stop, and estimated bus positions.
   Uses app.js (data), shared.js (cards, route view), map.js (map) and weather.js. */
(function () {
  const mq = window.matchMedia("(min-width: 481px)");
  const UI = window.BusUI, MAP = window.BusMap, WX = window.Weather;

  const $d = (id) => document.getElementById(id);
  const d = {
    body: $d("dBody"), map: $d("dMap"), time: $d("dTime"), date: $d("dDate"), wx: $d("dWx"),
    stats: $d("dStats"), pin: $d("dPin"), locate: $d("dLocate"), toast: $d("dToast"),
  };

  let started = false, mapCtl = null;
  let detail = null;               // { it, color } while a bus's stops are open
  let refs = [];                   // items behind data-i attributes
  let lastView = null, lastSig = "", userPos = null, pinKey = null;
  let wxSig = "", wxAt = 0, wxToken = 0;

  /* ---------- Clock ---------- */
  function tick() {
    const now = new Date();
    const t = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
    const dt = now.toLocaleDateString([], { weekday: "long", day: "numeric", month: "short" });
    if (d.time.textContent !== t) d.time.textContent = t;
    if (d.date.textContent !== dt) d.date.textContent = dt;
  }

  let toastTimer = 0;
  function toast(msg) {
    d.toast.textContent = msg;
    d.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { d.toast.hidden = true; }, 2800);
  }

  /* ---------- Left panel: list or route detail ---------- */
  function renderBody(sigChanged) {
    const fromKey = el.from.value, toKey = el.to.value;
    const now = UI.nowMin();
    const view = buildView(fromKey, toKey, now);
    lastView = view;
    if (detail) { UI.patchDetail(d.body, detail); return; }
    const keep = d.body.scrollTop;
    refs = [];
    d.body.innerHTML = UI.listHtml(view, fromKey, toKey, now, refs);
    d.body.scrollTop = sigChanged ? 0 : keep;   // keep the scroll position across the 30-second refresh
  }

  function boardKey(stops) {
    if (userPos) {
      const n = MAP.nearest(userPos, stops.map((s) => s.key));
      if (n && n.km <= MAP.NEAR_KM) return n.key;
    }
    return el.from.value;
  }
  function renderDetail() {
    UI.renderDetail(d.body, detail, boardKey(detail.it.bus.stops));
    d.body.querySelector(".js-back").addEventListener("click", goBack);
  }
  function openDetail(it) {
    detail = { it, color: UI.colorOf(it.bus.name) };
    try { history.pushState({ d: 1 }, ""); } catch (_) { /* ignore */ }
    renderDetail();
    d.body.scrollTop = 0;
    refresh(false);
  }
  function closeDetail() {
    if (!detail) return;
    detail = null;
    renderBody(true);
    refresh(false);
  }
  function goBack() { if (history.state && history.state.d) history.back(); else closeDetail(); }

  /* ---------- Stat tiles ---------- */
  const minutesBetween = UI.minutesBetween, fmtDur = UI.fmtDur;

  function running(now) {
    const out = [];
    buses.forEach((b) => {
      const p = UI.busPosition(b.stops, now);
      if (!p) return;
      const pos = MAP.busLatLng(b, p);
      if (!pos) return;
      out.push({ pos, color: UI.colorOf(b.name), bus: b,
        label: `${b.name} → ${b.to} · about ${Math.max(1, Math.ceil(p.mins))} min to ${p.next.label} (estimated)` });
    });
    return out;
  }

  function renderStats(view, run, now) {
    const it = detail ? detail.it : view && view.next;
    if (!it) { d.stats.innerHTML = ""; return; }
    const kind = !it.tomorrow && it.min <= now ? "prev" : "later";
    const e = UI.etaParts(it, kind, now);
    const color = UI.colorOf(it.bus.name);
    const last = [...it.bus.stops].reverse().find((s) => s.time);
    const target = it.destStop && it.destStop.time ? it.destStop : last;
    const dur = target && target.time ? minutesBetween(it.stop.time, target.time) : null;
    const dist = target ? MAP.pathKm(it.stop.key, target.key) : 0;
    const left = view ? view.all.filter((x) => x.min > now).length : 0;

    const tile = (label, value, sub, c) =>
      `<div class="d-tile"${c ? ` style="--c:${c}"` : ""}><div class="d-tl">${label}</div><div class="d-tv">${value}</div><div class="d-ts">${sub}</div></div>`;
    d.stats.innerHTML =
      tile(detail ? "Selected bus" : it.tomorrow ? "First bus tomorrow" : "Next bus",
           it.tomorrow ? esc(it.stop.time) : esc(e.num) + (e.unit ? ` <small>${esc(e.unit)}</small>` : ""),
           esc(it.bus.name) + " · " + esc(it.stop.time), color) +
      tile("Left today", String(left), "of " + (view ? view.all.length : 0) + " from " + esc(places.get(el.from.value) || "")) +
      tile("Trip time", dur == null ? "—" : fmtDur(dur), target ? "to " + esc(target.label) : "") +
      tile("Road distance", dist ? Math.round(dist) + " <small>km</small>" : "—", "approx., by road") +
      tile("On the road", String(run.length), "buses, estimated");
  }

  /* ---------- Weather (subtle, from Open-Meteo) ---------- */
  function refreshWeather(force) {
    const fromKey = el.from.value, toKey = el.to.value;
    const c = MAP.coords();
    if (!c[fromKey]) { d.wx.hidden = true; return; }
    const sig = fromKey + ">" + toKey;
    if (!force && sig === wxSig && Date.now() - wxAt < 10 * 60 * 1000) return;
    wxSig = sig; wxAt = Date.now();
    const token = ++wxToken;
    const get = (k) => (k !== ANY && c[k] ? WX.get(c[k][0], c[k][1]).catch(() => null) : Promise.resolve(null));
    Promise.all([get(fromKey), get(toKey)]).then(([a, b]) => {
      if (token !== wxToken) return;
      if (!a) { d.wx.hidden = true; wxAt = 0; return; }
      d.wx.hidden = false;
      d.wx.innerHTML =
        `<div class="d-wx-main"><span class="d-wx-ic">${a.icon}</span><span class="d-wx-t">${a.temp}°</span>
           <span class="d-wx-l">${esc(a.label)}<small>${esc(places.get(fromKey) || "")}</small></span></div>` +
        `<div class="d-wx-meta">Wind ${a.wind} km/h${a.rain != null ? " · Rain chance " + a.rain + "% (next 3 h)" : ""}</div>` +
        (b ? `<div class="d-wx-to"><span class="d-wx-ic s">${b.icon}</span>${esc(places.get(toKey))} ${b.temp}° · ${esc(b.label)}</div>` : "");
    });
  }

  /* ---------- Map ---------- */
  // In the Glass theme (wide screens) the panel floats over the map, so keep the route clear of it.
  const glassWide = () => window.themeUI && window.themeUI.get() === "glass" && window.innerWidth > 800;
  const themeKey = () => (glassWide() ? "g" : "n");
  const mapPad = () => (glassWide() ? { tl: [Math.min(410, window.innerWidth * 0.42) + 60, 150], br: [70, 170] } : { tl: [70, 150], br: [70, 160] });

  function updateMap(run) {
    if (!mapCtl || !places.size) return;
    const fromKey = el.from.value, toKey = el.to.value;
    const trip = detail ? detail.it.bus : lastView && lastView.next && lastView.next.bus;
    mapCtl.update({
      places, fromKey, toKey, trip,
      color: detail ? detail.color : trip ? UI.colorOf(trip.name) : "#2563eb",
      // list: centre on the stop you wait at (zoomed in). bus open: fit that bus's whole route.
      fitKey: (detail ? fromKey + ">" + toKey + "#" + detail.it.bus.name + detail.it.stop.time : "list:" + fromKey) + "|" + themeKey(),
      focusZoom: detail ? 0 : 14,
      buses: run, userPos,
    });
  }

  function showPin(key, label, served) {
    pinKey = key;
    const isFrom = key === el.from.value, isTo = key === el.to.value;
    d.pin.innerHTML = `
      <div class="d-pin-name">${esc(label)}</div>
      <div class="d-pin-sub">${served ? (isFrom ? "You're waiting here" : isTo ? "Your destination" : "Bus stop") : "No bus times for this stop yet"}</div>
      <div class="d-pin-act">
        <button type="button" data-a="from" ${served && !isFrom ? "" : "disabled"}>Wait here</button>
        <button type="button" data-a="to" ${served && !isFrom && !isTo ? "" : "disabled"}>Go here</button>
        <button type="button" data-a="x" class="x" aria-label="Close">✕</button>
      </div>`;
    d.pin.hidden = false;
  }

  function locateMe() {
    toast("Finding you…");
    MAP.locate().then((pos) => {
      userPos = pos;
      const n = MAP.nearest(pos, [...places.keys()]);
      if (n && n.km <= MAP.NEAR_KM) {
        el.from.value = n.key;
        if (el.to.value === n.key) el.to.value = ANY;
        onSelectionChange();
        mapCtl.view(pos, 13);
        toast(`Nearest stop: ${places.get(n.key)} (${n.km.toFixed(1)} km)`);
      } else {
        mapCtl.view(pos, 12);
        toast(n ? "No bus stop within 15 km of you" : "Stop locations aren't loaded yet");
      }
      mapCtl.setUser(pos);
      if (detail) renderDetail();
    }).catch((e) => toast(e && e.message === "unsupported" ? "Location isn't available on this device" : "Couldn't get your location. Check permission."));
  }

  /* ---------- Main update (called from app.js render) ---------- */
  function refresh(force) {
    if (!buses.length || !places.size) return;
    const now = UI.nowMin();
    const run = running(now);
    renderStats(lastView, run, now);
    updateMap(run);
    refreshWeather(!!force);
  }

  function update() {
    if (!mq.matches) return;
    if (!started) start();
    if (!buses.length || !places.size) return;
    UI.assignColors();
    const sig = el.from.value + ">" + el.to.value;
    const sigChanged = sig !== lastSig;
    lastSig = sig;
    if (sigChanged && detail) { detail = null; }   // a different route: leave the stop view
    renderBody(sigChanged);
    refresh(false);
  }

  function start() {
    started = true;
    tick();
    setInterval(tick, 1000);
    mapCtl = MAP.create(d.map, {
      labelZoom: 11, zoomControl: false, attribution: "bottomright",
      pad: mapPad,
      colorOf: UI.colorOf,
      onPinClick: showPin,
    });
    MAP.onData(() => { if (buses.length) { refresh(true); } });

    d.body.addEventListener("click", (e) => {
      const pair = e.target.closest("[data-pair]");
      if (pair) { const [f, t2] = pair.dataset.pair.split("|"); el.from.value = f; el.to.value = t2; onSelectionChange(); return; }
      const jy = e.target.closest("[data-j]");
      if (jy) {
        d.body.querySelectorAll(".m-jy.sel").forEach((x) => x.classList.remove("sel"));
        jy.classList.add("sel");
        mapCtl.showJourney(UI.journeyAt(+jy.dataset.j));
        return;
      }
      const t = e.target.closest("[data-i]");
      if (t && refs[t.dataset.i]) openDetail(refs[t.dataset.i]);
    });
    d.body.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const t = e.target.closest("[data-i]");
      if (t && refs[t.dataset.i]) { e.preventDefault(); openDetail(refs[t.dataset.i]); }
    });

    d.pin.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-a]");
      if (!b || b.disabled) return;
      if (b.dataset.a === "from") {
        el.from.value = pinKey;
        if (el.to.value === pinKey) el.to.value = ANY;
        onSelectionChange();
      } else if (b.dataset.a === "to") {
        el.to.value = pinKey;
        onSelectionChange();
      }
      d.pin.hidden = true;
    });
    d.locate.addEventListener("click", locateMe);

    window.addEventListener("popstate", () => { if (detail) closeDetail(); });
    window.addEventListener("resize", () => { if (mq.matches) mapCtl.invalidate(); });
    document.addEventListener("busselection", () => mapCtl && mapCtl.clearJourney());
    document.addEventListener("themechange", () => { if (!mq.matches) return; mapCtl.invalidate(); setTimeout(() => { mapCtl.invalidate(); refresh(false); }, 50); });
  }

  mq.addEventListener("change", () => { if (mq.matches) { update(); if (started) mapCtl.invalidate(); } });

  window.dashUI = { update };
})();

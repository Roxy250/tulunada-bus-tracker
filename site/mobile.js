"use strict";

/* Phone UI (max-width: 480px): map on top + draggable bottom sheet.
   Uses app.js (data), shared.js (cards, route view) and map.js (map). */
(function () {
  const mq = window.matchMedia("(max-width: 480px)");
  const UI = window.BusUI, MAP = window.BusMap;

  const $m = (id) => document.getElementById(id);
  const m = {
    app: $m("mApp"), map: $m("map"), search: $m("mSearch"), searchMain: $m("mSearchMain"),
    searchSub: $m("mSearchSub"), locate: $m("mLocate"), themeBtn: $m("mTheme"), pickBar: $m("mPickBar"), pickCancel: $m("mPickCancel"), toast: $m("mToast"),
    sheet: $m("mSheet"), grab: $m("mGrab"), body: $m("mBody"),
    picker: $m("mPicker"), pickerClose: $m("mPickerClose"), pickerTitle: $m("mPickerTitle"),
    pickerSearch: $m("mPickerSearch"), pickerList: $m("mPickerList"),
  };

  let started = false, mapCtl = null;
  let userPos = null;              // [lat, lng] after "Locate me"
  let state = "peek", prevState = "half";
  let picking = false;
  let peekY = 0;
  let vh = 0, fullH = 0, halfY = 0, y = 0;
  let detail = null;               // { it, color }
  let refs = [];                   // items behind data-i attributes
  let lastNext = null;

  let toastTimer = 0;
  function toast(msg) {
    m.toast.textContent = msg;
    m.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { m.toast.hidden = true; }, 2800);
  }

  /* ---------- Bottom sheet geometry + drag ---------- */
  const yFor = (st) => (st === "full" ? 0 : st === "peek" ? peekY : halfY);
  function measure() {
    vh = window.innerHeight;
    fullH = m.sheet.offsetHeight;
    halfY = Math.max(0, fullH - Math.round(vh * 0.52));
    peekY = Math.max(halfY, fullH - 150);                         // only the handle and the From/To buttons show
    y = yFor(state);
  }
  function apply() {
    m.sheet.style.transform = `translateY(${y}px)`;
    m.sheet.classList.toggle("full", state === "full");
    m.sheet.classList.toggle("half", state !== "full");
    m.sheet.classList.toggle("peek", state === "peek");
    const top = vh - fullH + y;
    m.app.style.setProperty("--sheet-top", top + "px");
    m.locate.classList.toggle("hide", top < vh * 0.3);
    if (m.themeBtn) m.themeBtn.classList.toggle("hide", top < vh * 0.3);
  }
  function snap(next) {
    state = next;
    y = yFor(state);
    apply();
  }

  let drag = null, suppressClick = false;

  // Shared drag core (used by the handle, the half-open sheet and the full sheet when scrolled to the top)
  function dragBegin(clientY, id) {
    drag = { id, startY: clientY, startOff: y, moved: false, s: [{ t: performance.now(), y: clientY }] };
  }
  function dragMove(clientY) {
    if (!drag) return;
    const dy = clientY - drag.startY;
    if (!drag.moved) {
      if (Math.abs(dy) < 6) return;
      drag.moved = true;
      m.sheet.classList.add("dragging");
    }
    y = Math.min(peekY, Math.max(0, drag.startOff + dy));
    apply();
    drag.s.push({ t: performance.now(), y: clientY });
    if (drag.s.length > 6) drag.s.shift();
  }
  function dragEnd() {
    const d = drag; drag = null;
    if (!d || !d.moved) return;
    m.sheet.classList.remove("dragging");
    suppressClick = true;
    setTimeout(() => { suppressClick = false; }, 60);
    const a = d.s[0], b = d.s[d.s.length - 1];
    const v = (b.y - a.y) / Math.max(1, b.t - a.t);               // px per ms, negative = up
    const order = ["full", "half", "peek"];
    let i = order.reduce((best, st, k) => (Math.abs(y - yFor(st)) < Math.abs(y - yFor(order[best])) ? k : best), 0);
    if (Math.abs(v) > 0.4) i = Math.max(0, Math.min(2, order.indexOf(state) + (v < 0 ? -1 : 1)));   // a flick moves one step
    snap(order[i]);
  }

  function bindSheet() {
    // Mouse / pen / touch on the handle, or anywhere on the half-open sheet (pointer events on window,
    // so the drag keeps working when the pointer leaves the sheet).
    const move = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      if (drag.fromBody && !drag.moved && e.clientY - drag.startY < -6) { stopPointer(); drag = null; return; }  // scrolling up
      dragMove(e.clientY);
    };
    const end = (e) => { if (drag && (!e || e.pointerId === drag.id)) { stopPointer(); dragEnd(); } };
    const stopPointer = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
    m.sheet.addEventListener("pointerdown", (e) => {
      if (e.button > 0 || e.pointerType === "touch" && state === "full") return;   // full + touch: handled below
      const onGrab = !!e.target.closest("#mGrab");
      if (state === "full" && !onGrab && m.body.scrollTop > 0) return;              // list is scrolled: let it scroll
      dragBegin(e.clientY, e.pointerId);
      drag.fromBody = state === "full" && !onGrab;                                  // from the list: only a downward pull counts
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", end);
      window.addEventListener("pointercancel", end);
    });
    m.sheet.addEventListener("click", (e) => { if (suppressClick) { e.stopPropagation(); e.preventDefault(); } }, true);

    // Touch screens: when the sheet is full and the list is at the top, pulling DOWN anywhere drags the
    // sheet down. (Needs touch events: the browser would otherwise treat the pull as scrolling.)
    let t = null;
    m.body.addEventListener("touchstart", (e) => {
      // only a pull that STARTS with the list already at the top moves the sheet (otherwise it just scrolls)
      t = state === "full" && e.touches.length === 1 && m.body.scrollTop <= 0 ? { y: e.touches[0].clientY, active: false } : null;
    }, { passive: true });
    m.body.addEventListener("touchmove", (e) => {
      if (!t) return;
      const cy = e.touches[0].clientY;
      if (!t.active) {
        if (m.body.scrollTop <= 0 && cy - t.y > 6) { t.active = true; dragBegin(cy, -1); } else return;
      }
      if (e.cancelable) e.preventDefault();
      dragMove(cy);
    }, { passive: false });
    const touchDone = () => { if (t && t.active) dragEnd(); t = null; };
    m.body.addEventListener("touchend", touchDone);
    m.body.addEventListener("touchcancel", touchDone);

    const toggleSheet = () => snap(state === "half" ? "full" : "half");   // peek and full go to half
    m.grab.addEventListener("click", toggleSheet);
    m.grab.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleSheet(); }
    });
  }

  /* ---------- List + detail (views come from shared.js) ---------- */
  function renderList() {
    const fromKey = el.from.value, toKey = el.to.value;
    const view = buildView(fromKey, toKey, UI.nowMin());
    refs = [];
    lastNext = view.next || null;
    m.body.innerHTML = UI.listHtml(view, fromKey, toKey, UI.nowMin(), refs, { pills: true });
  }

  function boardKey(stops) {
    if (userPos) {
      const n = MAP.nearest(userPos, stops.map((s) => s.key));
      if (n && n.km <= MAP.NEAR_KM) return n.key;
    }
    return el.from.value;
  }

  function renderDetail() {
    UI.renderDetail(m.body, detail, boardKey(detail.it.bus.stops));
    m.sheet.style.setProperty("--route", detail.color);
    m.body.querySelector(".js-back").addEventListener("click", goBack);
  }

  function openDetail(it) {
    detail = { it, color: UI.colorOf(it.bus.name) };
    prevState = state;
    try { history.pushState({ d: 1 }, ""); } catch (_) { /* ignore */ }
    m.sheet.classList.add("detail");
    renderDetail();
    m.body.scrollTop = 0;
    snap("full");
    updateMap(true);
  }
  function closeDetail() {
    if (!detail) return;
    detail = null;
    m.sheet.classList.remove("detail");
    m.sheet.style.removeProperty("--route");
    renderList();
    snap(prevState);
    updateMap(true);
  }
  function goBack() {
    if (history.state && history.state.d) history.back(); else closeDetail();
  }

  /* ---------- Map ---------- */
  // True when we know where the person is and a stop is within reach: the map is then centred on them.
  const nearUser = () => {
    if (!userPos) return false;
    const n = MAP.nearest(userPos, [...places.keys()]);
    return !!n && n.km <= MAP.NEAR_KM;
  };
  function updateMap() {
    if (!mapCtl || !places.size) return;
    const fromKey = el.from.value, toKey = el.to.value;
    const trip = detail ? detail.it.bus : lastNext && lastNext.bus;
    mapCtl.update({
      places, fromKey, toKey, trip,
      color: detail ? detail.color : trip ? UI.colorOf(trip.name) : "#2563eb",
      // list: centre on the stop you wait at (zoomed in). bus open: fit that bus's whole route.
      fitKey: detail ? fromKey + ">" + toKey + "#" + detail.it.bus.name + detail.it.stop.time : "list:" + fromKey + (nearUser() ? ":u" : ""),
      focusZoom: detail ? 0 : 15,
      centerUser: !detail && nearUser(),
      userPos,
    });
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
        mapCtl.view(pos, 15);
        toast(`Nearest stop: ${places.get(n.key)} (${n.km.toFixed(1)} km)`);
      } else {
        mapCtl.view(pos, 12);
        toast(n ? "No bus stop within 15 km of you" : "Stop locations aren't loaded yet");
      }
      mapCtl.setUser(pos);
      if (detail) renderDetail();
    }).catch((e) => toast(e && e.message === "unsupported" ? "Location isn't available on this device" : "Couldn't get your location. Check permission."));
  }

  // On open, quietly ask for the location and pick the nearest stop (skipped if location is blocked).
  let autoDone = false;
  function autoLocate() {
    if (autoDone) return;
    autoDone = true;
    const go = () => MAP.locate().then((pos) => {
      userPos = pos;
      const n = MAP.nearest(pos, [...places.keys()]);
      if (n && n.km <= MAP.NEAR_KM) {
        el.from.value = n.key;
        if (el.to.value === n.key) el.to.value = ANY;
        onSelectionChange();
        toast(`Nearest stop: ${places.get(n.key)} (${n.km.toFixed(1)} km)`);
      }
      mapCtl.setUser(pos);
    }).catch(() => { /* blocked or unavailable: keep the saved stop */ });
    if (navigator.permissions && navigator.permissions.query) {
      navigator.permissions.query({ name: "geolocation" }).then((p) => { if (p.state !== "denied") go(); }).catch(go);
    } else go();
  }

  /* ---------- Search picker ---------- */
  function syncSearch() {
    const fromKey = el.from.value, toKey = el.to.value;
    m.searchMain.textContent = "To Where";
    m.searchSub.textContent = !fromKey ? "" : toKey === ANY ? "Waiting at " + places.get(fromKey) : places.get(fromKey) + " \u2192 " + places.get(toKey);
  }

  /* ---------- Stop picker (opened from the two buttons in the list header, or the search bar) ---------- */
  let pickWhich = "to";
  // Stops in route order (the order of stops.json), then any others A-Z.
  function stopsInRouteOrder() {
    const order = Object.keys(MAP.coords()).filter((k) => places.has(k));
    const rest = [...places.keys()].filter((k) => !order.includes(k)).sort((a, b) => places.get(a).localeCompare(places.get(b)));
    return order.concat(rest);
  }
  function openPicker(which) {
    pickWhich = which === "from" ? "from" : "to";
    m.toast.hidden = true;
    m.pickerTitle.textContent = pickWhich === "from" ? "Waiting at" : "Going to";
    m.pickerSearch.value = "";
    renderPickerList("");
    m.picker.hidden = false;
  }
  function renderPickerList(q) {
    const fromKey = el.from.value, toKey = el.to.value, cur = pickWhich === "from" ? fromKey : toKey;
    const other = pickWhich === "from" ? toKey : fromKey;
    const row = (k, extra) => `<button type="button" class="m-row${k === cur ? " cur" : ""}" data-k="${esc(k)}">${esc(places.get(k))}${extra || ""}${k === cur ? '<span class="tick">✓</span>' : ""}</button>`;
    const sec = (t) => `<div class="m-sec">${t}</div>`;
    const all = stopsInRouteOrder().filter((k) => k !== other);
    q = q.trim().toLowerCase();
    if (q) {
      const hits = all.filter((k) => places.get(k).toLowerCase().includes(q) || k.includes(q));
      m.pickerList.innerHTML = hits.length ? hits.map((k) => row(k)).join("") : `<p class="m-empty">No stop matches "${esc(q)}".</p>`;
      return;
    }
    let html = "";
    if (pickWhich === "to") {
      html += `<button type="button" class="m-row" data-onmap="1">Choose on map</button>`;
      if (toKey !== ANY) html += `<button type="button" class="m-row" data-k="${ANY}">Clear destination</button>`;
    }
    if (pickWhich === "from") html += `<button type="button" class="m-row locate" data-locate="1">Use my location</button>`;
    if (userPos) {
      const near = all.map((k) => ({ k, d: MAP.km(userPos, MAP.coords()[k] || [0, 0]) })).filter((x) => MAP.coords()[x.k]).sort((a, b) => a.d - b.d).slice(0, 3);
      if (near.length) html += sec("Near you") + near.map((x) => row(x.k, `<small>${x.d.toFixed(1)} km</small>`)).join("");
    }
    const rec = [];
    UI.recents().forEach((p) => p.forEach((k) => { if (!rec.includes(k) && all.includes(k)) rec.push(k); }));
    if (rec.length) html += sec("Recent") + rec.slice(0, 3).map((k) => row(k)).join("");
    html += sec("All stops, in route order") + all.map((k) => row(k)).join("");
    m.pickerList.innerHTML = html;
  }
  const closePicker = () => { m.picker.hidden = true; };
  function choose(key) {
    if (pickWhich === "from") { el.from.value = key; if (el.to.value === key) el.to.value = ANY; }
    else el.to.value = key;
    onSelectionChange();
    closePicker();
    if (detail) closeDetail();
  }

  // Tap a journey card: draw it on the map (rides, walks, where to change) and show the map.
  function showJourney(card) {
    const j = UI.journeyAt(+card.dataset.j);
    m.body.querySelectorAll(".m-jy.sel").forEach((x) => x.classList.remove("sel"));
    card.classList.add("sel");
    if (!j) return;
    snap("half");
    mapCtl.showJourney(j);
  }

  /* ---------- Choose the destination by tapping a stop on the map ---------- */
  function startPickOnMap() {
    closePicker();
    if (detail) closeDetail();
    picking = true;
    m.app.classList.add("picking");
    m.pickBar.hidden = false;
    mapCtl.fitAll && mapCtl.fitAll();
  }
  function endPickOnMap() {
    picking = false;
    m.app.classList.remove("picking");
    m.pickBar.hidden = true;
  }
  function pickOnMap(key) {
    if (key === el.from.value) { toast("That's where you're waiting. Tap another stop."); return; }
    endPickOnMap();
    el.to.value = key;
    onSelectionChange();
    snap("half");
    toast("Going to " + places.get(key));
  }

  /* ---------- Main update (called from app.js render) ---------- */
  function update() {
    if (!mq.matches) return;
    if (!started) start();
    if (!buses.length || !places.size) return;
    UI.assignColors();
    syncSearch();
    if (detail) UI.patchDetail(m.body, detail); else renderList();
    updateMap();
  }

  function start() {
    started = true;
    measure(); apply();
    mapCtl = MAP.create(m.map, {
      labelZoom: 13, attribution: "topright",
      colorOf: UI.colorOf,
      pad: () => ({ tl: [50, 90], br: [50, state === "peek" ? 170 : state === "half" ? Math.round(vh * 0.52) + 20 : 50] }),
      onPinClick: (key) => { if (picking) pickOnMap(key); },
    });
    MAP.whenReady(autoLocate);
    bindSheet();

    m.body.addEventListener("click", (e) => {
      const pick = e.target.closest("[data-pick]");
      if (pick) { openPicker(pick.dataset.pick); return; }
      if (e.target.closest("[data-swap]")) { if (el.to.value !== ANY) { const a = el.from.value; el.from.value = el.to.value; el.to.value = a; onSelectionChange(); } return; }
      const pair = e.target.closest("[data-pair]");
      if (pair) { const [f, t2] = pair.dataset.pair.split("|"); el.from.value = f; el.to.value = t2; onSelectionChange(); return; }
      const jy = e.target.closest("[data-j]");
      if (jy) { showJourney(jy); return; }
      const t = e.target.closest("[data-i]");
      if (t && refs[t.dataset.i]) openDetail(refs[t.dataset.i]);
    });
    document.addEventListener("busselection", () => mapCtl && mapCtl.clearJourney());
    m.body.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const t = e.target.closest("[data-i]");
      if (t && refs[t.dataset.i]) { e.preventDefault(); openDetail(refs[t.dataset.i]); }
    });

    m.search.addEventListener("click", () => openPicker("to"));
    m.search.addEventListener("keydown", (e) => { if (e.key === "Enter") openPicker("to"); });
    m.pickerClose.addEventListener("click", closePicker);
    m.pickerSearch.addEventListener("input", () => renderPickerList(m.pickerSearch.value));
    m.pickerList.addEventListener("click", (e) => {
      if (e.target.closest("[data-locate]")) { closePicker(); locateMe(); return; }
      if (e.target.closest("[data-onmap]")) { startPickOnMap(); return; }
      const t = e.target.closest("[data-k]");
      if (t) choose(t.dataset.k);
    });
    m.locate.addEventListener("click", locateMe);
    m.pickCancel.addEventListener("click", endPickOnMap);
    m.themeBtn.addEventListener("click", () => {
      const order = ["light", "system", "dark", "glass"], cur = window.themeUI.get();
      window.themeUI.set(order[(order.indexOf(cur) + 1) % order.length]);
      const names = { light: "Light", system: "System", dark: "Dark", glass: "Liquid glass" };
      toast(names[window.themeUI.get()] + " theme");
    });

    window.addEventListener("popstate", () => { if (detail) closeDetail(); });
    window.addEventListener("resize", () => { if (!mq.matches) return; measure(); apply(); mapCtl.invalidate(); });
    window.addEventListener("orientationchange", () => setTimeout(() => { measure(); apply(); mapCtl.invalidate(); }, 250));
  }

  mq.addEventListener("change", () => { if (mq.matches) { update(); if (started) { measure(); apply(); mapCtl.invalidate(); } } });

  window.mobileUI = { update, _test: { etaParts: UI.etaParts, busPosition: UI.busPosition, km: MAP.km } };
})();

"use strict";

/* Pieces used by BOTH the phone UI (mobile.js) and the desktop dashboard (dashboard.js):
   bus colours, countdown text, estimated bus position, the bus cards and the route schematic.
   Needs app.js first (buses, places, ANY, el, buildView, esc, toMinutes). */
window.BusUI = (function () {
  const PALETTE = ["#15803d", "#1d4ed8", "#c2410c", "#7e22ce", "#be123c", "#0f766e", "#a16207",
                   "#0369a1", "#9d174d", "#4d7c0f", "#b91c1c", "#4338ca", "#334155", "#0e7490"];
  const ROW_H = 76;                       // px per stop row in the route schematic (keep in sync with --rowh)
  const colorMap = new Map();

  const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60; };
  const pad2 = (n) => String(n).padStart(2, "0");
  const cleanNote = (n) => n.replace(/^continues to\s*/i, "");
  const colorOf = (name) => colorMap.get(name) || PALETTE[0];
  const isRealtime = (/* it */) => false;   // hook for a future live feed; the pulse icon shows only when true

  function assignColors() {
    colorMap.clear();
    [...new Set(buses.map((b) => b.name))].sort().forEach((n, i) => colorMap.set(n, PALETTE[i % PALETTE.length]));
  }

  function etaParts(it, kind, now) {
    if (kind === "prev") {
      const d = Math.max(0, Math.floor(now - it.min));
      return d < 60 ? { num: String(d), unit: "min ago" } : { num: Math.floor(d / 60) + ":" + pad2(d % 60), unit: "hr ago" };
    }
    if (it.tomorrow) return { num: it.stop.time, unit: "tomorrow" };
    const d = Math.floor(it.min - now);
    if (d < 1) return { num: "Now", unit: "" };
    if (d < 60) return { num: String(d), unit: "min" };
    return { num: Math.floor(d / 60) + ":" + pad2(d % 60), unit: "hr" };
  }
  const etaSub = (it, e) => (it.tomorrow ? e.unit : e.unit ? `${e.unit} · ${it.stop.time}` : it.stop.time);

  // Fractional stop index where the bus should be now, estimated from the timetable (null if not running).
  function busPosition(stops, now) {
    let a = -1, b = -1;
    stops.forEach((s, i) => {
      if (!s.time) return;
      if (toMinutes(s.time) <= now) a = i;
      else if (b < 0) b = i;
    });
    if (a < 0 || b < 0) return null;
    const ta = toMinutes(stops[a].time), tb = toMinutes(stops[b].time);
    return { pos: a + ((now - ta) / (tb - ta)) * (b - a), a, b, frac: (now - ta) / (tb - ta), next: stops[b], mins: tb - now };
  }

  /* ---------- Recent routes ---------- */
  const RECENT_KEY = "tulunada_recent";
  function recents() {
    try { return JSON.parse(safeGet(RECENT_KEY) || "[]").filter((p) => Array.isArray(p) && places.has(p[0]) && places.has(p[1])); }
    catch (_) { return []; }
  }
  function rememberRoute(from, to) {          // called by app.js whenever the choice changes
    if (!from || !to || to === ANY || !places.has(from) || !places.has(to)) return;
    const list = recents().filter((p) => !(p[0] === from && p[1] === to));
    list.unshift([from, to]);
    safeSet(RECENT_KEY, JSON.stringify(list.slice(0, 6)));
  }

  /* ---------- Cards + list ---------- */
  const minutesBetween = (a, b) => { let m = toMinutes(b) - toMinutes(a); if (m < 0) m += 1440; return m; };
  const fmtDur = (m) => (m < 60 ? m + " min" : Math.floor(m / 60) + "h " + pad2(m % 60) + "m");

  // "Arrives 21:04 · 1h 42m" (or "→ Karkala · 21:04 · 1h 42m" when no destination is chosen)
  function arrivalText(it) {
    const last = [...it.bus.stops].reverse().find((s) => s.time);
    const dest = it.destStop && it.destStop.time ? it.destStop : last;
    if (!dest || !dest.time || dest === it.stop) return "→ " + it.bus.to;
    const desk = window.matchMedia("(min-width: 481px)").matches;
    const dur = desk ? "" : " \u00b7 " + fmtDur(minutesBetween(it.stop.time, dest.time));
    return `Reaches ${dest.label} at ${dest.time}${dur}`;
  }

  const CHEV = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';

  function cardHtml(it, kind, now, refs, tag) {
    const color = colorOf(it.bus.name);
    const e = etaParts(it, kind, now);
    const note = "";   // the "Continues to ..." note is shown inside the bus view, not on the card
    const long = it.bus.name.length > 11 ? " long" : "";
    const pulse = isRealtime(it) ? '<span class="m-pulse" title="Live"></span>' : "";
    refs.push(it);
    return `<article class="m-card ${kind}" style="--c:${color}" data-i="${refs.length - 1}" tabindex="0" role="button">
      <div class="m-card-l">
        <div class="m-num${long}">${esc(it.bus.name)}${tag ? `<span class="m-tag">${esc(tag)}</span>` : ""}</div>
        <div class="m-dir">${esc(arrivalText(it))}${esc(note)}</div>
      </div>
      <div class="m-card-r">
        <div class="m-eta-row">${pulse}<span class="m-eta">${esc(e.num)}</span></div>
        <span class="m-unit">${esc(etaSub(it, e))}</span>
      </div>
    </article>`;
  }

  /* ---------- Journeys (trips that need a bus change) ---------- */
  let journeys = [];
  const hm = (m) => String(Math.floor(m / 60) % 24).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
  const journeyAt = (i) => journeys[i];
  function findJourneys(fromKey, toKey, now) {
    const MAP = window.BusMap;
    if (!window.Journey || !MAP || !MAP.coords || !Object.keys(MAP.coords()).length) return { options: [], tomorrow: false };
    return Journey.find({ buses, coords: MAP.coords(), km: MAP.km, pathKm: MAP.pathKm, label: (k) => places.get(k) || k, from: fromKey, to: toKey, now });
  }
  function journeyCard(j, tomorrow) {
    const i = journeys.push(j) - 1;
    const steps = j.legs.map((l, n) => {
      const wait = n > 0 ? `<small class="m-wait">Wait ${fmtDur(l.waitBefore)} for the next bus</small>` : "";
      const walk = l.walk ? `<div class="m-jstep walk"><span class="m-jdot"></span><div>Walk about ${l.walk.m} m (${l.walk.min} min) to <b>${esc(l.walk.to)}</b></div></div>` : "";
      return `<div class="m-jstep bus" style="--c:${colorOf(l.bus.name)}"><span class="m-jdot"></span>
        <div><b>${esc(l.bus.name)}</b> · ${hm(l.dep)} from ${esc(l.from.label)}${wait}
        <span class="m-jto">Get down at <b>${esc(l.to.label)}</b> ${hm(l.arr)}</span></div></div>${walk}`;
    }).join("");
    const title = j.changes === 0 ? "Direct bus" : j.changes === 1 ? "1 change" : j.changes + " changes";
    const stats = [j.changes ? `Waiting ${fmtDur(j.wait)}` : "", j.walkM ? `Walking ${j.walkM} m` : "", j.km ? `${j.km} km` : ""].filter(Boolean).join(" · ");
    return `<article class="m-jy" data-j="${i}" tabindex="0">
      <div class="m-jhead"><b>${title}</b>${j.tag ? `<span class="m-jtag">${esc(j.tag)}</span>` : ""}
        <span class="m-jtime">${tomorrow ? "Tomorrow " : ""}${hm(j.depart)} → ${hm(j.arrive)} · ${fmtDur(j.dur)}</span></div>
      <div class="m-jsteps">${steps}</div>${stats ? `<div class="m-jfoot">${esc(stats)}</div>` : ""}
    </article>`;
  }

  // The whole list view. opts.pills = true makes the title two tappable buttons (phone).
  // `refs` collects the items behind data-i.
  function listHtml(view, fromKey, toKey, now, refs, opts) {
    opts = opts || {};
    const fromLabel = places.get(fromKey), toLabel = toKey === ANY ? "" : places.get(toKey);
    const title = esc(fromLabel) + (toLabel ? " → " + esc(toLabel) : "");
    const route = opts.pills
      ? `<div class="m-route">
           <button type="button" class="m-pill-btn" data-pick="from" aria-label="Change the stop you wait at">${esc(fromLabel)}${CHEV}</button>
           <span class="m-arrow" aria-hidden="true">→</span>
           <button type="button" class="m-pill-btn" data-pick="to" aria-label="Change the destination">${esc(toLabel || "Where to?")}${CHEV}</button>
           <button type="button" class="m-swap" data-swap="1" aria-label="Swap" ${toKey === ANY ? "disabled" : ""}>⇅</button>
         </div>`
      : `<div class="m-h1">${title}</div>`;
    const chips = recents().filter((p) => !(p[0] === fromKey && p[1] === toKey)).slice(0, 3)
      .map((p) => `<button type="button" class="m-chip" data-pair="${esc(p[0])}|${esc(p[1])}">${esc(places.get(p[0]))} → ${esc(places.get(p[1]))}</button>`).join("");
    const head = (sub) => `<div class="m-list-head">${route}<div class="m-h2">${sub}</div>${chips ? `<div class="m-chips">${chips}</div>` : ""}</div>`;

    journeys = [];
    const jr = toKey !== ANY ? findJourneys(fromKey, toKey, now) : { options: [], tomorrow: false };
    if (!view.all.length) {
      if (!jr.options.length) return head("") + `<p class="m-empty">No bus or connection found for this trip yet.</p>`;
      return head(`No direct bus · ${jr.options.length === 1 ? "one way" : jr.options.length + " ways"} with a change · scheduled times`) +
        `<div class="m-label">Ways to get there</div>` + jr.options.map((j) => journeyCard(j, jr.tomorrow)).join("");
    }
    let html = head(`${view.all.length} buses today · scheduled times · tap a bus for its stops`);

    const lastIt = view.all[view.all.length - 1];
    const isLast = (it) => !it.tomorrow && it.bus === lastIt.bus && it.min === lastIt.min;
    const tag = (it) => (isLast(it) ? "Last bus today" : "");

    if (view.next.tomorrow) {
      html += `<div class="m-banner"><b>No more buses today.</b><span>First bus tomorrow at ${esc(view.next.stop.time)}.</span></div>`;
    }
    if (view.prev) html += `<div class="m-label">${view.next.tomorrow ? "Last bus today" : "Just left"}</div>` + cardHtml(view.prev, "prev", now, refs);
    html += `<div class="m-label">${view.next.tomorrow ? "First bus tomorrow" : "Next bus"}</div>` + cardHtml(view.next, "next", now, refs, tag(view.next));
    if (view.later.length) html += `<div class="m-label">Then</div>` + view.later.map((it) => cardHtml(it, "later", now, refs, tag(it))).join("");

    const other = jr.options.filter((j) => j.changes > 0);
    if (other.length) html += `<div class="m-label">Faster with a change</div>` + other.map((j) => journeyCard(j, jr.tomorrow)).join("");

    html += `<div class="m-label">Full timetable</div>` + view.all.map((it, i) => {
      const first = it.bus.stops[0], last = it.bus.stops[it.bus.stops.length - 1];
      const st = view.next.tomorrow || i < view.nextIdx ? "past" : i === view.nextIdx ? "next" : "";
      refs.push(it);
      return `<button type="button" class="m-tt ${st}" style="--c:${colorOf(it.bus.name)}" data-i="${refs.length - 1}">
        <span class="m-tt-time">${esc(it.stop.time)}</span><span class="m-tt-dot"></span>
        <span class="m-tt-main"><b>${esc(it.bus.name)}</b>
        <small>${esc(first.label)}${first.time ? " " + esc(first.time) : ""} → ${esc(last.label)}${last.time ? " " + esc(last.time) : ""}</small></span>
      </button>`;
    }).join("");
    return html;
  }

  /* ---------- Route detail (vertical schematic) ---------- */
  const BUS_SVG = '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M5 3h14a2 2 0 0 1 2 2v11a2 2 0 0 1-1 1.7V20a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1v-1H8v1a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-2.3A2 2 0 0 1 4 16V5a2 2 0 0 1 1-2zm1 3v5h12V6H6zm1.5 7.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zm9 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z"/></svg>';
  const BACK_SVG = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>';

  // Fills `body` with the schematic for detail = { it, color }. bKey = stop where the person boards.
  function renderDetail(body, detail, bKey) {
    const bus = detail.it.bus, color = detail.color;
    const board = bus.stops.find((s) => s.key === bKey);
    const long = bus.name.length > 11 ? " long" : "";
    const note = bus.note ? ` · Continues to ${esc(cleanNote(bus.note))}` : "";
    body.innerHTML = `
      <header class="m-dhead" style="--c:${color}">
        <button type="button" class="m-back js-back" aria-label="Back to buses">${BACK_SVG}</button>
        <div class="m-dtitle">
          <div class="m-num${long}">${esc(bus.name)}</div>
          <div class="m-dir">→ ${esc(bus.to)}${note}</div>
        </div>
        <div class="m-card-r"><span class="m-eta js-eta"></span><span class="m-unit js-unit"></span></div>
      </header>
      <div class="m-dsum js-sum"></div>
      <div class="m-trip" style="--c:${color};--rowh:${ROW_H}px">
        <div class="m-line"></div><div class="m-line-ahead js-ahead"></div>
        ${bus.stops.map((s) => `
          <div class="m-stop ${s.key === bKey ? "board" : ""}">
            <span class="m-node"></span>
            <div class="m-sinfo">
              <div class="m-sname">${esc(s.label)}${s.key === bKey ? '<span class="m-you">You board here</span>' : ""}</div>
              <div class="m-stime">${s.time ? esc(s.time) : "—"}</div>
            </div>
          </div>`).join("")}
        <div class="m-bus js-bus" hidden><div class="m-bus-ic">${BUS_SVG}</div><div class="m-bus-label js-buslabel"></div></div>
      </div>
      <p class="m-foot">Bus position is estimated from the timetable. Live GPS isn't connected yet.</p>`;
    detail.board = board;
    detail.last = bus.stops[bus.stops.length - 1];
    patchDetail(body, detail);
  }

  // Update only the parts that change with time (no DOM rebuild).
  function patchDetail(body, detail) {
    const $ = (c) => body.querySelector(c);
    if (!detail || !$(".js-eta")) return;
    const it = detail.it, bus = it.bus, now = nowMin();
    const kind = !it.tomorrow && it.min <= now ? "prev" : "later";
    const e = etaParts(it, kind, now);
    $(".js-eta").textContent = e.num;
    $(".js-unit").textContent = etaSub(it, e);

    const rows = body.querySelectorAll(".m-stop");
    bus.stops.forEach((s, i) => rows[i] && rows[i].classList.toggle("passed", !it.tomorrow && !!s.time && toMinutes(s.time) <= now));

    const badge = $(".js-bus"), ahead = $(".js-ahead");
    const p = it.tomorrow ? null : busPosition(bus.stops, now);
    const firstT = bus.stops.find((s) => s.time), lastT = [...bus.stops].reverse().find((s) => s.time);
    let status = "";
    if (p) {
      const top = (p.pos + 0.5) * ROW_H;
      badge.hidden = false;
      badge.style.top = top + "px";
      ahead.style.setProperty("--ahead", top + "px");
      $(".js-buslabel").textContent = `~${Math.max(1, Math.ceil(p.mins))} min to ${p.next.label}`;
      status = "On its way · estimated position";
    } else {
      badge.hidden = true;
      ahead.style.setProperty("--ahead", ROW_H / 2 + "px");
      if (firstT && !it.tomorrow && now < toMinutes(firstT.time)) status = `Starts at ${esc(firstT.time)}`;
      else if (lastT && !it.tomorrow && now >= toMinutes(lastT.time)) { status = "Trip finished"; ahead.style.setProperty("--ahead", (bus.stops.length - 0.5) * ROW_H + "px"); }
      else if (it.tomorrow) status = "Tomorrow's trip";
    }
    const b = detail.board;
    $(".js-sum").innerHTML = `Boarding at <b>${esc(b ? b.label : "")}</b>${b && b.time ? " · " + esc(b.time) : ""}` +
      `${detail.last && detail.last.time ? " · arrives " + esc(detail.last.label) + " " + esc(detail.last.time) : ""}` +
      `${status ? "<br>" + status : ""}`;
  }

  return { journeyAt, PALETTE, ROW_H, nowMin, pad2, cleanNote, colorOf, assignColors, isRealtime, etaParts, etaSub,
           busPosition, cardHtml, listHtml, renderDetail, patchDetail, recents, rememberRoute, fmtDur, minutesBetween };
})();

"use strict";

/* Data + logic shared by every screen: loads the CSV, builds the buses, works out which bus is next.
   Screens: mobile.js (phone) and dashboard.js (desktop). They read `buses`, `places` and the two <select>s. */

/* ---------- Config ---------- */
const CSV_URL = "data/bus_schedule.csv";   // the bus times
const TIME_RE = /^\d{1,2}:\d{2}$/;
const ANY = "__any__";
const LATER_COUNT = 5;

// Accepted column names for each field (first match wins). Any other column = a stop.
const ALIASES = {
  bus_name: ["bus_name", "bus", "name"],
  from: ["source", "from"],
  to: ["destination", "to"],
  departure: ["departure_time", "departure"],
  arrival: ["arrival_time", "arrival"],
  note: ["extended_route", "extended", "continues_to"],
};
const META = new Set(Object.values(ALIASES).flat());

/* ---------- State ---------- */
let buses = [];          // [{name, from, to, note, stops:[{key,label,time|null}]}]
let places = new Map();  // lowercase key -> display label

/* ---------- DOM (the two selects hold the current choice for every screen) ---------- */
const $ = (id) => document.getElementById(id);
const el = { from: $("fromSel"), to: $("toSel"), swap: $("swapBtn"), refresh: $("refreshBtn"), updated: $("lastUpdated"), error: $("loadError") };

/* ---------- Helpers ---------- */
const esc = (s) => String(s).replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const titleCase = (s) => s.trim().replace(/\s+/g, " ").toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
const toMinutes = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
const fmtTime = (t) => { const [h, m] = t.split(":"); return h.padStart(2, "0") + ":" + m; };
const safeGet = (k) => { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } };
const safeSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* storage blocked */ } };

/* ---------- CSV parsing (quotes, blank rows, BOM) ---------- */
function parseCSV(text) {
  const rows = [];
  let row = [], cur = "", inQ = false;
  text = text.replace(/^﻿/, "");
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') inQ = false;
      else cur += c;
    } else if (c === '"') inQ = true;
    else if (c === ",") { row.push(cur.trim()); cur = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cur.trim()); cur = "";
      if (row.some((v) => v !== "")) rows.push(row);
      row = [];
    } else cur += c;
  }
  row.push(cur.trim());
  if (row.some((v) => v !== "")) rows.push(row);
  return rows;
}

/* ---------- Build buses from rows ---------- */
function buildBuses(rows) {
  buses = [];
  places = new Map();
  if (rows.length < 2) return;

  const headers = rows[0].map((h) => h.toLowerCase());
  const col = (field) => { for (const a of ALIASES[field]) { const i = headers.indexOf(a); if (i >= 0) return i; } return -1; };
  const idx = Object.fromEntries(Object.keys(ALIASES).map((f) => [f, col(f)]));
  const stopCols = headers.map((h, i) => ({ h, i })).filter((c) => c.h && !META.has(c.h));
  const seen = new Set();

  const place = (label) => {
    const key = label.trim().toLowerCase();
    if (!places.has(key)) places.set(key, titleCase(label));
    return key;
  };

  rows.slice(1).forEach((r, n) => {
    const get = (f) => (idx[f] >= 0 ? (r[idx[f]] || "").trim() : "");
    const name = get("bus_name"), from = get("from"), to = get("to");
    if (!name || !from || !to) { console.warn(`CSV row ${n + 2} skipped (needs bus name, source, destination)`); return; }

    const stops = [];
    const add = (label, time) => {
      if (time && !TIME_RE.test(time)) { console.warn(`CSV row ${n + 2}: bad time "${time}" ignored`); time = ""; }
      stops.push({ key: place(label), label: titleCase(label), time: time ? fmtTime(time) : null });
    };

    const mid = stopCols
      .map((c) => ({ label: c.h, time: (r[c.i] || "").trim() }))
      .filter((s) => TIME_RE.test(s.time))
      .sort((a, b) => toMinutes(a.time) - toMinutes(b.time));

    add(from, get("departure"));
    mid.forEach((s) => add(s.label, s.time));
    add(to, get("arrival"));

    const sig = [name, from, to, stops.map((s) => s.time).join("|")].join("#").toLowerCase();
    if (seen.has(sig)) return;               // ignore exact duplicate rows
    seen.add(sig);

    buses.push({ name: titleCase(name), from: titleCase(from), to: titleCase(to), note: get("note"), stops });
  });
}

/* ---------- Core logic: what to show for a stop (+ optional destination) ---------- */
function buildView(fromKey, toKey, nowMin) {
  const all = [];
  buses.forEach((bus) => {
    const i = bus.stops.findIndex((s) => s.key === fromKey);
    if (i < 0 || !bus.stops[i].time) return;
    if (i === bus.stops.length - 1) return;      // bus ends here, you can't board it
    let destStop = null;
    if (toKey !== ANY) {
      const j = bus.stops.findIndex((s, k) => k > i && s.key === toKey);
      if (j < 0) return;
      destStop = bus.stops[j];
    }
    all.push({ bus, stop: bus.stops[i], destStop, min: toMinutes(bus.stops[i].time) });
  });
  all.sort((a, b) => a.min - b.min);

  const nextIdx = all.findIndex((it) => it.min > nowMin);
  let prev = null, next = null, later = [];

  if (!all.length) return { all, prev, next, later, nextIdx };

  if (nextIdx === -1) {                       // no more buses today: show first buses tomorrow
    prev = all[all.length - 1];
    next = { ...all[0], tomorrow: true };
    later = all.slice(1, 1 + LATER_COUNT).map((it) => ({ ...it, tomorrow: true }));
  } else {
    prev = nextIdx > 0 ? all[nextIdx - 1] : null;
    next = all[nextIdx];
    later = all.slice(nextIdx + 1, nextIdx + 1 + LATER_COUNT);
    const missing = LATER_COUNT - later.length;
    if (missing > 0) {                        // fill with tomorrow's early buses
      all.slice(0, Math.min(missing, nextIdx)).forEach((it) => later.push({ ...it, tomorrow: true }));
    }
  }
  return { all, prev, next, later, nextIdx };
}

/* ---------- Screens ---------- */
function render() {
  safeSet("tulunada_from", el.from.value);
  safeSet("tulunada_to", el.to.value);
  if (window.BusUI) BusUI.rememberRoute(el.from.value, el.to.value);
  if (el.swap) el.swap.disabled = el.to.value === ANY;
  if (window.dashUI) window.dashUI.update();
  if (window.mobileUI) window.mobileUI.update();
}

/* ---------- Dropdowns ---------- */
function fillSelects() {
  const sorted = [...places.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const opts = sorted.map(([k, l]) => `<option value="${esc(k)}">${esc(l)}</option>`).join("");
  const savedFrom = safeGet("tulunada_from"), savedTo = safeGet("tulunada_to") || ANY;

  el.from.innerHTML = opts;
  el.to.innerHTML = `<option value="${ANY}">Anywhere</option>` + opts;

  if (places.has(savedFrom)) el.from.value = savedFrom;
  else if (places.has("mangalore")) el.from.value = "mangalore";
  if (savedTo === ANY || places.has(savedTo)) el.to.value = savedTo;
  else if (places.has("karkala")) el.to.value = "karkala";
}

/* ---------- Data loading ---------- */
async function load() {
  if (el.refresh) el.refresh.classList.add("spin");
  try {
    const res = await fetch(CSV_URL + "?t=" + Date.now());
    if (!res.ok) throw new Error("HTTP " + res.status);
    buildBuses(parseCSV(await res.text()));
    if (!buses.length) throw new Error("No valid rows in CSV");
    fillSelects();
    if (el.error) el.error.hidden = true;
    if (el.updated) el.updated.textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
    render();
  } catch (err) {
    console.error(err);
    if (el.error) el.error.hidden = false;
  }
  if (el.refresh) setTimeout(() => el.refresh.classList.remove("spin"), 400);
}

/* ---------- Events ---------- */
function onSelectionChange() { render(); }
el.from.addEventListener("change", onSelectionChange);
el.to.addEventListener("change", onSelectionChange);
if (el.refresh) el.refresh.addEventListener("click", load);

if (el.swap) el.swap.addEventListener("click", () => {
  if (el.to.value === ANY) return;
  const a = el.from.value;
  el.from.value = el.to.value;
  el.to.value = a;
  onSelectionChange();
});

setInterval(render, 30000);   // keep countdowns fresh
load();

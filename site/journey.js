"use strict";
/* Journey planner: finds ways to get from one stop to another, with bus changes.
   It only looks at "buses" (each bus = a list of stops with times) and stop coordinates, so any route
   you add later (another CSV, another bus type) is picked up without changes here.

   How a change works
   - Two stops with the same key are the same stop.
   - Two different stops closer than WALK_M metres (about) can be walked between. Walk time = distance / 4.5 km/h.
   - You must arrive BUFFER minutes before the next bus leaves.
   - We search by number of buses (round 1 = one bus, round 2 = one change, round 3 = two changes) and keep a
     round only if it gets you there earlier than a simpler round did. */
window.Journey = (function () {
  const WALK_M = 400;        // longest walk between two stops
  const WALK_KMH = 4.5;
  const DETOUR = 1.3;        // straight line -> real walking distance (a guess, shown as "about")
  const BUFFER = 3;          // minutes to spare when changing buses
  const MAX_LEGS = 3;        // up to 2 changes
  const INF = 1e9;
  const mins = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };

  // For each stop key: other stops within WALK_M metres.
  function neighbours(coords, km) {
    const keys = Object.keys(coords), out = new Map();
    keys.forEach((a) => out.set(a, []));
    for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
      const m = Math.round(km(coords[keys[i]], coords[keys[j]]) * 1000 * DETOUR);
      if (m > 0 && m <= WALK_M) { out.get(keys[i]).push({ key: keys[j], m }); out.get(keys[j]).push({ key: keys[i], m }); }
    }
    return out;
  }
  const walkMin = (m) => Math.max(1, Math.round(m / 1000 / WALK_KMH * 60));

  // One search, starting at `now` (minutes after midnight).
  function search(buses, nb, from, to, now) {
    const best = new Map([[from, now]]), bestRound = new Map([[from, 0]]);
    const parents = [null], found = [];
    for (let k = 1; k <= MAX_LEGS; k++) {
      const arr = new Map(), par = new Map(), snap = new Map(best), snapRound = new Map(bestRound);
      buses.forEach((bus) => {
        let boarded = null;
        bus.stops.forEach((s, idx) => {
          if (!s.time) return;
          const t = mins(s.time);
          if (boarded && t < Math.min(arr.get(s.key) ?? INF, best.get(s.key) ?? INF)) {
            arr.set(s.key, t);
            par.set(s.key, { type: "bus", bus, board: boarded.idx, alight: idx, boardKey: boarded.key, prevRound: snapRound.get(boarded.key) });
          }
          if (!boarded && idx < bus.stops.length - 1 && snap.has(s.key)) {
            const need = snap.get(s.key) + (s.key === from && snapRound.get(s.key) === 0 ? 0 : BUFFER);
            if (t >= need) boarded = { idx, key: s.key };
          }
        });
      });
      Array.from(arr.keys()).forEach((key) => {            // then walk to a nearby stop
        (nb.get(key) || []).forEach(({ key: n, m }) => {
          const a = arr.get(key) + walkMin(m);
          if (a < Math.min(arr.get(n) ?? INF, best.get(n) ?? INF)) { arr.set(n, a); par.set(n, { type: "walk", from: key, m }); }
        });
      });
      parents.push(par);
      arr.forEach((t, key) => { best.set(key, t); bestRound.set(key, k); });
      if (arr.has(to)) found.push(build(parents, k, to));
    }
    return found;
  }

  function build(parents, k, key) {
    const legs = [];
    let cur = key, kk = k;
    while (kk > 0) {
      let p = parents[kk].get(cur), walk = null;
      if (p.type === "walk") { walk = { from: p.from, to: cur, m: p.m }; cur = p.from; p = parents[kk].get(cur); }
      legs.unshift({ bus: p.bus, board: p.board, alight: p.alight, walk });
      cur = p.boardKey; kk = p.prevRound;
    }
    return legs;
  }

  // Turn raw legs into something the screen can show.
  function describe(legs, now, pathKm, label) {
    let prevEnd = null, wait = 0, walk = 0, km = 0;
    const out = legs.map((l, i) => {
      const a = l.bus.stops[l.board], b = l.bus.stops[l.alight];
      const dep = mins(a.time), arr = mins(b.time);
      const w = l.walk ? { m: l.walk.m, min: walkMin(l.walk.m), from: label(l.walk.from), to: label(l.walk.to), fromKey: l.walk.from, toKey: l.walk.to } : null;
      const waitBefore = i === 0 ? dep - now : dep - prevEnd;
      if (i > 0) wait += waitBefore;
      if (w) walk += w.m;
      km += pathKm(a.key, b.key);
      prevEnd = arr + (w ? w.min : 0);
      return { bus: l.bus, from: a, to: b, dep, arr, walk: w, waitBefore };
    });
    const depart = out[0].dep, arrive = prevEnd;
    return { legs: out, changes: out.length - 1, depart, arrive, dur: arrive - depart, wait, walkM: walk, km: Math.round(km), firstWait: out[0].waitBefore };
  }

  /* find({ buses, coords, km, pathKm, label, from, to, now })
     -> { options: [...], tomorrow: bool }   options go from fewest changes to most. */
  function find(o) {
    if (!o.from || !o.to || o.from === o.to) return { options: [], tomorrow: false };
    const nb = neighbours(o.coords, o.km);
    let tomorrow = false, found = search(o.buses, nb, o.from, o.to, o.now);
    if (!found.length) { tomorrow = true; found = search(o.buses, nb, o.from, o.to, 0); }
    const options = found.map((legs) => describe(legs, tomorrow ? 0 : o.now, o.pathKm, o.label));
    options.forEach((x, i) => { x.tag = options.length > 1 ? (i === 0 ? "Fewest changes" : i === options.length - 1 ? "Fastest" : "") : ""; });
    return { options, tomorrow };
  }

  return { find, WALK_M, BUFFER, MAX_LEGS };
})();

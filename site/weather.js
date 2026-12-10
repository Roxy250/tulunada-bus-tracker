"use strict";

/* Small weather helper using Open-Meteo (free, no key, OpenStreetMap-friendly licence: https://open-meteo.com).
   Weather.get(lat, lng) -> Promise of { temp, wind, rain, label, icon }.  Answers are cached for 20 minutes. */
window.Weather = (function () {
  const TTL = 20 * 60 * 1000;
  const KEY = "tulunada_wx_v1";
  const mem = new Map();
  let disk = {};
  try { disk = JSON.parse(localStorage.getItem(KEY) || "{}"); } catch (_) { disk = {}; }

  const svg = (inner) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
  const CLOUD = '<path d="M7 18h10a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7 9.5 4.25 4.25 0 0 0 7 18z"/>';
  const ICON = {
    sun: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
    moon: svg('<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/>'),
    partly: svg('<circle cx="8" cy="8" r="2.8"/><path d="M8 2v1.5M2 8h1.5M3.8 3.8l1 1M12.2 3.8l-1 1"/><path d="M9 20h8.5a3.5 3.5 0 0 0 .5-6.96A4.8 4.8 0 0 0 9 12.8 3.6 3.6 0 0 0 9 20z"/>'),
    cloud: svg(CLOUD),
    rain: svg(CLOUD + '<path d="M8 20.5l-1 1.8M12 20.5l-1 1.8M16 20.5l-1 1.8"/>'),
    storm: svg(CLOUD + '<path d="M12.5 14l-2.5 4h3l-1.5 4"/>'),
    fog: svg('<path d="M4 9h16M3 13h18M5 17h14"/>'),
  };

  // WMO weather codes -> short text + icon
  function describe(code, isDay) {
    if (code === 0) return isDay ? { label: "Clear", icon: ICON.sun } : { label: "Clear night", icon: ICON.moon };
    if (code === 1) return isDay ? { label: "Mostly clear", icon: ICON.sun } : { label: "Mostly clear", icon: ICON.moon };
    if (code === 2) return { label: "Partly cloudy", icon: ICON.partly };
    if (code === 3) return { label: "Overcast", icon: ICON.cloud };
    if (code === 45 || code === 48) return { label: "Fog", icon: ICON.fog };
    if (code >= 51 && code <= 57) return { label: "Drizzle", icon: ICON.rain };
    if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return { label: code >= 80 ? "Showers" : "Rain", icon: ICON.rain };
    if (code >= 95) return { label: "Thunderstorm", icon: ICON.storm };
    return { label: "Cloudy", icon: ICON.cloud };
  }

  function parse(j) {
    const c = j && j.current;
    if (!c || typeof c.temperature_2m !== "number") throw new Error("bad weather data");
    const d = describe(c.weather_code, c.is_day === 1);
    // chance of rain over the next 3 hours (hourly list starts at midnight, local time)
    let rain = null;
    const h = j.hourly;
    if (h && h.time && h.precipitation_probability) {
      const i = h.time.findIndex((t) => t.slice(0, 13) === String(c.time).slice(0, 13));
      if (i >= 0) rain = Math.max(...h.precipitation_probability.slice(i, i + 3).filter((v) => v != null), 0);
    }
    return { temp: Math.round(c.temperature_2m), wind: Math.round(c.wind_speed_10m || 0), rain, label: d.label, icon: d.icon };
  }

  function get(lat, lng) {
    const k = lat.toFixed(2) + "," + lng.toFixed(2);
    const hit = mem.get(k) || disk[k];
    if (hit && Date.now() - hit.at < TTL) return Promise.resolve(hit.v);
    const url = "https://api.open-meteo.com/v1/forecast?latitude=" + lat.toFixed(3) + "&longitude=" + lng.toFixed(3) +
      "&current=temperature_2m,weather_code,is_day,wind_speed_10m&hourly=precipitation_probability&forecast_days=2&timezone=auto";
    return fetch(url).then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }).then((j) => {
      const v = parse(j), rec = { at: Date.now(), v };
      mem.set(k, rec);
      disk[k] = rec;
      try { localStorage.setItem(KEY, JSON.stringify(disk)); } catch (_) { /* storage blocked */ }
      return v;
    }).catch((e) => { if (hit) return hit.v; throw e; });   // offline: show the last known answer
  }

  return { get, describe, _parse: parse };
})();

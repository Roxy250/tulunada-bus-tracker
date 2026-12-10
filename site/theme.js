"use strict";
/* Light / dark / system theme. Load this in <head> (after the theme-color meta) so there is no flash. */
(function () {
  const KEY = "tulunada_theme";
  const root = document.documentElement;
  const mqDark = window.matchMedia("(prefers-color-scheme: dark)");

  function get() {
    try { const v = localStorage.getItem(KEY); return v === "light" || v === "dark" || v === "glass" ? v : "system"; } catch (_) { return "system"; }
  }
  const isDark = (v) => v === "dark" || ((v === "system" || v === "glass") && mqDark.matches);

  function mark(v) {
    document.querySelectorAll("[data-theme-seg] button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === v)));
  }
  function apply(v) {
    if (v === "system") root.removeAttribute("data-theme"); else root.setAttribute("data-theme", v);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = isDark(v) ? "#0b0f14" : "#0055B8";
    mark(v);
    document.dispatchEvent(new Event("themechange"));   // lets the map re-centre when the layout changes
  }
  function set(v) {
    try { localStorage.setItem(KEY, v); } catch (_) { /* storage blocked */ }
    apply(v);
  }

  apply(get());
  document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll("[data-theme-seg]").forEach((seg) =>
      seg.addEventListener("click", (e) => { const b = e.target.closest("button[data-v]"); if (b) set(b.dataset.v); }));
    mark(get());
  });
  mqDark.addEventListener("change", () => { if (get() === "system" || get() === "glass") apply(get()); });

  window.themeUI = { get, set, isDark: () => isDark(get()) };
})();

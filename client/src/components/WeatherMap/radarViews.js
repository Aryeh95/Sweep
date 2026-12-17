const STORAGE = "sweep.views.v1";
const rain = {
  radarProduct: "N0B", satelliteMode: "off", showRadar: true, showWeatherAlerts: false,
  showLightning: false, showStormTracks: false, showRadarSites: false, showNowcast: false,
};
const storm = { ...rain, showWeatherAlerts: true, showLightning: true, showStormTracks: true };
const defaults = {
  rain, storm, rotation: { ...storm, radarProduct: "N0G", zoom: 10 },
  winter: { ...rain, radarProduct: "PTYPE" },
  satellite: { ...rain, satelliteMode: "irc", showRadar: false, showLightning: true },
};
const allowed = {
  satelliteMode: ["off", "ir", "irc", "vis"],
  radarNoiseFilter: ["off", "dbz", "clean"],
  radarPalette: ["scope", "nws"],
  radarProduct: ["N0B", "N0G", "N0C", "PTYPE", "DAA", "DU3", "DTA"],
};

/**
 * Whitelist only per-device display settings from local storage.
 * @param {object} input Untrusted snapshot.
 * @returns {object|null} Validated view or null.
 */
function cleanView(input) {
  if (!input || typeof input.name !== "string" || !input.name.trim()) return null;
  const view = { name: input.name.trim().slice(0, 36) };
  for (const flag of Object.keys(rain).filter((k) => k.startsWith("show"))) {
    if (typeof input[flag] !== "boolean") return null;
    view[flag] = input[flag];
  }
  for (const [key, values] of Object.entries(allowed)) {
    if (!values.includes(input[key])) return null;
    view[key] = input[key];
  }
  for (const key of ["zoom", "light", "dark"]) {
    const n = input[key];
    if (!Number.isFinite(n) || n < 0 || n > (key === "zoom" ? 18 : 1)) return null;
    view[key] = n;
  }
  return view;
}

/**
 * Ignore corrupt or unsupported saved views.
 * @returns {Array<object>} Saved presets in display order.
 */
function readViews() {
  try {
    const rows = JSON.parse(window.localStorage.getItem(STORAGE));
    return Array.isArray(rows) ? rows.map(cleanView).filter(Boolean).slice(0, 20) : [];
  } catch { return []; }
}

/**
 * Pick by scan time, rejecting large gaps in the archive.
 * @param {Array<object>} frames Available scans.
 * @param {number} epoch Live scan time in milliseconds.
 * @returns {object|null} Closest historical frame or null.
 */
function historicalFrame(frames, epoch) {
  if (!Number.isFinite(epoch)) return null;
  const distance = (f) => Math.abs(f.epoch - (epoch - 30 * 60000));
  return frames.reduce((best, f) => (distance(f) <= 5 * 60000 && (!best || distance(f) < distance(best)) ? f : best), null);
}

module.exports = { defaults, cleanView, readViews, STORAGE, historicalFrame };

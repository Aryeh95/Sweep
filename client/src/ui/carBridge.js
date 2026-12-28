// Android Auto test build: the seam between the native car code and the
// page (app/android/app/src/cartest). The car screen is the embed view
// (`?embed=1&car=1`) in a WebView that never receives touches: Android
// Auto hands the app gestures and button presses, and the native side
// calls the commands CarBridge publishes on `window.sweepCar`.
//
// The host also draws a panel and buttons OVER the map and reports which
// rectangle stays clear. Those insets live here, outside React, because
// they can arrive before the map mounts.

let insets = { left: 0, top: 0, right: 0, bottom: 0 };
let hasFix = false;
const listeners = new Set();

const notify = () => listeners.forEach((fn) => fn());

/**
 * Subscribe to inset / fix changes.
 *
 * @param {Function} fn called with no arguments
 * @returns {Function} unsubscribe
 */
export function onCarChange(fn) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/**
 * Record how much of each map edge the car's own UI covers (CSS px).
 *
 * @param {Number} left
 * @param {Number} top
 * @param {Number} right
 * @param {Number} bottom
 */
export function setCarInsets(left, top, right, bottom) {
  const px = (v) => (Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0);
  insets = { left: px(left), top: px(top), right: px(right), bottom: px(bottom) };
  notify();
}

/** @returns {{left: Number, top: Number, right: Number, bottom: Number}} current insets */
export const carInsets = () => insets;

/**
 * The insets as WeatherMap's rail offset, whose convention is pixels
 * covered on the RIGHT (x) and the TOP (y); the opposite edges subtract.
 *
 * @param {{left: Number, top: Number, right: Number, bottom: Number}} i insets
 * @returns {{x: Number, y: Number}} rail offset
 */
export const carRailOffset = (i) => ({ x: i.right - i.left, y: i.top - i.bottom });

// How strongly the radar covers the map: [light map, dark map] opacity.
// Strong was the only setting until 2026-12-28; over widespread rain it
// hid town names and roads.
const RADAR_STRENGTHS = [[0.4, 0.38], [0.55, 0.5], [0.77, 0.65]];
let strength = 1;

/**
 * Choose the radar strength (Layers menu on the car screen).
 *
 * @param {Number} level 0 light, 1 medium, 2 strong; anything else is medium
 */
export function setCarRadarStrength(level) {
  strength = RADAR_STRENGTHS[level] ? level : 1;
  notify();
}

/**
 * @param {Boolean} dark dark basemap
 * @returns {Number} radar opacity for the chosen strength
 */
export const carRadarOpacity = (dark) => RADAR_STRENGTHS[strength][dark ? 1 : 0];

/** Record that a real GPS fix has arrived. */
export function noteCarFix() {
  if (hasFix) return;
  hasFix = true;
  notify();
}

/** @returns {Boolean} whether a GPS fix has arrived yet */
export const carHasFix = () => hasFix;

/**
 * New zoom after a pinch of `factor` (2 = one level in), clamped.
 *
 * @param {Number} zoom current zoom
 * @param {Number} factor scale since the last event
 * @returns {Number} zoom to set
 */
export function pinchZoom(zoom, factor) {
  if (!Number.isFinite(factor) || factor <= 0) return zoom;
  return Math.min(14, Math.max(4, zoom + Math.log2(factor)));
}

// Keep fast position updates off the weather polling path.
let fix = null;
const positionListeners = new Set();
/**
 * @returns {object|null} Most recent accurate car fix.
 */
export const currentFix = () => fix;
/**
 * @param {Function} fn Marker update callback.
 * @returns {Function} Unsubscribe.
 */
export const observePosition = (fn) => {
  positionListeners.add(fn);
  return () => positionListeners.delete(fn);
};

/**
 * @param {object} coords Browser location sample.
 */
export const publishPosition = (coords) => {
  const { latitude, longitude, heading, speed, accuracy } = coords;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || accuracy > 100) return;
  const moving = Number.isFinite(heading) && heading >= 0 && heading < 360
    && (speed == null || speed >= 1.5);
  fix = { latitude, longitude, heading: moving ? Math.round(heading) % 360 : null, time: Date.now() };
  positionListeners.forEach((fn) => fn());
};

/**
 * Zoom for the Local/Regional button. Each side returns to the zoom last
 * used there, within the range where the two views are clearly different.
 *
 * @returns {{note: Function, next: Function}} `note(zoom)` records a settled
 *   zoom, `next(zoom)` gives the zoom on the other side
 */
export function carScales() {
  let local = 10;
  let regional = 7;
  return {
    note: (zoom) => {
      if (zoom >= 9) local = zoom;
      else if (zoom <= 7) regional = zoom;
    },
    next: (zoom) => (zoom < 8 ? local : regional),
  };
}

/**
 * @param {Array} rows Visible radar layers.
 * @param {number} now Current epoch in milliseconds.
 * @returns {object} Native card values.
 */
export const carRadarStatus = (rows, now) => {
  const [primary, other] = rows.filter((r) => ["site", "mosaic"].includes(r.key) && Number.isFinite(r.epoch));
  const age = (r) => Math.max(0, Math.floor((now - r.epoch) / 60000));
  const delayed = rows.find((r) => ["lightning", "tracks"].includes(r.key)
    && (r.sourceStale || age(r) >= 12));
  return {
    overlayDelay: delayed ? delayed.label : "",
    source: primary?.label || null,
    ageMin: primary ? age(primary) : null,
    stale: Boolean(primary?.sourceStale || other?.sourceStale || (other && age(other) >= 12)),
    secondary: other ? `${other.label} · ${other.approximate ? "~" : ""}${age(other)} min ago` : "",
  };
};

/**
 * Require a 3 km lead to prevent flapping at a radar boundary.
 * @param {object|null} previous Previously selected primary station.
 * @param {object|null} nearest Closest candidate.
 * @param {Function} km Distance from the current GPS point.
 * @returns {object|null} Selected station, or null outside local coverage.
 */
export const driveStation = (previous, nearest, km) => {
  if (!nearest || km(nearest) > 250) return null;
  if (!previous || km(previous) > 250 || km(nearest) + 3 < km(previous)) return nearest;
  return previous;
};

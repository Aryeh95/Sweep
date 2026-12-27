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

/** Record that follow mode committed a real GPS fix. */
export function noteCarFix() {
  if (hasFix) return;
  hasFix = true;
  notify();
}

/** @returns {Boolean} whether a GPS fix has moved the pin yet */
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

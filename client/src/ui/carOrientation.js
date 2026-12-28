// Android Auto delivers gestures in screen pixels. Leaflet still operates
// in north-up pixels, including when the driver freezes the map by panning.

/**
 * @param {number} from Unwrapped bearing in degrees.
 * @param {number} to New GPS course.
 * @returns {number} Closest equivalent angle across the north boundary.
 */
export function nearestTurn(from, to) {
  const delta = (to - from) % 360;
  return from + ((delta + 540) % 360) - 180;
}

/**
 * @param {number} x Screen horizontal displacement.
 * @param {number} y Screen vertical displacement.
 * @param {number} bearing Clockwise GPS course in degrees.
 * @returns {number[]} Displacement in the unrotated map.
 */
export function mapDelta(x, y, bearing) {
  const angle = bearing * Math.PI / 180;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [x * c - y * s, x * s + y * c];
}

/**
 * Pad symmetrically so existing Leaflet rail offset calculations still work.
 * The furthest visible corner must fit at every possible rotation.
 * @param {number} width Screen width.
 * @param {number} height Screen height.
 * @param {object} offset Host rail offset.
 * @param {boolean} expanded Reserve space for turns.
 * @returns {object} Padding and pivot in Leaflet pixels.
 */
export function carViewport(width, height, offset, expanded) {
  const x = (width - offset.x) / 2;
  const y = (height + offset.y) / 2;
  const radius = Math.hypot(Math.max(x, width - x), Math.max(y, height - y));
  const padX = expanded ? Math.ceil(radius - Math.min(x, width - x)) : 0;
  const padY = expanded ? Math.ceil(radius - Math.min(y, height - y)) : 0;
  return { padX, padY, x: x + padX, y: y + padY };
}

/**
 * @param {object} view Viewport geometry.
 * @param {number} x Screen x.
 * @param {number} y Screen y.
 * @param {number} bearing Displayed bearing.
 * @returns {number[]} Leaflet point underneath a pinch.
 */
export function mapFocus(view, x, y, bearing) {
  const [dx, dy] = mapDelta(x + view.padX - view.x, y + view.padY - view.y, bearing);
  return [view.x + dx, view.y + dy];
}

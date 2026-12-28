// Experimental debris candidate screen around an NMD circulation.
// These are Sweep heuristics, not operational tornado-warning criteria.
const TDS_MAX_CC = 0.8;
const TDS_MIN_DBZ = 30;
const TDS_MIN_GATES = 10;
const TDS_RADIUS_KM = 3;
const TDS_MAX_AGE_MS = 12 * 60 * 1000;
const RAD = Math.PI / 180;

// Require opposing velocities across azimuth at the same range. Both
// lobes must persist for two consecutive gates, excluding folded samples.
// Test pairs straddling a gate of THIS component, not extrema elsewhere
// in the search window. Accept either rotation direction.
function couplet(gate, velocity, data, near) {
  const { a, b, spacing } = gate;
  const { numBuckets, numBins, reservedLevels, scaling } = velocity;
  const limit = Math.min(Math.floor(3 / spacing), Math.floor(numBuckets / 4));
  const speed = (ray, bin) => {
    if (bin < 0 || bin >= numBins) return NaN;
    const level = data[((ray % numBuckets + numBuckets) % numBuckets) * numBins + bin];
    return level >= reservedLevels ? scaling.min + level * scaling.increment : NaN;
  };
  for (let width = 1; width <= limit; width++) {
    const left = a - Math.floor(width / 2);
    const right = left + width;
    for (const step of [-1, 1]) {
      const u = speed(left, b), v = speed(right, b);
      const x = speed(left, b + step), y = speed(right, b + step);
      const threshold = near ? 40 : 30;
      if (u * v < 0 && x * y < 0 && u * x > 0
          && Math.min(Math.abs(u), Math.abs(v), Math.abs(x), Math.abs(y)) >= 10
          && Math.min(Math.abs(u - v), Math.abs(x - y)) >= threshold) return true;
    }
  }
  return false;
}

// Angles are unwrapped around the circulation so adjacent rays across
// 359.5°/0° stay connected. Only the array lookup wraps.
function debrisSignature(refl, cc, lat, lon, radiusKm = TDS_RADIUS_KM, velocity) {
  const result = { gates: 0, minCc: null, detected: false, sampled: 0 };
  const dy = (lat - refl.radar.lat) * 110.574;
  const dx = (lon - refl.radar.lon) * 111.32 * Math.cos(refl.radar.lat * RAD);
  const range = Math.hypot(dx, dy);
  if (!(range > radiusKm)) return result;
  const near = range < 15;
  const rb = Buffer.from(refl.bins, "base64"), cb = Buffer.from(cc.bins, "base64");
  const az = Math.atan2(dx, dy);
  const half = Math.asin(radiusKm / range);
  const step = refl.bucketDeg * RAD;
  const lo = Math.max(0, Math.floor((range - radiusKm - refl.firstBinKm) / refl.binKm));
  const hi = Math.min(refl.numBins, cc.numBins, Math.ceil((range + radiusKm - refl.firstBinKm) / refl.binKm));
  const candidates = new Map();
  for (let a = Math.floor((az - half) / step); a <= Math.ceil((az + half) / step); a++) {
    const ray = (a + refl.numBuckets) % refl.numBuckets;
    const angle = (a + 0.5) * step;
    const sin = Math.sin(angle), cos = Math.cos(angle);
    for (let b = lo; b < hi; b++) {
      const r = refl.firstBinKm + (b + 0.5) * refl.binKm;
      if (r <= 3 || Math.hypot(r * sin - dx, r * cos - dy) > radiusKm) continue;
      const rl = rb[ray * refl.numBins + b], cl = cb[ray * cc.numBins + b];
      if (!(rl >= refl.reservedLevels && cl >= cc.reservedLevels)) continue;
      result.sampled++;
      const dbz = refl.scaling.min + rl * refl.scaling.increment;
      const rho = cc.scaling.min + cl * cc.scaling.increment;
      if (dbz >= (near ? 35 : TDS_MIN_DBZ) && rho < TDS_MAX_CC) {
        candidates.set(a * refl.numBins + b, { a, b, rho, spacing: r * step });
      }
    }
  }
  const vb = velocity && Buffer.from(velocity.bins, "base64");
  const stride = refl.numBins;
  for (const [start, first] of candidates) {
    const component = [first];
    candidates.delete(start);
    let area = 0, minCc = Infinity;
    for (const gate of component) {
      area += gate.spacing * refl.binKm;
      minCc = Math.min(minCc, gate.rho);
      const k = gate.a * stride + gate.b;
      for (const next of [k - stride, k + stride, k - 1, k + 1]) {
        const neighbor = candidates.get(next);
        if (!neighbor || Math.abs(neighbor.b - gate.b) > 1) continue;
        candidates.delete(next);
        component.push(neighbor);
      }
    }
    // Near the antenna a fixed gate count can cover a tiny patch.
    // Require physical extent too, without imposing a blanket 15 km hole.
    const detected = component.length >= TDS_MIN_GATES && (!near || area >= 0.5)
      && Boolean(vb) && component.some((g) => couplet(g, velocity, vb, near));
    if (detected || component.length > result.gates) {
      result.gates = component.length;
      result.minCc = Math.round(minCc * 1000) / 1000;
      result.detected = detected;
      if (detected) break;
    }
  }
  return result;
}

module.exports = { debrisSignature, TDS_MAX_CC, TDS_MIN_DBZ, TDS_MIN_GATES, TDS_RADIUS_KM, TDS_MAX_AGE_MS };

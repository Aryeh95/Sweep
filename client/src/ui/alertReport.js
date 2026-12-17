/**
 * Never reuse a warning across locations or test-mode changes.
 * @param {object|null} previous Last report.
 * @param {string} key Coordinates and test mode.
 * @param {object} [report] Omitted for transport errors.
 * @param {number} [now] Current time in milliseconds.
 * @returns {object} Active alerts and failed source names.
 */
function mergeReport(previous, key, report, now = Date.now()) {
  const failed = Array.isArray(report?.alerts) ? (report.failedSources || []) : ["NWS", "ECCC"];
  const fresh = Array.isArray(report?.alerts) ? report.alerts : [];
  const retained = previous?.key === key ? previous.alerts.filter((a) =>
    failed.includes(a.source) && Date.parse(a.expiresAt) > now) : [];
  const rank = { extreme: 4, severe: 3, moderate: 2, minor: 1 };
  const alerts = [...fresh, ...retained].sort((a, b) => (rank[b.severity] || 0) - (rank[a.severity] || 0));
  return { key, alerts, failed };
}

module.exports = { mergeReport };

const serviceStatus = {};

/**
 * Pre-register a service so it appears in the Debug panel's "Services"
 * section before any real call happens. Useful for inventory ("is service
 * X expected?") and to surface gaps like "Anthropic never called this
 * session" — which would otherwise hide the service entirely. Doesn't
 * overwrite an existing entry: a real call already recorded keeps its
 * status/lastCall/comment intact.
 *
 * @param {String} service Service name (must match recordServiceCall's name)
 */
function registerService(service) {
  if (!serviceStatus[service]) {
    serviceStatus[service] = {
      status: null,
      lastCall: null,
      lastSuccess: null,
      consecutiveFailures: 0,
      comment: "Not yet called",
    };
  }
}

/**
 * Record the result of an external service call
 *
 * @param {String} service  Service name (e.g. "Tomorrow.io (current)")
 * @param {Number} status   HTTP status code
 * @param {String} comment  Additional information (error message, "OK", etc.)
 */
function recordServiceCall(service, status, comment) {
  const now = new Date().toISOString();
  const prev = serviceStatus[service];
  const isSuccess = typeof status === "number" && status >= 200 && status < 400;
  serviceStatus[service] = {
    status,
    lastCall: now,
    // Preserve the timestamp of the most recent successful call so
    // the health classifier can distinguish "service down" from
    // "service flaked once but is working" (e.g. AI-summary path
    // duplicates the Tomorrow.io call and may fail while the main
    // weather fetch from proxyCtrl just succeeded — without this
    // we'd flip to red on every AI summary failure).
    lastSuccess: isSuccess ? now : (prev && prev.lastSuccess) || null,
    // Count of consecutive non-2xx/3xx calls, reset to 0 on any success.
    // The health classifier requires this to reach a threshold before it
    // flags a service, so a single transient upstream blip (Tomorrow.io
    // 5xx that recovers in <21 s, a burst-induced 429) never paints the
    // chip red on its own. See healthCtrl.js `isFailure`.
    consecutiveFailures: isSuccess ? 0 : ((prev && prev.consecutiveFailures) || 0) + 1,
    comment: comment || "",
  };
  console.log(`[service] ${service} → ${status}${comment ? " — " + comment : ""}`);
}

/**
 * Clear a failure that THIS code path recorded, now that the path works.
 *
 * For paths that report only their failures (a listing, a side fetch):
 * without this, one network blip stayed on the health panel for as long
 * as the service's main success path did not run — the MRMS mosaic's
 * "frame list failed: read ECONNRESET" sat there all night on a kiosk
 * zoomed in past the mosaic (no frames built, so nothing recorded a 200),
 * while the bucket answered normally (kiosk report 2026-11-15). Only an
 * entry whose comment starts with `failurePrefix` is cleared, so a
 * different, still-failing part of the same service stays visible; and
 * a healthy path records nothing, so this costs no log line per poll.
 *
 * @param {String} service service name, as passed to recordServiceCall
 * @param {String} failurePrefix how this path's failure comments begin
 * @param {String} comment what the success was
 * @returns {Boolean} true when a failure was cleared
 */
function recordServiceRecovery(service, failurePrefix, comment) {
  const entry = serviceStatus[service];
  if (!entry || entry.status == null) return false;
  const code = Number(entry.status);
  const failing = !Number.isFinite(code) || code >= 400;
  if (!failing || !String(entry.comment || "").startsWith(failurePrefix)) return false;
  recordServiceCall(service, 200, comment);
  return true;
}

// Network error codes worth naming on the health panel, in words a
// person can act on. Anything else falls back to its code or message.
const NETWORK_REASONS = {
  ECONNABORTED: "timed out",
  ETIMEDOUT: "timed out",
  ECONNRESET: "connection reset",
  ECONNREFUSED: "connection refused",
  ENOTFOUND: "DNS lookup failed",
  EAI_AGAIN: "DNS lookup failed (temporary)",
  ENETUNREACH: "network unreachable",
  EHOSTUNREACH: "host unreachable",
  ERR_NETWORK: "network error",
  ERR_CANCELED: "request cancelled",
};

/**
 * Short, human-readable reason for a failed upstream call, for a
 * health comment. A recorded "HTTP 500" alone used to be all the panel
 * showed for a request that never got a response at all (kiosk report
 * 2026-12-23: "IEM (radar) · HTTP 500 · frame list failed for LWX"
 * while IEM answered normally from elsewhere), so the reason now says
 * whether the upstream answered with an error or did not answer.
 *
 * @param {*} err thrown value (axios error, Error, anything)
 * @returns {String} e.g. "HTTP 503", "no response: timed out (ETIMEDOUT)"
 */
function describeFailure(err) {
  const status = err?.response?.status;
  if (status) return `HTTP ${status}`;
  const code = typeof err?.code === "string" ? err.code : null;
  if (code && NETWORK_REASONS[code]) return `no response: ${NETWORK_REASONS[code]} (${code})`;
  if (code) return `no response: ${code}`;
  const message = String(err?.message || err || "unknown error").replace(/\s+/g, " ").trim();
  return message.length > 120 ? `${message.slice(0, 117)}...` : message;
}

/**
 * Returns the current service status map
 *
 * @returns {Object} serviceStatus
 */
function getServiceStatus() {
  return serviceStatus;
}

module.exports = {
  registerService, recordServiceCall, recordServiceRecovery, getServiceStatus, describeFailure,
};

const { test } = require("node:test");
const assert = require("node:assert/strict");
const axios = require("axios").default;
const { getNearbyAlertsAt } = require("../server/govAlertsCtrl");
const nws = require("../server/govAlertSources/nws");
const eccc = require("../server/govAlertSources/eccc");
const flush = () => new Promise((resolve) => setImmediate(resolve));

test("car startup draws in-radius warnings before watch boundaries resolve", async (t) => {
  const { selectMapAlerts, pollMapAlerts } = await import("../client/src/ui/alertLogic.js");
  const geometry = { type: "Polygon", coordinates: [[[-78,38],[-76,38],[-76,40],[-78,40],[-78,38]]] };
  const zone = "https://api.weather.gov/zones/forecast/MDZ001";
  const warning = { id: "warning", geometry, properties: { event: "Flood Warning", status: "Actual" } };
  const features = [
    warning,
    { id: "zone", properties: { event: "High Wind Warning", status: "Actual",
      affectedZones: ["https://api.weather.gov/zones/forecast/MDZ002"] } },
    { ...warning, id: "hidden", properties: { ...warning.properties, status: "Test" } },
    { ...warning, id: "expired", properties: { ...warning.properties, expires: "2000-01-01T00:00:00Z" } },
    { ...warning, id: "far", geometry: { type: "Polygon", coordinates: [[[0,0],[1,0],[1,1],[0,0]]] } },
    { id: "watch", properties: { event: "Flood Watch", status: "Actual", affectedZones: [zone] } },
  ];
  let finishZone;
  t.mock.method(nws, "resolveStatesForCircle", async () => ["MD"]);
  t.mock.method(eccc, "fetchAllNormalized", async () => []);
  t.mock.method(axios, "get", async (url) => {
    if (url.endsWith("/MDZ002")) return { data: { geometry } };
    if (url === zone) return new Promise((resolve) => { finishZone = resolve; });
    assert.match(url, /area=MD/);
    return { data: { features } };
  });
  let alerts = [];
  const stop = pollMapAlerts(async (options) => ({
    data: await getNearbyAlertsAt(39, -77, 100, options),
  }), true, (value) => { alerts = typeof value === "function" ? value(alerts) : value; }, () => {});
  t.after(stop);
  await flush();
  assert.equal(typeof finishZone, "function");
  const selected = (watches) => selectMapAlerts(alerts, { warnings: true, watches }).map((a) => a.id);
  assert.deepEqual(selected(false).sort(), ["warning", "zone"]);
  finishZone({ data: { geometry } });
  await flush();
  assert.deepEqual(selected(false).sort(), ["warning", "zone"]);
  assert.deepEqual(selected(true).sort(), ["warning", "watch", "zone"]);
});

test("an incomplete car survey retries automatically and ignores late batches after a move", async (t) => {
  const { pollMapAlerts } = await import("../client/src/ui/alertLogic.js");
  let next, calls = 0, late, alerts = [];
  t.mock.method(global, "setTimeout", (fn, delay) => { next = { fn, delay }; });
  const stop = pollMapAlerts(async ({ onAlertBatch }) => {
    late = onAlertBatch;
    calls++;
    if (calls === 1) return { data: { incomplete: true, alerts: [] } };
    if (calls === 2) throw new Error("offline");
    return { data: { alerts: [{ id: "warning" }] } };
  }, true, (value) => { alerts = typeof value === "function" ? value(alerts) : value; }, () => {});
  await flush();
  assert.equal(next.delay, 15000);
  await next.fn();
  assert.equal(next.delay, 30000);
  await next.fn();
  assert.equal(next.delay, 300000);
  stop();
  late([{ id: "old" }]);
  assert.deepEqual(alerts, [{ id: "warning" }]);
});

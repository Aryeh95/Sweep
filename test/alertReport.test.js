const { test } = require("node:test");
const assert = require("node:assert/strict");
const { mergeReport } = require("../client/src/ui/alertReport");
const { getWeatherAlerts } = require("../server/govAlertsCtrl");
const nws = require("../server/govAlertSources/nws");
const eccc = require("../server/govAlertSources/eccc");
const warning = { source: "NWS", severity: "extreme", expiresAt: new Date(Date.now() + 60000).toISOString() };
const second = { ...warning, source: "ECCC", severity: "moderate" };
const initial = mergeReport(null, "home", { alerts: [warning, second] });

test("failure retains only unexpired alerts from failed sources until recovery", () => {
  const held = mergeReport(initial, "home", { failedSources: ["NWS"], alerts: [] });
  assert.deepEqual(held.alerts, [warning]);
  assert.deepEqual(mergeReport(held, "home", { alerts: [] }).alerts, []);
  assert.deepEqual(mergeReport(initial, "home", undefined).alerts, [warning, second]);
  assert.deepEqual(mergeReport(initial, "home", undefined, Date.parse(warning.expiresAt)).alerts, []);
  assert.deepEqual(mergeReport(initial, "away", undefined).alerts, []);
});

test("point endpoint flags source failures, keeps healthy results and disables caching", async (t) => {
  t.mock.method(nws, "tryAlerts", async () => null);
  t.mock.method(eccc, "tryAlerts", async () => [second]);
  const res = {
    status(n) { this.code = n; return this; }, set(k, v) { this[k] = v; },
    json(body) { this.body = body; return this; }, end() {},
  };
  const poll = () => getWeatherAlerts({ query: { lat: "39", lon: "-77" } }, res);
  await poll();
  assert.equal(res.code, 200);
  assert.match(res["Cache-Control"], /no-store/);
  assert.deepEqual(res.body, { alerts: [second], failedSources: ["NWS"] });
  assert.deepEqual(mergeReport(initial, "home", res.body).alerts, [warning, second]);
  eccc.tryAlerts.mock.mockImplementation(async () => { throw new Error("timeout"); });
  await poll();
  assert.deepEqual(res.body.failedSources, ["NWS", "ECCC"]);
  nws.tryAlerts.mock.mockImplementation(async () => []);
  eccc.tryAlerts.mock.mockImplementation(async () => []);
  await poll();
  assert.deepEqual(res.body, { failedSources: [], alerts: [] });
  assert.match(res["Cache-Control"], /max-age=60/);
});

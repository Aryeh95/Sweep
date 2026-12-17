const { test } = require("node:test");
const assert = require("node:assert/strict");
const { cleanView, defaults, readViews, historicalFrame } = require("../client/src/components/WeatherMap/radarViews");

const sample = { ...defaults.storm, zoom: 9.5, light: 0.6, dark: 0.4, radarNoiseFilter: "clean", radarPalette: "scope", name: "Home" };

test("presets retain display preferences without storing home or alerts", () => {
  assert.deepEqual(cleanView({ ...sample, name: " Home ", mapGeo: {}, govAlerts: [{}] }), sample);
  for (const invalid of [{ zoom: 19 }, { light: 2 }, { name: " " }, { radarProduct: "unknown" }, { showRadar: "true" }]) {
    assert.equal(cleanView({ ...sample, ...invalid }), null);
  }
  assert.equal(defaults.rotation.radarProduct, "N0G");
  assert.equal(defaults.satellite.showRadar, false);
});

test("saved views survive a storage round trip and ignore malformed data", () => {
  try {
    global.window = { localStorage: { getItem: () => JSON.stringify([null, sample]) } };
    assert.deepEqual(readViews(), [sample]);
    global.window.localStorage.getItem = () => "{";
    assert.deepEqual(readViews(), []);
  } finally { delete global.window; }
});

test("comparison matches a historical scan by time and rejects gaps", () => {
  const minutes = (m) => m * 60000;
  const frames = [12, 26, 31, 59].map((m) => ({ epoch: minutes(m) }));
  assert.equal(historicalFrame(frames, minutes(60)), frames[2]);
  assert.equal(historicalFrame(frames, minutes(80)), null);
  assert.equal(historicalFrame(frames, NaN), null);
});

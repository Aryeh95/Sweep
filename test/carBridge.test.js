// Android Auto view (client/src/ui/carBridge.js): insets, pinch, status.

const { test } = require("node:test");
const assert = require("node:assert/strict");

const load = () => import("../client/src/ui/carBridge.js");

test("car insets become a rail offset: right and top positive, left and bottom negative", async () => {
  const { setCarInsets, carInsets, carRailOffset, onCarChange } = await load();
  let calls = 0;
  const off = onCarChange(() => { calls += 1; });
  setCarInsets(300.4, 0, 60, 20);
  assert.deepEqual(carInsets(), { left: 300, top: 0, right: 60, bottom: 20 });
  assert.deepEqual(carRailOffset(carInsets()), { x: -240, y: -20 });
  setCarInsets(-5, NaN, 0, 0);
  assert.deepEqual(carInsets(), { left: 0, top: 0, right: 0, bottom: 0 });
  assert.equal(calls, 2);
  off();
});

test("pinch: doubling is one zoom level, bounded, and nonsense is ignored", async () => {
  const { pinchZoom } = await load();
  assert.equal(pinchZoom(8, 2), 9);
  assert.equal(pinchZoom(8, 0.5), 7);
  assert.equal(pinchZoom(14, 4), 14);
  assert.equal(pinchZoom(4, 0.1), 4);
  assert.equal(pinchZoom(8, 0), 8);
  assert.equal(pinchZoom(8, NaN), 8);
});

test("the car view is opt-in and only a URL flag of embed mode", async () => {
  const { parseEmbed } = await import("../client/src/ui/embed.js");
  assert.equal(parseEmbed({ pathname: "/index.html", search: "?embed=1&car=1" }).car, true);
  assert.equal(parseEmbed({ pathname: "/embed", search: "" }).car, false);
});

test("drive handoff waits out boundary jitter and switches when the next radar gains 3 km", async () => {
  const { driveStation } = await load();
  const a = { id: "KLWX" };
  const b = { id: "KDOX" };
  let current = null;
  const drive = (west, east) => {
    current = driveStation(current, west <= east ? a : b, (s) => s === a ? west : east);
    return current?.id;
  };
  assert.equal(drive(50, 90), "KLWX");
  assert.equal(drive(71, 69), "KLWX");
  assert.equal(drive(73, 67), "KDOX");
  assert.equal(drive(69, 71), "KDOX");
  assert.equal(drive(50, 90), "KLWX");
  assert.equal(drive(270, 300), undefined);
  assert.equal(drive(280, 170), "KDOX");
});

test("car heading accepts true north, rejects stationary noise and ignores poor fixes", async () => {
  const { publishPosition, currentFix, observePosition } = await load();
  let calls = 0;
  const stop = observePosition(() => { calls++; });
  const point = { latitude: 39, longitude: -77, accuracy: 8, speed: 10 };
  for (const heading of [0, 90, 270]) {
    publishPosition({ ...point, heading });
    assert.equal(currentFix().heading, heading);
  }
  publishPosition({ ...point, heading: 90, speed: 0 });
  assert.equal(currentFix().heading, null);
  publishPosition({ ...point, heading: 50, accuracy: 200 });
  assert.equal(currentFix().heading, null);
  stop();
  assert.equal(calls, 4);
});

test("drive card only describes radar, flags stale secondary data and toggles regional scale", async () => {
  const { carRadarStatus, carScales } = await load();
  const now = 3600000;
  const tracks = { key: "tracks", label: "Tracks", epoch: now };
  const site = { key: "site", label: "LWX", epoch: now - 120000 };
  const mosaic = { key: "mosaic", label: "Mosaic", epoch: now - 780000 };
  assert.equal(carRadarStatus([tracks], now).source, null);
  assert.deepEqual(carRadarStatus([site, mosaic, tracks], now),
    { overlayDelay: "", source: "LWX", ageMin: 2, stale: true, secondary: "Mosaic · 13 min ago" });
  assert.equal(carRadarStatus([site, { ...tracks, sourceStale: true }], now).overlayDelay, "Tracks");
  const scales = carScales();
  assert.equal(scales.next(8), 7);
  assert.equal(scales.next(7), 10);
  // Each side comes back to the zoom last used there.
  scales.note(11.4);
  scales.note(5.5);
  assert.equal(scales.next(5.5), 11.4);
  assert.equal(scales.next(11.4), 5.5);
  // 8 is on the boundary: remembering it would make the button do nothing visible.
  scales.note(8);
  assert.equal(scales.next(5.5), 11.4);
});

test("a held pin takes no fixes, and the first one after resuming is committed", async () => {
  const { shouldCommit } = await import("../client/src/hooks/useFollowLocation.js");
  const a = { latitude: 39.37, longitude: -76.72 };
  const near = { latitude: 39.3701, longitude: -76.72 };
  const far = { latitude: 39.38, longitude: -76.72 };
  assert.equal(shouldCommit(null, a, false), false);
  assert.equal(shouldCommit(a, far, false), false);
  assert.equal(shouldCommit(null, a, true), true);
  assert.equal(shouldCommit(a, near, true), false);
  assert.equal(shouldCommit(a, far, true), true);
});

test("radar strength: medium by default, three steps, nonsense falls back to medium", async () => {
  const { carRadarOpacity, setCarRadarStrength } = await load();
  assert.equal(carRadarOpacity(false), 0.55);
  setCarRadarStrength(0);
  const light = carRadarOpacity(false);
  setCarRadarStrength(2);
  assert.ok(light < 0.55 && carRadarOpacity(false) > 0.55);
  assert.ok(carRadarOpacity(true) < carRadarOpacity(false));
  setCarRadarStrength(9);
  assert.equal(carRadarOpacity(false), 0.55);
});

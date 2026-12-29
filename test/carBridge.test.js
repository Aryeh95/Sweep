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
  assert.equal(carRadarStatus([site, { ...mosaic, epoch: now }], now).secondary, "Mosaic now");
  assert.deepEqual(carRadarStatus([site, mosaic, tracks], now),
    { overlayDelay: "", source: "LWX", ageMin: 2, stale: true, secondary: "Mosaic 13m" });
  assert.equal(carRadarStatus([site, { ...tracks, sourceStale: true }], now).overlayDelay, "Tracks");
  const restored = carScales("?localZoom=11.25&regionalZoom=6.75");
  assert.equal(restored.next(6.75), 11.25);
  assert.equal(restored.next(11.25), 6.75);
  assert.equal(carScales("?localZoom=99&regionalZoom=3").next(7), 10);
  assert.equal(carScales("?regionalZoom=3").next(11), 7);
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

test("radar opacity: medium by default, three steps, nonsense falls back to medium", async () => {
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

test("heading takes the short turn through north and rotates gestures back to map space", async () => {
  const { nearestTurn, mapDelta } = await import("../client/src/ui/carOrientation.js");
  assert.equal(nearestTurn(359, 1), 361);
  assert.equal(nearestTurn(1, 359), -1);
  assert.equal(nearestTurn(-721, 1), -719);
  assert.deepEqual(mapDelta(50, 30, 90).map(Math.round), [-30, 50]);
});

test("the safe-area pivot and all four display corners survive a full turn", async () => {
  const { carViewport, mapFocus } = await import("../client/src/ui/carOrientation.js");
  for (const [w, h, x, y] of [[770, 700, -320, 0], [410, 620, 0, 80], [1200, 700, 350, -30]]) {
    const view = carViewport(w, h, { x, y }, true);
    for (let angle = 0; angle < 360; angle += 5) {
      assert.deepEqual(mapFocus(view, (w - x) / 2, (h + y) / 2, angle), [view.x, view.y]);
      for (const u of [0, w]) for (const v of [0, h]) {
        const [a, b] = mapFocus(view, u, v, angle);
        assert.ok(a >= 0 && a <= w + 2 * view.padX && b >= 0 && b <= h + 2 * view.padY);
      }
    }
  }
});

test("car type view shows one classification, falling back while the local scan loads", async () => {
  const { driveTypeOpacity } = await load();
  for (const zoom of [7, 7.9, 8, 8.7, 10]) {
    assert.deepEqual(driveTypeOpacity(zoom, false, 0.55), { mosaic: 0.55, site: 0 });
    const { site, mosaic } = driveTypeOpacity(zoom, true, 0.55);
    assert.equal(site, zoom >= 8 ? 0.55 : 0);
    assert.equal(site + mosaic, 0.55);
  }
});

test("flood watches are distinct from warnings and wind remains visible", async () => {
  const { driveAlertLayers, driveWatch } = await load();
  const stroke = (event) => driveAlertLayers(event, [{ weight: 2, dashArray: null }])[0];
  assert.ok(driveWatch("Flood Watch"));
  assert.ok(!driveWatch("Wind Advisory"));
  assert.ok(!driveWatch("Flash Flood Warning"));
  assert.ok(stroke("Flood Watch").dashArray);
  assert.equal(stroke("Flood Warning").dashArray, null);
  assert.ok(stroke("Flash Flood Warning").weight > stroke("High Wind Warning").weight);
  assert.ok(stroke("Gale Warning").opacity > 0);
  assert.equal(stroke("Tornado Warning").weight, 2);
});

test("watch and warning toggles independently select all hazard families", async () => {
  const { selectMapAlerts } = await import("../client/src/ui/alertLogic.js");
  const { driveAlertLayers } = await load();
  const events = ["Flash Flood Warning", "Flood Watch", "Tornado Watch", "High Wind Warning", "Wind Advisory"];
  const alerts = events.map((eventType) => ({ eventType }));
  const selected = (warnings, watches) => selectMapAlerts(alerts, { warnings, watches }).map((a) => a.eventType);
  assert.deepEqual(selected(false, false), []);
  assert.deepEqual(selected(true, false), [events[0], events[3]]);
  assert.deepEqual(selected(false, true), [events[1], events[2]]);
  assert.deepEqual(selected(true, true), events.slice(0, 4));
  assert.ok(driveAlertLayers("Tornado Watch", [{}])[0].dashArray);
});

test("driving map separates streets from radar and keeps labels and shields upright", async () => {
  const { driveStyle } = await import("../client/src/ui/driveStyle.js");
  const symbol = { type: "symbol", layout: { "text-field": "{name}", "text-rotation-alignment": "map" } };
  const style = { sources: { openmaptiles: {} }, layers: [
    { ...symbol, id: "label_city", "source-layer": "place" },
    { ...symbol, id: "highway-name-major" },
    { ...symbol, id: "highway-shield-us-interstate", "source-layer": "transportation_name" },
    { ...symbol, id: "poi", "source-layer": "poi" },
  ] };
  for (const dark of [true, false]) {
    const layer = (id, front = true) => driveStyle(style, dark, front).layers.find((l) => l.id === id);
    assert.equal(layer("label_city").layout["text-rotation-alignment"], "viewport");
    assert.equal(layer("highway-name-major").layout["text-rotation-alignment"], "map");
    assert.equal(layer("highway-shield-us-interstate").layout["icon-rotation-alignment"], "viewport");
    assert.equal(layer("poi"), undefined);
    assert.equal(layer("streets"), undefined);
    assert.equal(layer("interstate", false), undefined);
    assert.ok(layer("streets", false).minzoom > layer("secondary", false).minzoom);
    assert.notEqual(layer("primary").paint["line-color"], layer("interstate").paint["line-color"]);
  }
  assert.equal(symbol.layout["text-rotation-alignment"], "map");
});

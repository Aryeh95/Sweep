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

import { carInsets, carRailOffset, onCarChange } from "~/ui/carBridge";
import { carViewport, mapDelta, mapFocus, nearestTurn } from "~/ui/carOrientation";

/**
 * Rotate the geographic pane as one unit, leaving attribution and all native
 * controls upright. Leaflet owns transform (pan/zoom), CSS rotate is applied
 * outside that translation. Never resize the tile grid on individual turns.
 * @param {object} map Leaflet map.
 * @param {() => boolean} following True when following the car.
 * @returns {object} Car view commands and cleanup.
 */
export default function driveOrientation(map, following) {
  const el = map.getContainer();
  const parent = el.parentElement;
  const pane = map.getPane("mapPane");
  const controls = el.querySelector(".leaflet-control-container");
  const { overflow } = parent.style;
  const labels = map.getPane("tooltipPane");
  let view;
  let enabled = false;
  let bearing = 0;
  let target = 0;
  let course = null;
  let frame;
  let paused = false;
  let lastTick;
  const publish = () => {
    map.driveView = view ? { view, bearing } : null;
    map.fire("driveview");
  };
  const layout = () => {
    const width = parent.clientWidth;
    const height = parent.clientHeight;
    if (!width || !height) return;
    view = carViewport(width, height, carRailOffset(carInsets()), enabled);
    const { padX, padY, x, y } = view;
    parent.style.overflow = "hidden";
    Object.assign(el.style, {
      width: enabled ? width + 2 * padX + "px" : "100%",
      height: enabled ? height + 2 * padY + "px" : "100%",
      left: -padX + "px", top: -padY + "px",
    });
    Object.assign(controls.style, { position: "absolute", inset: padY + "px " + padX + "px" });
    pane.style.transformOrigin = x + "px " + y + "px";
    map.invalidateSize({ animate: false });
    publish();
  };
  // Report the displayed rotation, including a frozen pan. Coalesce the
  // animation frames so the native action strip never updates at frame rate.
  let compassTimer;
  const paint = () => {
    if (enabled && compassTimer == null) {
      compassTimer = setTimeout(() => {
        compassTimer = null;
        window.SweepCarHost?.onBearing?.(bearing);
      }, 500);
    }
    labels.style.setProperty("--drive-course", bearing + "deg");
    pane.style.rotate = bearing ? -bearing + "deg" : "";
    publish();
  };
  const freeze = () => {
    cancelAnimationFrame(frame);
    frame = null;
    target = bearing;
  };
  const tick = (time) => {
    const dt = Math.max(0, time - lastTick);
    lastTick = time;
    bearing += (target - bearing) * (1 - Math.exp(-dt / 110));
    if (Math.abs(target - bearing) < 0.2) {
      bearing = target;
      frame = null;
    } else frame = requestAnimationFrame(tick);
    paint();
  };
  const turn = () => {
    if (!enabled || paused || !following() || course == null) return;
    const next = nearestTurn(bearing, course);
    if (Math.abs(next - target) < 2) return;
    target = next;
    if (frame == null) {
      lastTick = performance.now();
      frame = requestAnimationFrame(tick);
    }
  };
  const observer = new ResizeObserver(layout);
  observer.observe(parent);
  const off = onCarChange(layout);
  layout();
  return {
    mode(value) {
      if (enabled === value) return;
      clearTimeout(compassTimer);
      compassTimer = null;
      enabled = value;
      freeze();
      bearing = target = 0;
      paint();
      layout();
      turn();
    },
    update(heading) {
      // Keep the last reliable course at lights or in a tunnel.
      if (heading != null) course = heading;
      turn();
      return heading ?? (enabled ? course : null) ?? 0;
    },
    pause() { paused = true; freeze(); },
    resume() { paused = false; turn(); },
    pan: (x, y) => mapDelta(x, y, bearing),
    focus: (x, y) => view ? mapFocus(view, x, y, bearing) : [x, y],
    destroy() {
      freeze();
      clearTimeout(compassTimer);
      delete map.driveView;
      observer.disconnect();
      off();
      parent.style.overflow = overflow;
      Object.assign(el.style, { width: "100%", height: "100%", left: "", top: "" });
      Object.assign(controls.style, { position: "", inset: "" });
      labels.style.removeProperty("--drive-course");
      pane.style.rotate = pane.style.transformOrigin = "";
    },
  };
}

import { useEffect, useRef } from "react";
import PropTypes from "prop-types";
import L from "leaflet";
import { useMap } from "react-leaflet";
import { panWithRailOffset } from "./geometry";
import { carHasFix, onCarChange, pinchZoom, setCarInsets, setCarRadarStrength, carInsets, carRailOffset,
  carScales, carRadarStatus, observePosition, currentFix } from "~/ui/carBridge";

const STATUS_MS = 15 * 1000;

/**
 * Publishes the commands the native Android Auto code calls
 * (`window.sweepCar`) and reports status back to it. See ui/carBridge.js.
 *
 * @param {object} props
 * @param {Function} props.applyView apply persistent car layer preferences
 * @param {Function} props.setDark set the host theme
 * @param {Array} props.position last settled pin
 * @param {Boolean} props.following follow mode is on
 * @param {Function} props.toggleFollow flips follow mode (turning it on recentres)
 * @param {Array} props.ageRows the frame-age rows on screen
 * @returns {null} renders nothing
 */
const CarBridge = ({ following, toggleFollow, ageRows, setDark, position, applyView }) => {
  const map = useMap();
  const latest = useRef({});
  latest.current = { following, toggleFollow, ageRows, setDark, position, applyView };

  useEffect(() => {
    const marker = L.marker([0, 0], {
      interactive: false, keyboard: false,
      icon: L.divIcon({
        className: "sweep-drive-marker", iconSize: [42, 42], iconAnchor: [21, 21],
        html: '<svg viewBox="0 0 42 42" width="42" height="42" aria-hidden="true"><path d="M21 3 L36 37 L21 30 L6 37 Z" stroke-linejoin="round" stroke="white" stroke-width="3"/></svg>',
      }),
    });
    const update = () => {
      const fix = currentFix();
      if (!fix || Date.now() - fix.time > 45000) {
        marker.remove();
        return;
      }
      marker.setLatLng([fix.latitude, fix.longitude]);
      if (!map.hasLayer(marker)) marker.addTo(map);
      const svg = marker.getElement().firstElementChild;
      const heading = fix && Date.now() - fix.time < 15000 ? fix.heading : null;
      svg.style.transform = `rotate(${heading ?? 0}deg)`;
      svg.style.fill = heading == null ? "#526882" : "#006de4";
      svg.style.filter = "drop-shadow(0 1px 3px #10243b)";
    };
    update();
    const stop = observePosition(update);
    const timer = setInterval(update, 5000);
    return () => { clearInterval(timer); stop(); marker.remove(); };
  }, [map]);

  useEffect(() => {
    // Synchronous guard: several scroll events can arrive before React
    // re-renders with `following: false`, and a second toggle would turn
    // follow mode straight back on.
    let releasing = false;
    const release = () => {
      if (!latest.current.following) { releasing = false; return; }
      if (releasing) return;
      releasing = true;
      latest.current.toggleFollow();
    };
    const report = () => {
      const fix = currentFix();
      window.SweepCarHost?.onStatus(JSON.stringify({
        following: Boolean(latest.current.following),
        hasFix: carHasFix() && Boolean(fix && Date.now() - fix.time < 45000),
        widgetFix: fix && Date.now() - fix.time < 45000 ? [fix.latitude, fix.longitude, fix.time] : null,
        regional: map.getZoom() < 8,
        ...carRadarStatus(latest.current.ageRows || [], Date.now()),
      }));
    };
    const scales = carScales();
    const onZoom = () => { scales.note(map.getZoom()); report(); };
    const zoom = (level) => {
      const size = map.getSize();
      const offset = carRailOffset(carInsets());
      map.setZoomAround(L.point((size.x - offset.x) / 2, (size.y + offset.y) / 2), level, { animate: false });
    };
    window.sweepCar = {
      setLayers: (warnings, tracks, lightning, precip) => latest.current.applyView({
        showWeatherAlerts: warnings, showStormTracks: tracks, showLightning: lightning,
        radarProduct: precip ? "PTYPE" : "N0B",
      }),
      setRadarStrength: setCarRadarStrength,
      pan: (dx, dy) => { release(); map.panBy([dx, dy], { animate: false }); },
      pinch: (x, y, factor) => {
        map.setZoomAround(L.point(x, y), pinchZoom(map.getZoom(), factor), { animate: false });
      },
      zoomIn: () => zoom(pinchZoom(map.getZoom(), 2)),
      zoomOut: () => zoom(pinchZoom(map.getZoom(), 0.5)),
      switchScale: () => zoom(scales.next(map.getZoom())),
      setDark: (dark) => latest.current.setDark(Boolean(dark)),
      recenter: () => {
        releasing = false;
        if (!latest.current.following) latest.current.toggleFollow();
        const fix = currentFix();
        const point = fix ? [fix.latitude, fix.longitude] : latest.current.position;
        if (point) panWithRailOffset(map, point, carRailOffset(carInsets()), { animate: false });
      },
      setInsets: setCarInsets,
      report,
    };
    window.SweepCarHost?.onReady();
    const id = setInterval(report, STATUS_MS);
    map.on("zoomend", onZoom);
    const resize = () => {
      if (!latest.current.following) return;
      const fix = currentFix();
      const point = fix ? [fix.latitude, fix.longitude] : latest.current.position;
      if (point) panWithRailOffset(map, point, carRailOffset(carInsets()), { animate: false });
    };
    map.on("resize", resize);
    const off = onCarChange(report);
    return () => { map.off("resize", resize); map.off("zoomend", onZoom); clearInterval(id); off(); delete window.sweepCar; };
  }, [map]);

  const rowKey = (ageRows || []).map((r) => `${r.label}:${r.epoch}:${r.sourceStale}`).join("|");
  useEffect(() => { window.sweepCar?.report(); }, [following, rowKey]);
  return null;
};

CarBridge.propTypes = {
  position: PropTypes.array,
  setDark: PropTypes.func.isRequired,
  applyView: PropTypes.func.isRequired,
  following: PropTypes.bool,
  toggleFollow: PropTypes.func.isRequired,
  ageRows: PropTypes.array,
};

export default CarBridge;

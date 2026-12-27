import { useEffect, useRef } from "react";
import PropTypes from "prop-types";
import L from "leaflet";
import { useMap } from "react-leaflet";
import { carHasFix, onCarChange, pinchZoom, setCarInsets } from "~/ui/carBridge";

const STATUS_MS = 15 * 1000;

/**
 * Publishes the commands the native Android Auto code calls
 * (`window.sweepCar`) and reports status back to it. See ui/carBridge.js.
 *
 * @param {object} props
 * @param {Boolean} props.following follow mode is on
 * @param {Function} props.toggleFollow flips follow mode (turning it on recentres)
 * @param {Array} props.ageRows the frame-age rows on screen
 * @returns {null} renders nothing
 */
const CarBridge = ({ following, toggleFollow, ageRows }) => {
  const map = useMap();
  const latest = useRef({});
  latest.current = { following, toggleFollow, ageRows };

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
      const row = (latest.current.ageRows || []).find((r) => Number.isFinite(r.epoch));
      window.SweepCarHost?.onStatus(JSON.stringify({
        following: Boolean(latest.current.following),
        hasFix: carHasFix(),
        source: row ? row.label : null,
        ageMin: row ? Math.max(0, Math.floor((Date.now() - row.epoch) / 60000)) : null,
      }));
    };
    window.sweepCar = {
      pan: (dx, dy) => { release(); map.panBy([dx, dy], { animate: false }); },
      pinch: (x, y, factor) => {
        map.setZoomAround(L.point(x, y), pinchZoom(map.getZoom(), factor), { animate: false });
      },
      zoomIn: () => { map.zoomIn(); },
      zoomOut: () => { map.zoomOut(); },
      recenter: () => { releasing = false; if (!latest.current.following) latest.current.toggleFollow(); },
      setInsets: setCarInsets,
      report,
    };
    window.SweepCarHost?.onReady();
    const id = setInterval(report, STATUS_MS);
    const off = onCarChange(report);
    return () => { clearInterval(id); off(); delete window.sweepCar; };
  }, [map]);

  const rowKey = (ageRows || []).map((r) => `${r.label}:${r.epoch}`).join("|");
  useEffect(() => { window.sweepCar?.report(); }, [following, rowKey]);
  return null;
};

CarBridge.propTypes = {
  following: PropTypes.bool,
  toggleFollow: PropTypes.func.isRequired,
  ageRows: PropTypes.array,
};

export default CarBridge;

import React, { useContext, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import PropTypes from "prop-types";
import { MapContainer, ImageOverlay, CircleMarker, useMap } from "react-leaflet";
import { AppActionsContext, AlertsContext, UiPrefsContext, RadarStateContext } from "~/AppContext";
import { homeWarnings } from "../../../../server/nearHome";
import { NEXRAD_SITES, distanceKm } from "./radarSites";
import { defaults, cleanView, readViews, STORAGE, historicalFrame } from "./radarViews";
import useRadarRadial from "./useRadarRadial";
import useRadarRadialLoop from "./useRadarRadialLoop";
import { InlineIcon } from "@iconify/react";
import rain from "@iconify/icons-carbon/rain";
import storm from "@iconify/icons-carbon/thunderstorm";
import rotation from "@iconify/icons-carbon/tornado";
import winter from "@iconify/icons-carbon/snow";
import satellite from "@iconify/icons-carbon/satellite";
import closeIcon from "@iconify/icons-carbon/close";
import backIcon from "@iconify/icons-carbon/arrow-left";
import splitIcon from "@iconify/icons-carbon/arrows-horizontal";
import bookmarkIcon from "@iconify/icons-carbon/bookmark";
import deleteIcon from "@iconify/icons-carbon/trash-can";
import radarIcon from "@iconify/icons-carbon/radar";
import layersIcon from "@iconify/icons-carbon/layers";
import styles from "./views.css";

const presetIcons = { rain, storm, rotation, winter, satellite };

// Clip in image pixels. Leaflet positions overlays independently of the viewport.
function SplitImage({ frame, split, left }) {
  const map = useMap();
  const ref = useRef(null);
  useEffect(() => {
    const clip = () => {
      const img = ref.current?.getElement();
      if (!img) return;
      const rect = img.getBoundingClientRect();
      const box = map.getContainer().getBoundingClientRect();
      if (!rect.width) return;
      const x = Math.max(0, Math.min(100, 100 * (box.left + box.width * split / 100 - rect.left) / rect.width));
      img.style.clipPath = left ? `inset(0 ${100 - x}% 0 0)` : `inset(0 0 0 ${x}%)`;
    };
    clip();
    map.on("move zoom zoomend resize", clip);
    return () => map.off("move zoom zoomend resize", clip);
  }, [map, split, left, frame.url]);
  useEffect(() => {
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);
  return <ImageOverlay ref={ref} url={frame.url} bounds={frame.bounds} opacity={0.8} />;
}
SplitImage.propTypes = { frame: PropTypes.object, split: PropTypes.number, left: PropTypes.bool };

function Comparison({ site, frames, center, zoom, paused, base, pin, mode }) {
  const { t } = useTranslation();
  const { radarPalette } = useContext(AlertsContext);
  const [split, setSplit] = useState(50);
  const [clock, setClock] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setClock(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);
  const history = mode === "history";
  const other = mode.startsWith("site-") ? mode.slice(5) : site;
  const product = ["N0G", "N0C"].includes(mode) ? mode : "N0B";
  const options = { paused, noiseFilter: false, palette: radarPalette, site, enabled: true };
  const a = useRadarRadial(options);
  const live = useRadarRadial({ ...options, enabled: !history, site: other, product });
  const past = historicalFrame(frames, Date.parse(a.scanTime));
  const stamps = useMemo(() => past ? [past.stamp] : [], [past]);
  const loop = useRadarRadialLoop({ ...options, enabled: history, stamps });
  const b = history ? loop.byStamp[past?.stamp] || (loop.missing.includes(past?.stamp) ? { unavailable: true } : null) : live;
  const label = (frame, id, code, historical) => {
    const time = Date.parse(frame?.scanTime);
    const stale = frame?.stale || (!historical && clock - time >= 12 * 60000);
    return (
      <div>
        <strong>{id} · {t("views." + code)}</strong>
        <div>{Number.isFinite(time)
          ? <>{new Date(time).toLocaleTimeString()} {stale && t("views.stale")}</>
          : t(frame?.unavailable || frame?.stale || (historical && !past) ? "views.missing" : "views.loading")}</div>
      </div>
    );
  };
  return (
    <>
      <div className={styles.labels}>
        {label(a, site, "N0B", false)}
        {label(b, other, history ? "history" : product, history)}
      </div>
      <div className={styles.canvas}>
        <MapContainer center={[center.lat, center.lon]} zoom={zoom} maxZoom={18} zoomAnimation={false}
          style={{ width: "100%", height: "100%" }}>
          {base}
          {pin && <CircleMarker center={[pin.lat, pin.lon]} radius={5} pathOptions={{ color: "#fff", fillColor: "#152432", fillOpacity: 1 }} />}
          {a.url && <SplitImage frame={a} split={split} left />}
          {b?.url && <SplitImage frame={b} split={split} left={false} />}
        </MapContainer>
        <div className={styles.divider} style={{ left: split + "%" }}>
          <button type="button" role="slider" aria-valuemin={3} aria-valuemax={97} aria-valuenow={split}
            aria-label={t("views.split")}
            onKeyDown={(e) => {
              const next = { ArrowLeft: split - 2, ArrowRight: split + 2, Home: 3, End: 97 }[e.key];
              if (next != null) { e.preventDefault(); setSplit(Math.max(3, Math.min(97, next))); }
            }}
            onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
            onPointerMove={(e) => {
              if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
              const box = e.currentTarget.parentElement.parentElement.getBoundingClientRect();
              setSplit(Math.max(3, Math.min(97, Math.round((e.clientX - box.left) / box.width * 100))));
            }}><InlineIcon icon={splitIcon} /></button>
        </div>
      </div>
    </>
  );
}

const mapProps = {
  site: PropTypes.string, frames: PropTypes.array, center: PropTypes.object, pin: PropTypes.object,
  paused: PropTypes.bool, base: PropTypes.node,
};
Comparison.propTypes = { ...mapProps, zoom: PropTypes.number, mode: PropTypes.string };

/**
 * Per-device display presets and an independent inspection map.
 * @param {object} props Active radar, viewport and basemap.
 * @returns {JSX.Element} The view picker or comparison.
 */
export default function RadarViews(props) {
  const { t } = useTranslation();
  const { site, center } = props;
  const { applyRadarView, setViewsOpen } = useContext(AppActionsContext);
  const layers = useContext(AlertsContext);
  const prefs = useContext(UiPrefsContext);
  const { currentMapZoom } = useContext(RadarStateContext);
  const [saved, setSaved] = useState(readViews);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  // The map remounts across layout breakpoints when the tablet rotates.
  const mode = layers.viewsOpen === "picker" ? "" : layers.viewsOpen;
  const setMode = (value) => setViewsOpen(value || "picker");
  const [armed, setArmed] = useState(null);
  useEffect(() => {
    if (!armed) return undefined;
    const id = setTimeout(() => setArmed(null), 4000);
    return () => clearTimeout(id);
  }, [armed]);
  const prefix = layers.showRadar ? layers.radarProduct : t("views.satellite");
  let sequence = 1;
  while (saved.some((v) => v.name === `${prefix} · ${sequence}`)) sequence += 1;
  const suggested = `${prefix} · ${sequence}`;
  const dialog = useRef(null);
  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);
  const persist = (rows) => {
    try {
      window.localStorage.setItem(STORAGE, JSON.stringify(rows));
      setSaved(rows);
      setArmed(null);
      setName("");
      setError("");
    } catch { setError("storage"); }
  };
  const save = (e) => {
    e.preventDefault();
    const row = cleanView({ ...layers, name: name.trim() || suggested, radarNoiseFilter: layers.radarNoiseMode, zoom: currentMapZoom,
      light: prefs.radarOpacityLight, dark: prefs.radarOpacityDark });
    if (!row) return setError("invalid");
    if (saved.some((v) => v.name === row.name)) return setError("duplicate");
    persist([...saved, row]);
  };
  const neighbors = NEXRAD_SITES.filter((s) => s.id.slice(-3) !== site && distanceKm(center, s) <= 250)
    .sort((a, b) => distanceKm(center, a) - distanceKm(center, b));
  return (
    <dialog ref={dialog} className={mode ? styles.compare : styles.panel} aria-label={t("views.title")}
      onCancel={() => setViewsOpen(false)}>
      <header>
        {mode ? <button type="button" onClick={() => setMode("")}><InlineIcon icon={backIcon} />{t("views.back")}</button> : (
          <strong><InlineIcon icon={layersIcon} />{t("views.title")}</strong>
        )}
        <button type="button" aria-label={t("views.close")} onClick={() => setViewsOpen(false)}><InlineIcon icon={closeIcon} /></button>
      </header>
      {!mode && <>
        <div className={styles.grid}>
          {Object.entries(defaults).map(([key, view]) =>
            <button type="button" key={key} onClick={() => applyRadarView(view)}
              aria-pressed={Object.entries(view).every(([field, value]) =>
                field === "zoom" ? currentMapZoom === value : layers[field] === value)}>
              <InlineIcon icon={presetIcons[key]} />{t("views." + key)}
            </button>)}
        </div>
        <h3>{t("views.saved")}</h3>
        {saved.map((v) => (
          <div key={v.name} className={styles.row}>
            <button type="button" onClick={() => applyRadarView(v)}><InlineIcon icon={bookmarkIcon} />{v.name}</button>
            <button type="button" className={armed === v ? styles.armed : styles.remove} aria-label={t(armed === v ? "views.confirm" : "views.remove") + " " + v.name}
              onClick={() => armed === v ? persist(saved.filter((item) => item !== v)) : setArmed(v)}>
              {armed === v ? t("views.confirm") : <InlineIcon icon={deleteIcon} />}
            </button>
          </div>
        ))}
        {saved.length < 20 && <form className={styles.row} onSubmit={save}>
          <input value={name} maxLength={36} onChange={(e) => setName(e.target.value)}
            placeholder={suggested} aria-label={t("views.name")} />
          <button type="submit">{t("views.save")}</button>
        </form>}
        {error && <p role="alert">{t("views." + error)}</p>}
      </>}
      {site ? (
        <>
          {!mode && <h3>{t("views.compare")}</h3>}
          <div className={styles.choices}>
            {["N0G", "N0C", "history"].map((key) =>
              <button type="button" key={key} aria-pressed={mode === key} onClick={() => setMode(key)}>
                {t("views." + key)}
              </button>)}
          </div>
          {!mode && neighbors.length > 0 && (
            <div className={styles.stations}>
              {neighbors.map((s) => <button type="button" key={s.id} onClick={() => setMode("site-" + s.id.slice(-3))}>
                <InlineIcon icon={radarIcon} />
                <span>{site} / {s.id}</span>{s.name}
              </button>)}
            </div>
          )}
        </>
      ) : <p>{t("views.missing")}</p>}
      {homeWarnings(layers.govAlerts, Date.now()).map((a) => (
        <div key={a.id || a.eventType} className={styles.warning} role="alert">{t("nowcast.warningHereNoEnd", { event: a.eventType || a.title_en })}</div>
      ))}
      {layers.alertFailure && <div className={styles.status} role="status">{t("views.failed", { source: layers.alertFailure })}</div>}
      {mode && site && <Comparison key={site + mode} {...props} mode={mode} zoom={currentMapZoom} />}
    </dialog>
  );
}
RadarViews.propTypes = mapProps;

import { useEffect, useState } from "react";
import PropTypes from "prop-types";
import { useMap } from "react-leaflet";
import { driveStyle } from "~/ui/driveStyle";
import { mapFocus } from "~/ui/carOrientation";

const CREDIT = '<a href="https://openfreemap.org/">OpenFreeMap</a> © <a href="https://openmaptiles.org/">OpenMapTiles</a> © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

/**
 * Draw at double density for high-DPI car displays.
 * @param {number} digits Route number length.
 * @returns {ImageData} Interstate shield with room for a centred number.
 */
function interstateShield(digits) {
  const canvas = document.createElement("canvas");
  const width = Math.max(26, 10 + digits * 8);
  canvas.width = width * 2;
  canvas.height = 52;
  const ctx = canvas.getContext("2d");
  ctx.scale(2, 2);
  ctx.beginPath();
  ctx.moveTo(2, 2);
  ctx.quadraticCurveTo(width / 4, 4, width / 2, 1);
  ctx.quadraticCurveTo(width * 0.75, 4, width - 2, 2);
  ctx.quadraticCurveTo(width + 2, 20, width / 2, 25);
  ctx.quadraticCurveTo(-2, 20, 2, 2);
  ctx.closePath();
  ctx.fillStyle = "#164990";
  ctx.fill();
  ctx.clip();
  ctx.fillStyle = "#c43942";
  ctx.fillRect(0, 0, width, 6);
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 6, width, 1);
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 2;
  ctx.stroke();
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

/**
 * The base canvas sits behind Leaflet. Roads and labels sit above radar
 * (250), below warning polygons (400) and the car marker. Both canvases
 * are screen sized, even when the radar tiles need extra room to rotate.
 * @param {object} props Component properties.
 * @param {boolean} props.dark Night map.
 * @param {object} props.children Normal raster tiles, also used while loading.
 * @returns {object|null} Fallback tiles while the vector map is unavailable.
 */
export default function DriveBasemap({ dark, children }) {
  const map = useMap();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const hosts = [];
    const maps = [];
    const abort = new AbortController();
    let started = false;
    let credited = false;
    let timeout;
    const viewport = () => {
      const { view, bearing } = map.driveView;
      const { padX, padY, x, y } = view;
      const size = map.getSize();
      const width = size.x - 2 * padX;
      const height = size.y - 2 * padY;
      // Rotate around the actual driver pivot, including the status panel.
      const center = map.containerPointToLatLng(mapFocus(view, width / 2, height / 2, bearing));
      const origin = map.containerPointToLayerPoint([padX, padY]);
      return {
        camera: { center: [center.lng, center.lat], zoom: map.getZoom() - 1, bearing },
        width: width + "px", height: height + "px",
        back: { left: padX + "px", top: padY + "px" },
        front: {
          transformOrigin: (x - padX) + "px " + (y - padY) + "px",
          transform: `translate3d(${origin.x}px,${origin.y}px,0) rotate(${bearing}deg)`,
        },
      };
    };
    const sync = () => {
      if (!map.driveView || abort.signal.aborted) return;
      if (!started) {
        started = true;
        start();
        return;
      }
      if (!maps.length) return;
      const { camera, width, height, back, front } = viewport();
      maps.forEach((renderer, i) => {
        const { style } = hosts[i];
        const resized = width !== style.width || height !== style.height;
        Object.assign(style, i ? front : back, { width, height });
        if (resized) renderer.resize();
        renderer.jumpTo(camera);
      });
    };
    const close = () => {
      if (abort.signal.aborted) return;
      abort.abort();
      clearTimeout(timeout);
      map.off("move resize driveview", sync);
      if (credited) map.attributionControl?.removeAttribution(CREDIT);
      for (const renderer of maps) renderer.remove();
      for (const host of hosts) host.remove();
      setReady(false);
    };
    const start = async () => {
      try {
        timeout = setTimeout(close, 20000);
        const [{ Map: VectorMap }, style] = await Promise.all([
          import("maplibre-gl"),
          fetch("https://tiles.openfreemap.org/styles/bright", { signal: abort.signal }).then((r) => r.json()),
        ]);
        if (abort.signal.aborted || !map.driveView) return;
        const { camera, width, height, back, front } = viewport();
        let loaded = 0;
        for (const foreground of [false, true]) {
          const host = document.createElement("div");
          hosts.push(host);
          Object.assign(host.style, {
            width, height, position: "absolute", overflow: "hidden",
            pointerEvents: "none", visibility: "hidden",
          }, foreground ? { ...front, zIndex: "270" } : back);
          if (foreground) map.getPane("mapPane").append(host);
          else map.getContainer().prepend(host);
          const renderer = new VectorMap({
            container: host, ...camera, interactive: false, trackResize: false,
            style: driveStyle(style, dark, foreground),
            attributionControl: false, fadeDuration: 0,
            pixelRatio: foreground ? Math.min(2, window.devicePixelRatio) : 1,
          });
          maps.push(renderer);
          if (foreground) {
            renderer.on("styleimagemissing", ({ id }) => {
              const match = /^sweep-interstate-([1-6])$/.exec(id);
              if (match && !renderer.hasImage(id)) {
                renderer.addImage(id, interstateShield(Number(match[1])), { pixelRatio: 2 });
              }
            });
          }
          renderer.once("webglcontextlost", close);
          renderer.once("load", () => {
            if (abort.signal.aborted) return;
            if (!renderer.querySourceFeatures("openmaptiles", { sourceLayer: "transportation" }).length
                && !renderer.querySourceFeatures("openmaptiles", { sourceLayer: "water" }).length) {
              close();
              return;
            }
            if (++loaded !== 2) return;
            clearTimeout(timeout);
            map.attributionControl?.addAttribution(CREDIT);
            credited = true;
            for (const el of hosts) el.style.visibility = "visible";
            setReady(true);
          });
        }
      } catch {
        // Keep the phone's selected raster map if WebGL or the style fails.
        close();
      }
    };
    map.on("move resize driveview", sync);
    sync();
    return close;
  }, [map, dark]);
  return ready ? null : children;
}

DriveBasemap.propTypes = { dark: PropTypes.bool, children: PropTypes.node };

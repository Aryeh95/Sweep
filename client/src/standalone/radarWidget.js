import axios from "axios";
import { nearestSite } from "../components/WeatherMap/radarSites";
import { mosaicTileUrl } from "../components/WeatherMap/iemRadar";

const esri = "https://server.arcgisonline.com/ArcGIS/rest/services/";
const meta = "https://mesonet.agron.iastate.edu/data/gis/images/4326/USCOMP/n0q_0.json";
const size = 256;
const zoom = 8;
const world = size * (2 ** zoom);
const project = (lat, lon) => [
  world * (lon + 180) / 360,
  world * (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2,
];

const tile = (url) => new Promise((resolve, reject) => {
  const image = new Image();
  image.crossOrigin = "anonymous";
  image.onload = () => resolve(image);
  image.onerror = () => reject(new Error("tile"));
  image.src = url;
});

// A snapshot is one bounded pass, with no React tree, GPS watch or polling.
async function snapshot({ lat, lon, dark, tracks, lightning, width, height }) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  const [cx, cy] = project(lat, lon);
  const left = Math.round(cx - canvas.width / 2);
  const top = Math.round(cy - canvas.height / 2);
  const local = (a, b) => {
    const [x, y] = project(a, b);
    return [x - left, y - top];
  };
  const site = nearestSite(lat, lon)?.id.slice(-3);
  const optional = (request) => Promise.race([
    request.then((r) => r.data).catch(() => null),
    new Promise((resolve) => setTimeout(() => resolve(null), 14000)),
  ]);
  const tasks = [];
  const base = dark ? "World_Dark_Gray_Base" : "World_Light_Gray_Base";
  const radar = mosaicTileUrl(0).replace("{z}", zoom);
  for (let x = Math.floor(left / size); x * size < left + canvas.width; x++) {
    for (let y = Math.floor(top / size); y * size < top + canvas.height; y++) {
      const path = "/MapServer/tile/" + zoom + "/" + y + "/" + x;
      tasks.push(Promise.all([
        tile(esri + "Canvas/" + base + path),
        tile(radar.replace("{x}", x).replace("{y}", y)),
        tile(esri + "Reference/World_Transportation" + path).catch(() => null),
      ]).then((layers) => {
        layers.forEach((image, index) => {
          ctx.globalAlpha = [1, 0.85, 0.8][index];
          if (image) ctx.drawImage(image, x * size - left, y * size - top, size, size);
        });
        ctx.globalAlpha = 1;
      }));
    }
  }
  const [metadata, storms, strikes] = await Promise.all([
    axios.get(meta, { timeout: 12000 }),
    tracks && site && optional(axios.get("/api/storm-tracks", { params: { site } })),
    lightning && optional(axios.get("/api/lightning", { params: { lat, lon, radiusKm: 220 } })),
    Promise.all(tasks),
  ]);
  const time = Date.parse(metadata.data.meta.valid);
  if (!Number.isFinite(time)) throw new Error("timestamp");
  const fresh = (value, minutes) => Math.abs(Date.now() - Date.parse(value)) < minutes * 60000;
  const showTracks = storms && fresh(storms.scanTime, 15);
  const showFlashes = strikes && fresh(strikes.generatedAt, 5);
  if (showTracks) {
    for (const cell of storms.cells || []) {
      ctx.beginPath();
      ctx.moveTo(...local(cell.lat, cell.lon));
      for (const p of cell.track || []) ctx.lineTo(...local(p.lat, p.lon));
      ctx.lineCap = "round";
      ctx.lineWidth = 6;
      ctx.strokeStyle = "#152032";
      ctx.stroke();
      ctx.lineWidth = 3;
      ctx.strokeStyle = "white";
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(...local(cell.lat, cell.lon), 5, 0, 2 * Math.PI);
      ctx.fillStyle = "#142739";
      ctx.fill();
      ctx.stroke();
    }
  }
  if (showFlashes) {
    ctx.fillStyle = "#fff179";
    ctx.strokeStyle = "#583583";
    ctx.lineWidth = 2;
    for (const [a, b, age] of strikes.flashes || []) {
      if (age + (Date.now() - Date.parse(strikes.generatedAt)) / 1000 >= 300) continue;
      const [x, y] = local(a, b);
      ctx.beginPath();
      ctx.moveTo(x + 3, y - 9);
      ctx.lineTo(x - 6, y + 1);
      ctx.lineTo(x, y + 1);
      ctx.lineTo(x - 3, y + 9);
      ctx.lineTo(x + 6, y - 1);
      ctx.lineTo(x, y - 1);
      ctx.closePath();
      ctx.stroke();
      ctx.fill();
    }
  }
  // A still image marks the saved location without implying a live heading.
  ctx.beginPath();
  ctx.arc(canvas.width / 2, canvas.height / 2, 10, 0, 2 * Math.PI);
  ctx.shadowColor = "#092036";
  ctx.shadowBlur = 6;
  ctx.fillStyle = "#0078f6";
  ctx.fill();
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 4;
  ctx.stroke();
  window.SweepWidget.complete(canvas.toDataURL("image/png").split(",")[1], time, site || "",
    Boolean((tracks && !showTracks) || (lightning && !showFlashes)));
}

/** Render a single radar frame for the Android widget job. */
export default function renderWidget() {
  snapshot(JSON.parse(window.SweepWidget.options())).catch(() => window.SweepWidget.failed());
}
